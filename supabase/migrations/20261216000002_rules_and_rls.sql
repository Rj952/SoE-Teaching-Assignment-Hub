-- SoE Teaching Assignment Hub: helper functions, conflict rules, triggers, RPCs and row-level security.
-- Every access rule below is enforced by Postgres, not only by the web page.

-- ============================================================ who is signed in
create or replace function public.app_uid() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.app_users where auth_user_id = auth.uid() and active
$$;

create or replace function public.has_role(r text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = public.app_uid() and role = r)
$$;

create or replace function public.is_scheduler() returns boolean
language sql stable security definer set search_path = public as $$
  select public.has_role('ug_scheduler') or public.has_role('pg_scheduler')
$$;

-- Schedulers + Director: full overview of both levels.
create or replace function public.is_overview() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_scheduler() or public.has_role('director')
$$;

create or replace function public.my_faculty_id() returns uuid
language sql stable security definer set search_path = public as $$
  select faculty_id from public.app_users where id = public.app_uid()
$$;

create or replace function public.coordinates_course(p_course uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.courses c
                 join public.programme_coordinators pc on pc.programme_id = c.programme_id
                 where c.id = p_course and pc.user_id = public.app_uid())
$$;

-- "My lecturer": teaches, or is suggested for, a live section in one of my programmes (any term).
-- Coordinators see these lecturers' full load (courses in both levels, duties, supervision, leave dates).
create or replace function public.my_lecturer(p_faculty uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.sections s
                 join public.courses c on c.id = s.course_id
                 join public.programme_coordinators pc on pc.programme_id = c.programme_id
                 where pc.user_id = public.app_uid() and s.status <> 'withdrawn'
                   and (s.faculty_id = p_faculty or s.suggested_faculty_id = p_faculty))
$$;

-- Can the signed-in scheduler edit this level?
create or replace function public.can_edit_level(p_level text) returns boolean
language sql stable security definer set search_path = public as $$
  select (p_level = 'UG' and public.has_role('ug_scheduler')) or (p_level = 'PG' and public.has_role('pg_scheduler'))
$$;

-- Link a new Supabase Auth account to its app_users row by email.
create or replace function public.link_auth_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.app_users set auth_user_id = new.id where lower(email) = lower(new.email) and auth_user_id is null;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.link_auth_user();

-- ============================================================ load calculations
create or replace function public.term_of(p_term text, out t_start date, out t_end date)
language sql stable as $$ select start_date, end_date from public.terms where id = p_term $$;

-- Effective course limit = setting minus courses released by partial release overlapping the term.
create or replace function public.course_limit_for(p_faculty uuid, p_term text) returns int
language sql stable security definer set search_path = public as $$
  select greatest(0, (select course_limit from public.settings where id = 1) - coalesce((
    select sum(l.courses_released) from public.leave l, public.terms t
    where t.id = p_term and l.faculty_id = p_faculty and not l.is_full and l.status = 'approved'
      and l.start_date <= t.end_date and l.end_date >= t.start_date), 0))::int
$$;

create or replace function public.course_count(p_faculty uuid, p_term text, p_exclude uuid default null) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.sections
  where faculty_id = p_faculty and term_id = p_term and status <> 'withdrawn'
    and (p_exclude is null or id <> p_exclude)
$$;

create or replace function public.on_full_leave(p_faculty uuid, p_term text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.leave l, public.terms t
    where t.id = p_term and l.faculty_id = p_faculty and l.is_full and l.status = 'approved'
      and l.start_date <= t.end_date and l.end_date >= t.start_date)
$$;

-- Duty course-equivalents for one faculty member in one term (weightings left blank count as 0).
create or replace function public.duty_credit(p_faculty uuid, p_term text) returns numeric
language sql stable security definer set search_path = public as $$
  with t as (select * from public.terms where id = p_term),
  sup as (
    select ('sup_' || case s.level when 'UG project' then 'ug' else lower(s.level) end || '_' || s.role) as dtype, count(*) as n
    from public.supervision s, t
    where s.faculty_id = p_faculty and s.student_status in ('active','writing_up')
      and coalesce(s.start_date, t.start_date) <= t.end_date and coalesce(s.expected_completion, t.end_date) >= t.start_date
    group by 1),
  dut as (
    select d.duty_type as dtype, count(*) as n from public.duties d, t
    where d.faculty_id = p_faculty and d.status = 'approved'
      and (d.term_id = p_term or (d.term_id is null and d.academic_year_id = t.academic_year_id))
    group by 1)
  select coalesce(sum(x.n * coalesce(w.value, 0)), 0)
  from (select * from sup union all select * from dut) x cross join t
  left join lateral (
    select value from public.duty_weightings w
    where w.duty_type = x.dtype and w.effective_academic_year <= t.academic_year_id
    order by w.effective_academic_year desc limit 1) w on true
$$;

