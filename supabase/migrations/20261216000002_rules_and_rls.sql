-- SoE Teaching Assignment Hub: helper functions, conflict rules, triggers, RPCs and row-level security.
-- Every access rule below is enforced by Postgres, not only by the web page.

-- ============================================================ who is signed in
create or replace function public.app_uid() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.app_users where auth_user_id = auth.uid()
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
  foreach t in array array['sections','overrides','leave','duties','supervision','contracts','settings','duty_weightings','faculty','courses','rooms','queries'] loop
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function public.audit_row()', t, t);
  end loop;
end $$;

-- ============================================================ RPCs (the only way some roles can change data)

-- Scheduler asks the Director to approve an over-limit assignment.
create or replace function public.request_override(p_section uuid, p_reason text, p_role_type text)
returns uuid language plpgsql security definer set search_path = public as $$
declare s record; v_id uuid; v_count int; v_limit int;
begin
  select s.*, c.level into s from public.sections s join public.courses c on c.id = s.course_id where s.id = p_section;
  if not public.can_edit_level(s.level) then raise exception 'Only the % scheduler can request this override', s.level; end if;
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
create or replace function public.faculty_availability(p_term text)
returns table (id uuid, full_name text, expertise text[], available boolean)
language sql stable security definer set search_path = public as $$
  select f.id, f.full_name, f.expertise, not public.on_full_leave(f.id, p_term)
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
create policy self_or_overview on public.app_users for select to authenticated
  using (id = public.app_uid() or public.is_overview() or public.has_role('contracts_officer'));
create policy own_roles on public.user_roles for select to authenticated using (user_id = public.app_uid() or public.is_overview());
create policy own_links on public.programme_coordinators for select to authenticated using (user_id = public.app_uid() or public.is_overview());

-- Faculty profiles: own record, or overview roles and Contracts/Admin. Coordinators get names via RPC only.
create policy faculty_read on public.faculty for select to authenticated
  using (id = public.my_faculty_id() or public.is_overview() or public.has_role('contracts_officer'));
create policy faculty_admin on public.faculty for all to authenticated
  using (public.has_role('contracts_officer') or public.is_scheduler()) with check (public.has_role('contracts_officer') or public.is_scheduler());

-- Sections (teaching assignments)
create policy sections_read on public.sections for select to authenticated
  using (public.is_overview() or public.has_role('contracts_officer')
         or faculty_id = public.my_faculty_id()
         or public.coordinates_course(course_id));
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
create policy overrides_read on public.overrides for select to authenticated using (public.is_overview());

-- Leave: dates and "on leave" for overview roles, Contracts/Admin and the faculty member.
create policy leave_read on public.leave for select to authenticated
  using (public.is_overview() or public.has_role('contracts_officer') or faculty_id = public.my_faculty_id());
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
  using (public.is_overview() or public.has_role('contracts_officer') or faculty_id = public.my_faculty_id());
create policy duties_write on public.duties for all to authenticated
  using (public.has_role('contracts_officer') or public.has_role('director'))
  with check (public.has_role('contracts_officer') or public.has_role('director'));
create policy supervision_read on public.supervision for select to authenticated
  using (public.is_overview() or public.has_role('contracts_officer') or faculty_id = public.my_faculty_id());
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

-- Notifications: your own only.
create policy notif_own on public.notifications for select to authenticated using (recipient_user_id = public.app_uid());
create policy notif_mark on public.notifications for update to authenticated
  using (recipient_user_id = public.app_uid()) with check (recipient_user_id = public.app_uid());

-- Audit log: Director and schedulers read; written only by triggers.
create policy audit_read on public.audit for select to authenticated using (public.is_overview());

-- Anonymous visitors get nothing.
revoke all on all tables in schema public from anon;
revoke execute on all functions in schema public from anon;