-- ============================================================ conflict checks that cannot be overridden by a scheduler
create or replace function public.section_rules() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_limit int; v_count int; v_changed boolean;
begin
  v_changed := tg_op = 'INSERT' or new.faculty_id is distinct from old.faculty_id
               or new.term_id is distinct from old.term_id or new.status is distinct from old.status;
  if new.faculty_id is null or not v_changed or new.status = 'withdrawn' then
    return new;
  end if;
  -- 1. Approved full leave: HARD BLOCK.
  if (tg_op = 'INSERT' or new.faculty_id is distinct from old.faculty_id or new.term_id is distinct from old.term_id)
     and public.on_full_leave(new.faculty_id, new.term_id) then
    raise exception 'LEAVE_BLOCK: this lecturer is on approved full leave during this term' using errcode = 'P0001';
  end if;
  -- 2. Course limit (UG + PG combined; reduced by partial release): only the Director can approve.
  v_limit := public.course_limit_for(new.faculty_id, new.term_id);
  v_count := public.course_count(new.faculty_id, new.term_id, new.id) + 1;
  if v_count > v_limit and not new.override_approved then
    if new.status in ('sent','acknowledged','queried','room_confirmed','published') then
      raise exception 'OVER_LIMIT: % courses against a limit of %. Director approval is needed before this can go to faculty.', v_count, v_limit using errcode = 'P0001';
    end if;
    if new.status <> 'pending_override' and new.status <> 'requested' then
      new.status := 'pending_override';
    end if;
  end if;
  return new;
end $$;
create trigger sections_rules before insert or update on public.sections
  for each row execute function public.section_rules();

-- ============================================================ notifications
create or replace function public.notify(p_user uuid, p_type text, p_msg text, p_table text, p_id uuid)
returns void language sql security definer set search_path = public as $$
  insert into public.notifications (recipient_user_id, type, message, related_table, related_id)
  values (p_user, p_type, p_msg, p_table, p_id)
$$;

create or replace function public.notify_role(p_role text, p_type text, p_msg text, p_table text, p_id uuid)
returns void language sql security definer set search_path = public as $$
  insert into public.notifications (recipient_user_id, type, message, related_table, related_id)
  select user_id, p_type, p_msg, p_table, p_id from public.user_roles where role = p_role
$$;

create or replace function public.section_label(p_section uuid) returns text
language sql stable security definer set search_path = public as $$
  select c.code || ' Section ' || s.section_no || ' (' || t.name || ' ' || y.label || ')'
  from public.sections s join public.courses c on c.id = s.course_id
  join public.terms t on t.id = s.term_id join public.academic_years y on y.id = t.academic_year_id
  where s.id = p_section
$$;

create or replace function public.section_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_label text; v_fuser uuid; r record;
begin
  v_label := public.section_label(new.id);
  if new.faculty_id is not null and (tg_op = 'INSERT' or new.faculty_id is distinct from old.faculty_id) then
    select id into v_fuser from public.app_users where faculty_id = new.faculty_id;
    if v_fuser is not null then perform public.notify(v_fuser, 'assigned', 'You have been assigned ' || v_label || '.', 'sections', new.id); end if;
  end if;
  if tg_op = 'UPDATE' and (new.status is distinct from old.status or new.faculty_id is distinct from old.faculty_id
                           or new.needs_reassignment is distinct from old.needs_reassignment) then
    for r in select pc.user_id from public.programme_coordinators pc join public.courses c on c.programme_id = pc.programme_id
             where c.id = new.course_id loop
      perform public.notify(r.user_id, 'status_change', v_label || ': ' || replace(new.status, '_', ' ')
        || case when new.needs_reassignment then ' (needs reassignment)' else '' end, 'sections', new.id);
    end loop;
  end if;
  return new;
end $$;
create trigger sections_notify after insert or update on public.sections
  for each row execute function public.section_notify();

-- Leave entered after assignments exist: flag them and tell the scheduler and coordinator.
create or replace function public.leave_flag_sections() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record; v_fuser uuid;
begin
  if new.status <> 'approved' then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'approved' and old.start_date = new.start_date and old.end_date = new.end_date
     and old.is_full = new.is_full and old.courses_released = new.courses_released then return new; end if;
  if new.is_full then
    for r in update public.sections s set needs_reassignment = true
             from public.terms t
             where s.term_id = t.id and s.faculty_id = new.faculty_id and s.status <> 'withdrawn'
               and t.start_date <= new.end_date and t.end_date >= new.start_date
             returning s.id, s.course_id loop
      perform public.notify_role(case (select level from public.courses where id = r.course_id) when 'UG' then 'ug_scheduler' else 'pg_scheduler' end,
        'needs_reassignment', public.section_label(r.id) || ' needs reassignment: lecturer unavailable.', 'sections', r.id);
    end loop;
  end if;
  select id into v_fuser from public.app_users where faculty_id = new.faculty_id;
  if v_fuser is not null then
    perform public.notify(v_fuser, 'leave_' || lower(tg_op), 'A leave or release record on your profile was ' ||
      case tg_op when 'INSERT' then 'added.' else 'changed.' end, 'leave', new.id);
  end if;
  return new;
end $$;
create trigger leave_after after insert or update on public.leave
  for each row execute function public.leave_flag_sections();

create or replace function public.duty_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_fuser uuid;
begin
  select id into v_fuser from public.app_users where faculty_id = new.faculty_id;
  if v_fuser is not null then
    perform public.notify(v_fuser, 'duty_' || lower(tg_op), 'A ' || case tg_table_name when 'supervision' then 'supervision' else 'duty' end
      || ' record on your profile was ' || case tg_op when 'INSERT' then 'added.' else 'changed.' end, tg_table_name, new.id);
  end if;
  return new;
end $$;
create trigger duties_notify after insert or update on public.duties for each row execute function public.duty_notify();
create trigger supervision_notify after insert or update on public.supervision for each row execute function public.duty_notify();

-- ============================================================ audit (who changed what, when, old/new)
create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.audit (user_id, action, table_name, record_id, old_value, new_value)
  values (public.app_uid(), lower(tg_op), tg_table_name,
          case when tg_op = 'DELETE' then (to_jsonb(old)->>'id')::uuid else (to_jsonb(new)->>'id')::uuid end,
          case when tg_op = 'INSERT' then null else to_jsonb(old) end,
          case when tg_op = 'DELETE' then null else to_jsonb(new) end);
  return coalesce(new, old);
end $$;
do $$ declare t text; begin
  foreach t in array array['sections','overrides','leave','duties','supervision','contracts','settings','duty_weightings','faculty','courses','rooms','queries','app_users','coordination_notes'] loop
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function public.audit_row()', t, t);
  end loop;
end $$;

-- ============================================================ RPCs (the only way some roles can change data)

-- Scheduler asks the Director to approve an over-limit assignment.
create or replace function public.request_override(p_section uuid, p_reason text, p_role_type text)
returns uuid language plpgsql security definer set search_path = public as $$
declare s record; v_id uuid; v_count int; v_limit int; v_coord boolean;
begin
  select s.*, c.level into s from public.sections s join public.courses c on c.id = s.course_id where s.id = p_section;
  v_coord := not public.can_edit_level(s.level);
  if v_coord and not public.coordinates_course(s.course_id) then
    raise exception 'Only the % scheduler or this programme''s coordinator can request this override', s.level; end if;
  if s.faculty_id is null then raise exception 'Assign a lecturer before asking for an override'; end if;
  if exists (select 1 from public.overrides o where o.id = s.override_id and o.status <> 'declined') then
    raise exception 'An override request already exists for this section'; end if;
  if v_coord and s.status <> 'pending_override' then
    raise exception 'Coordinators can request an override only for a section the Scheduler has placed in Pending Director Override'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'A reason is required'; end if;
  v_count := public.course_count(s.faculty_id, s.term_id);
  v_limit := public.course_limit_for(s.faculty_id, s.term_id);
  insert into public.overrides (faculty_id, section_ids, term_id, course_count, course_limit, total_workload, reason, role_type, requested_by)
  values (s.faculty_id, array[p_section], s.term_id, v_count, v_limit, v_count + public.duty_credit(s.faculty_id, s.term_id),
          p_reason, p_role_type, public.app_uid())
  returning id into v_id;
  update public.sections set status = 'pending_override', override_id = v_id where id = p_section;
  perform public.notify_role('director', 'override_request', 'New override request: ' || public.section_label(p_section) ||
    ' (' || v_count || ' courses, limit ' || v_limit || ').', 'overrides', v_id);
  if v_coord then
    perform public.notify_role(case when s.level = 'UG' then 'ug_scheduler' else 'pg_scheduler' end, 'override_request',
      'The programme coordinator asked the Director to approve the over-limit assignment for ' || public.section_label(p_section) || '.', 'overrides', v_id);
  end if;
  return v_id;
end $$;

-- Answer the Director's "more information" request: the level's scheduler or the programme's coordinator.
create or replace function public.override_add_info(p_override uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare o record; s record;
begin
  select * into o from public.overrides where id = p_override;
  select s.*, c.level into s from public.sections s join public.courses c on c.id = s.course_id where s.id = o.section_ids[1];
  if not (public.can_edit_level(s.level) or public.coordinates_course(s.course_id)) then
    raise exception 'Only the scheduler or this programme''s coordinator can add information'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'A reason is required'; end if;
  update public.overrides set reason = trim(p_reason), status = 'pending', requested_at = now() where id = p_override;
  perform public.notify_role('director', 'override_request', 'More information added to the override request for ' || public.section_label(s.id) || '.', 'overrides', p_override);
end $$;

-- Direct messages: coordinator <-> coordinator, and coordinator <-> Director or UG/PG Scheduler.
create or replace function public.is_active_with_role(p_user uuid, p_role text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.app_users u join public.user_roles r on r.user_id = u.id
                 where u.id = p_user and u.active and r.role = p_role)
$$;
create or replace function public.send_direct_message(p_to uuid, p_body text, p_faculty uuid default null, p_term text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_me text; v_fac text; v_from uuid := public.app_uid();
  from_c boolean := public.is_active_with_role(public.app_uid(), 'coordinator');
  -- "staff" = Director or UG/PG Scheduler
  from_d boolean := public.is_active_with_role(public.app_uid(), 'director') or public.is_active_with_role(public.app_uid(), 'ug_scheduler')
                    or public.is_active_with_role(public.app_uid(), 'pg_scheduler');
  to_c boolean := public.is_active_with_role(p_to, 'coordinator');
  to_d boolean := public.is_active_with_role(p_to, 'director') or public.is_active_with_role(p_to, 'ug_scheduler')
                  or public.is_active_with_role(p_to, 'pg_scheduler');
begin
  if not (from_c or from_d) then raise exception 'Only programme coordinators, schedulers and the Director can send direct messages'; end if;
  if p_to = v_from or not (to_c or (from_c and to_d)) then
    raise exception 'You can message programme coordinators; coordinators can also message the schedulers and the Director'; end if;
  if coalesce(trim(p_body), '') = '' then raise exception 'Write a message'; end if;
  insert into public.direct_messages (from_user_id, to_user_id, body, faculty_id, term_id)
  values (v_from, p_to, left(trim(p_body), 4000), p_faculty, p_term) returning id into v_id;
  select full_name into v_me from public.app_users where id = v_from;
  select full_name into v_fac from public.faculty where id = p_faculty;
  perform public.notify(p_to, 'direct_message', 'Message from ' || v_me || coalesce(' about ' || v_fac, '') || ': ' || left(trim(p_body), 120), 'direct_messages', v_id);
  return v_id;
end $$;
create or replace function public.mark_messages_read(p_from uuid) returns void
language sql security definer set search_path = public as $$
  update public.direct_messages set read_at = now() where to_user_id = public.app_uid() and from_user_id = p_from and read_at is null;
  update public.notifications n set read = true where n.recipient_user_id = public.app_uid() and n.type = 'direct_message' and not n.read
    and exists (select 1 from public.direct_messages m where m.id = n.related_id and m.from_user_id = p_from);
$$;

-- Coordination note about one lecturer in one term. Reaches every coordinator whose programmes the lecturer
-- teaches in that term (UG and PG) and the schedulers of those levels.
create or replace function public.add_coordination_note(p_faculty uuid, p_term text, p_body text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_fac text; v_me text; r record;
begin
  if coalesce(trim(p_body), '') = '' then raise exception 'Write a message'; end if;
  if not (public.is_overview() or (public.has_role('coordinator') and exists (
      select 1 from public.sections s where s.term_id = p_term and s.status <> 'withdrawn'
        and (s.faculty_id = p_faculty or s.suggested_faculty_id = p_faculty) and public.coordinates_course(s.course_id)))) then
    raise exception 'You can write notes only about lecturers who teach in your programmes'; end if;
  insert into public.coordination_notes (faculty_id, term_id, author_user_id, body)
  values (p_faculty, p_term, public.app_uid(), trim(p_body)) returning id into v_id;
  select full_name into v_fac from public.faculty where id = p_faculty;
  select full_name into v_me from public.app_users where id = public.app_uid();
  for r in
    select distinct pc.user_id from public.sections s join public.courses c on c.id = s.course_id
      join public.programme_coordinators pc on pc.programme_id = c.programme_id
      where s.term_id = p_term and s.status <> 'withdrawn' and (s.faculty_id = p_faculty or s.suggested_faculty_id = p_faculty)
    union
    select distinct ur.user_id from public.sections s join public.courses c on c.id = s.course_id
      join public.user_roles ur on ur.role = case when c.level = 'UG' then 'ug_scheduler' else 'pg_scheduler' end
      where s.term_id = p_term and s.status <> 'withdrawn' and (s.faculty_id = p_faculty or s.suggested_faculty_id = p_faculty)
  loop
    if r.user_id <> public.app_uid() then
      perform public.notify(r.user_id, 'coordination_note', v_me || ' about ' || v_fac || ': ' || left(trim(p_body), 140), 'coordination_notes', v_id);
    end if;
  end loop;
  return v_id;
end $$;

-- Director decision. Only the Director can approve or decline.
create or replace function public.decide_override(p_override uuid, p_decision text, p_comment text)
returns void language plpgsql security definer set search_path = public as $$
declare o record; sid uuid;
begin
  if not public.has_role('director') then raise exception 'Only the Director can decide override requests'; end if;
  if p_decision not in ('approved','declined','more_info') then raise exception 'Unknown decision'; end if;
  update public.overrides set status = p_decision, director_comment = p_comment, decided_by = public.app_uid(), decided_at = now()
  where id = p_override returning * into o;
  foreach sid in array o.section_ids loop
    if p_decision = 'approved' then
      update public.sections set override_approved = true, status = 'drafted' where id = sid;
    elsif p_decision = 'declined' then
      update public.sections set faculty_id = null, status = 'drafted', override_approved = false where id = sid;
    end if;
  end loop;
  perform public.notify(o.requested_by, 'override_decision', 'Director decision (' || replace(p_decision, '_', ' ') || '): ' ||
    public.section_label(o.section_ids[1]) || coalesce(' - ' || p_comment, ''), 'overrides', o.id);
end $$;

-- Faculty acknowledge / query their own assignment.
create or replace function public.faculty_respond(p_section uuid, p_action text, p_message text default null)
returns void language plpgsql security definer set search_path = public as $$
declare s record;
begin
  select * into s from public.sections where id = p_section;
  if s.faculty_id is distinct from public.my_faculty_id() then raise exception 'Not your assignment'; end if;
  if p_action = 'acknowledge' then
    update public.sections set status = 'acknowledged' where id = p_section and status in ('sent','queried');
  elsif p_action = 'query' then
    update public.sections set status = 'queried' where id = p_section and status in ('sent','acknowledged');
    insert into public.queries (faculty_id, target_table, target_id, body) values (s.faculty_id, 'sections', p_section, coalesce(p_message, ''));
    perform public.notify_role(case (select level from public.courses where id = s.course_id) when 'UG' then 'ug_scheduler' else 'pg_scheduler' end,
      'query', 'Faculty query on ' || public.section_label(p_section) || ': ' || coalesce(p_message, ''), 'sections', p_section);
  else raise exception 'Unknown action'; end if;
end $$;

-- Coordinators: faculty names + availability only (no reasons, no load, no contract details).
-- course_limit: the effective number only (setting minus any partial release), never the reason.
create or replace function public.faculty_availability(p_term text)
returns table (id uuid, full_name text, expertise text[], available boolean, course_limit int)
language sql stable security definer set search_path = public as $$
  select f.id, f.full_name, f.expertise, not public.on_full_leave(f.id, p_term), public.course_limit_for(f.id, p_term)
  from public.faculty f
  where f.active and (public.has_role('coordinator') or public.is_overview())
  order by f.full_name
$$;

-- Coordinators: names of lecturers assigned to their own programme's sections.
create or replace function public.my_programme_faculty_names()
returns table (id uuid, full_name text)
language sql stable security definer set search_path = public as $$
  select distinct f.id, f.full_name from public.faculty f
  join public.sections s on s.faculty_id = f.id or s.suggested_faculty_id = f.id
  where public.coordinates_course(s.course_id)
$$;

-- Coordinators: adjunct contract STAGE for their own sections (no rate, hours or documents).
create or replace function public.my_programme_contract_stages()
returns table (section_id uuid, status text)
language sql stable security definer set search_path = public as $$
  select u.sid, c.status from public.contracts c
  cross join lateral unnest(c.section_ids) as u(sid)
  join public.sections s on s.id = u.sid
  where public.coordinates_course(s.course_id)
$$;

-- Director reminders: requests pending more than N working days (schedule with pg_cron, e.g. daily 07:00).
create or replace function public.remind_stale_overrides() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; d int;
begin
  select override_reminder_working_days into d from public.settings where id = 1;
  for r in select * from public.overrides where status = 'pending' loop
    if (select count(*) from generate_series(r.requested_at::date + 1, current_date, '1 day') g where extract(isodow from g) < 6) > d then
      perform public.notify_role('director', 'override_reminder', 'Reminder: override request pending since ' ||
        to_char(r.requested_at, 'DD Mon') || ': ' || public.section_label(r.section_ids[1]), 'overrides', r.id);
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- ============================================================ people (System Administrator)
-- Add or change a person, their roles, coordinator programmes and teaching profile in one step.
-- p_person: {id?, full_name, email, active, roles[], programmes[], faculty: {staff_id, type, department, expertise[], availability}|null}
create or replace function public.admin_save_person(p_person jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := nullif(p_person->>'id', '')::uuid;
  v_fac uuid;
  v_name text := trim(coalesce(p_person->>'full_name', ''));
  v_email text := lower(trim(coalesce(p_person->>'email', '')));
  v_active boolean := coalesce((p_person->>'active')::boolean, true);
  v_roles text[] := array(select distinct jsonb_array_elements_text(coalesce(p_person->'roles', '[]')));
  v_progs uuid[] := array(select distinct x::uuid from jsonb_array_elements_text(coalesce(p_person->'programmes', '[]')) x);
  v_f jsonb := p_person->'faculty';
  v_old app_users;
  v_old_roles text[] := '{}';
  v_old_progs uuid[] := '{}';
  v_sens text[];
begin
  if not public.has_role('system_admin') then raise exception 'Only the System Administrator can add or change people'; end if;
  if v_name = '' or v_email = '' then raise exception 'Name and email are required'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email address'; end if;
  if v_id is not null then
    select * into v_old from app_users where id = v_id;
    if not found then raise exception 'Person not found'; end if;
    v_old_roles := array(select role from user_roles where user_id = v_id);
    v_old_progs := array(select programme_id from programme_coordinators where user_id = v_id);
    if v_id = public.app_uid() and not v_active then raise exception 'You cannot deactivate your own account'; end if;
  end if;
  if exists (select 1 from app_users where lower(email) = v_email and id is distinct from v_id) then
    raise exception 'Someone already uses that email address'; end if;
  if ('faculty' = any(v_roles) or 'coordinator' = any(v_roles)) and (v_f is null or jsonb_typeof(v_f) <> 'object') then
    raise exception 'Faculty and coordinators need a teaching profile (staff ID and type)'; end if;
  if 'coordinator' = any(v_roles) and cardinality(v_progs) = 0 then raise exception 'Choose at least one programme for a coordinator'; end if;
  if not 'coordinator' = any(v_roles) then v_progs := '{}'; end if;

  -- Teaching profile
  v_fac := v_old.faculty_id;
  if v_f is not null and jsonb_typeof(v_f) = 'object' then
    if coalesce(trim(v_f->>'staff_id'), '') = '' then raise exception 'A staff ID is required for a teaching profile'; end if;
    if v_fac is null then
      insert into faculty (staff_id, full_name, type, department, expertise, email, active, max_credits, availability)
      values (trim(v_f->>'staff_id'), v_name, coalesce(v_f->>'type', 'full_time'), nullif(v_f->>'department', ''),
              array(select jsonb_array_elements_text(coalesce(v_f->'expertise', '[]'))), v_email, v_active,
              case when coalesce(v_f->>'type', 'full_time') = 'full_time' then 12 else 6 end, nullif(v_f->>'availability', ''))
      returning id into v_fac;
    else
      update faculty set staff_id = trim(v_f->>'staff_id'), full_name = v_name, type = coalesce(v_f->>'type', type),
        department = nullif(v_f->>'department', ''), expertise = array(select jsonb_array_elements_text(coalesce(v_f->'expertise', '[]'))),
        email = v_email, active = v_active where id = v_fac;
    end if;
  elsif v_fac is not null then
    update faculty set active = v_active where id = v_fac and active <> v_active;
  end if;

  -- Person
  if v_id is null then
    insert into app_users (email, full_name, faculty_id, active) values (v_email, v_name, v_fac, v_active) returning id into v_id;
  else
    update app_users set email = v_email, full_name = v_name, faculty_id = v_fac, active = v_active where id = v_id;
  end if;
  -- An account created earlier through the sign-in page links up now.
  update app_users set auth_user_id = (select id from auth.users where lower(email) = v_email limit 1)
    where id = v_id and auth_user_id is null;

  delete from user_roles where user_id = v_id;
  insert into user_roles (user_id, role) select v_id, r from unnest(v_roles) r;
  delete from programme_coordinators where user_id = v_id;
  insert into programme_coordinators (programme_id, user_id) select pid, v_id from unnest(v_progs) pid;

  if not exists (select 1 from app_users u join user_roles ur on ur.user_id = u.id where ur.role = 'system_admin' and u.active) then
    raise exception 'The Hub must keep at least one active System Administrator';
  end if;

  if v_old.id is null or (select array_agg(x order by x) from unnest(v_old_roles) x) is distinct from (select array_agg(x order by x) from unnest(v_roles) x)
     or (select array_agg(x order by x) from unnest(v_old_progs) x) is distinct from (select array_agg(x order by x) from unnest(v_progs) x) then
    insert into audit (user_id, action, table_name, record_id, old_value, new_value)
    values (public.app_uid(), 'set_roles', 'user_roles', v_id,
            case when v_old.id is null then null else jsonb_build_object('roles', v_old_roles, 'programmes', v_old_progs) end,
            jsonb_build_object('roles', v_roles, 'programmes', v_progs));
  end if;

  if v_old.id is null then
    perform public.notify(v_id, 'welcome', 'You have been added to the Teaching Assignment Hub. Sign in with ' || v_email || '.', 'app_users', v_id);
  elsif v_old_roles is distinct from v_roles then
    perform public.notify(v_id, 'roles_changed', 'Your Hub access was changed by the System Administrator.', 'app_users', v_id);
  end if;
  -- Tell the Director when key access changes or someone is deactivated.
  v_sens := array(select r from unnest(v_roles || v_old_roles) r
                  where r in ('system_admin','director','ug_scheduler','pg_scheduler','contracts_officer')
                    and (r = any(v_roles)) <> (r = any(v_old_roles)));
  if cardinality(v_sens) > 0 or (v_old.id is not null and v_old.active and not v_active) then
    perform public.notify_role('director', 'access_changed', v_name || ': ' ||
      case when v_old.id is not null and v_old.active and not v_active then 'deactivated' else 'key access changed (' || array_to_string(v_sens, ', ') || ')' end ||
      ' by the System Administrator.', 'app_users', v_id);
  end if;
  return v_id;
end $$;

-- How many current or upcoming sections a person still holds (shown before deactivating). Count only, no detail.
create or replace function public.admin_open_assignments(p_faculty uuid) returns int
language sql stable security definer set search_path = public as $$
  select case when public.has_role('system_admin') then
    (select count(*)::int from sections s join terms t on t.id = s.term_id
     where s.faculty_id = p_faculty and s.status <> 'withdrawn' and t.end_date >= current_date)
  else 0 end
$$;

-- ============================================================ row-level security
alter table public.settings enable row level security;
alter table public.academic_years enable row level security;
alter table public.terms enable row level security;
alter table public.programmes enable row level security;
alter table public.faculty enable row level security;
alter table public.app_users enable row level security;
alter table public.user_roles enable row level security;
alter table public.programme_coordinators enable row level security;
alter table public.rooms enable row level security;
alter table public.courses enable row level security;
alter table public.overrides enable row level security;
alter table public.sections enable row level security;
alter table public.leave enable row level security;
alter table public.leave_private enable row level security;
alter table public.duty_types enable row level security;
alter table public.duty_weightings enable row level security;
alter table public.duties enable row level security;
alter table public.supervision enable row level security;
alter table public.contracts enable row level security;
alter table public.comments enable row level security;
alter table public.queries enable row level security;
alter table public.notifications enable row level security;
alter table public.audit enable row level security;
alter table public.coordination_notes enable row level security;
alter table public.direct_messages enable row level security;

-- Reference data everyone signed in may read.
create policy read_all on public.settings for select to authenticated using (true);
create policy director_edit on public.settings for update to authenticated using (public.has_role('director')) with check (public.has_role('director'));
create policy read_all on public.academic_years for select to authenticated using (true);
create policy read_all on public.terms for select to authenticated using (true);
create policy read_all on public.programmes for select to authenticated using (true);
create policy read_all on public.rooms for select to authenticated using (true);
create policy sched_edit on public.rooms for all to authenticated using (public.is_scheduler()) with check (public.is_scheduler());
create policy read_all on public.courses for select to authenticated using (true);
create policy sched_edit on public.courses for all to authenticated using (public.can_edit_level(level)) with check (public.can_edit_level(level));
create policy read_all on public.duty_types for select to authenticated using (true);
create policy read_all on public.duty_weightings for select to authenticated using (true);
create policy director_edit on public.duty_weightings for all to authenticated using (public.has_role('director')) with check (public.has_role('director'));

-- People
-- Deactivated people still read their own row, so the app can tell them they are deactivated.
create policy self_or_overview on public.app_users for select to authenticated
  using (auth_user_id = auth.uid() or public.is_overview() or public.has_role('contracts_officer') or public.has_role('system_admin')
         or public.has_role('coordinator'));  -- coordinators: staff directory, so note and message authors show by name
create policy own_roles on public.user_roles for select to authenticated using (user_id = public.app_uid() or public.is_overview() or public.has_role('system_admin')
  or (role in ('director','ug_scheduler','pg_scheduler') and public.has_role('coordinator')));  -- coordinators can see who to message
create policy own_links on public.programme_coordinators for select to authenticated using (user_id = public.app_uid() or public.is_overview() or public.has_role('system_admin') or public.has_role('coordinator'));
-- No direct insert/update/delete on people tables: the System Administrator uses RPC admin_save_person.

-- Faculty profiles: own record, or overview roles and Contracts/Admin. Coordinators get names via RPC only.
create policy faculty_read on public.faculty for select to authenticated
  using (id = public.my_faculty_id() or public.is_overview() or public.has_role('contracts_officer') or public.has_role('system_admin')
         or public.my_lecturer(id));
create policy faculty_admin on public.faculty for all to authenticated
  using (public.has_role('contracts_officer') or public.is_scheduler()) with check (public.has_role('contracts_officer') or public.is_scheduler());

-- Sections (teaching assignments)
create policy sections_read on public.sections for select to authenticated
  using (public.is_overview() or public.has_role('contracts_officer')
         or faculty_id = public.my_faculty_id()
         or public.coordinates_course(course_id)
         or (public.has_role('coordinator') and status <> 'withdrawn'));  -- the shared UG + PG schedule
create policy sections_sched_write on public.sections for all to authenticated
  using (public.can_edit_level((select level from public.courses c where c.id = course_id)))
  with check (public.can_edit_level((select level from public.courses c where c.id = course_id)));
-- Coordinator: submit requests for own programme; edit/withdraw only while still "requested".
create policy coord_insert on public.sections for insert to authenticated
  with check (public.coordinates_course(course_id) and status = 'requested' and faculty_id is null);
create policy coord_update on public.sections for update to authenticated
  using (public.coordinates_course(course_id) and status = 'requested')
  with check (public.coordinates_course(course_id) and status in ('requested','withdrawn') and faculty_id is null);
create policy coord_delete on public.sections for delete to authenticated
  using (public.coordinates_course(course_id) and status = 'requested');

-- Overrides: schedulers and Director see the register; changes go through RPCs.
create policy overrides_read on public.overrides for select to authenticated
  using (public.is_overview() or requested_by = public.app_uid()
         or exists (select 1 from public.sections s where s.id = any(section_ids) and public.coordinates_course(s.course_id)));

-- Leave: dates and "on leave" for overview roles, Contracts/Admin and the faculty member.
create policy leave_read on public.leave for select to authenticated
  using (public.is_overview() or public.has_role('contracts_officer') or faculty_id = public.my_faculty_id() or public.my_lecturer(faculty_id));
create policy leave_write on public.leave for all to authenticated
  using (public.has_role('contracts_officer') or public.has_role('director'))
  with check (public.has_role('contracts_officer') or public.has_role('director'));
-- Leave reasons and documents: the faculty member, Director and Contracts/Admin only (NOT schedulers).
create policy leave_private_read on public.leave_private for select to authenticated
  using (public.has_role('director') or public.has_role('contracts_officer')
         or exists (select 1 from public.leave l where l.id = leave_id and l.faculty_id = public.my_faculty_id()));
create policy leave_private_write on public.leave_private for all to authenticated
  using (public.has_role('contracts_officer') or public.has_role('director'))
  with check (public.has_role('contracts_officer') or public.has_role('director'));

-- Duties and supervision
create policy duties_read on public.duties for select to authenticated
  using (public.is_overview() or public.has_role('contracts_officer') or faculty_id = public.my_faculty_id() or public.my_lecturer(faculty_id));
create policy duties_write on public.duties for all to authenticated
  using (public.has_role('contracts_officer') or public.has_role('director'))
  with check (public.has_role('contracts_officer') or public.has_role('director'));
create policy supervision_read on public.supervision for select to authenticated
  using (public.is_overview() or public.has_role('contracts_officer') or faculty_id = public.my_faculty_id() or public.my_lecturer(faculty_id));
create policy supervision_write on public.supervision for all to authenticated
  using (public.has_role('contracts_officer') or public.has_role('director'))
  with check (public.has_role('contracts_officer') or public.has_role('director'));

-- Contracts: Contracts/Admin edit; overview roles read; adjunct sees own.
create policy contracts_read on public.contracts for select to authenticated
  using (public.is_overview() or public.has_role('contracts_officer') or faculty_id = public.my_faculty_id());
create policy contracts_write on public.contracts for all to authenticated
  using (public.has_role('contracts_officer')) with check (public.has_role('contracts_officer'));

-- Comment thread between coordinator and scheduler
create policy comments_read on public.comments for select to authenticated
  using (public.is_overview() or exists (select 1 from public.sections s where s.id = section_id and public.coordinates_course(s.course_id)));
create policy comments_insert on public.comments for insert to authenticated
  with check (author_user_id = public.app_uid() and (public.is_overview()
    or exists (select 1 from public.sections s where s.id = section_id and public.coordinates_course(s.course_id))));

-- Faculty queries (on assignments, duties, leave)
create policy queries_read on public.queries for select to authenticated
  using (faculty_id = public.my_faculty_id() or public.is_overview() or public.has_role('contracts_officer'));
create policy queries_insert on public.queries for insert to authenticated
  with check (faculty_id = public.my_faculty_id());
create policy queries_answer on public.queries for update to authenticated
  using (public.is_overview() or public.has_role('contracts_officer'));

-- Coordination notes: about my lecturers, or written by me; overview roles see all. Written via RPC only.
create policy notes_read on public.coordination_notes for select to authenticated
  using (public.is_overview() or author_user_id = public.app_uid() or public.my_lecturer(faculty_id) or faculty_id = public.my_faculty_id());

-- Direct messages: only the sender and the recipient. Sent and marked read via RPCs only.
create policy dm_read on public.direct_messages for select to authenticated
  using (from_user_id = public.app_uid() or to_user_id = public.app_uid());

-- Notifications: your own only.
create policy notif_own on public.notifications for select to authenticated using (recipient_user_id = public.app_uid());
create policy notif_mark on public.notifications for update to authenticated
  using (recipient_user_id = public.app_uid()) with check (recipient_user_id = public.app_uid());

-- Audit log: Director and schedulers read; written only by triggers.
create policy audit_read on public.audit for select to authenticated
  using (public.is_overview() or (public.has_role('system_admin') and table_name in ('app_users','user_roles','faculty')));

-- Anonymous visitors get nothing.
revoke all on all tables in schema public from anon;
revoke execute on all functions in schema public from anon;
