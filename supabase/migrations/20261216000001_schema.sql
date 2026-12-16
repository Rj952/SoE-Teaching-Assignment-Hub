-- SoE Teaching Assignment Hub: schema, rules and row-level security
-- One record per teaching assignment (public.sections) linked to a faculty ID.
-- UG / PG / Combined dashboards are filtered views of the same rows.
-- Created by Dr. Rohan Jowallah

create extension if not exists pgcrypto;

-- ============================================================ reference data
create table public.settings (
  id int primary key default 1 check (id = 1),
  course_limit int not null default 3 check (course_limit between 1 and 12),
  workload_threshold numeric,                 -- blank until the Director sets it
  unstaffed_warning_days int not null default 42,
  override_reminder_working_days int not null default 3,
  low_enrolment_ratio numeric not null default 0.4,
  updated_by uuid,
  updated_at timestamptz
);
insert into public.settings (id) values (1);

create table public.academic_years (
  id text primary key,                         -- e.g. 2026-27
  label text not null,
  start_date date not null,
  end_date date not null
);

create table public.terms (
  id text primary key,                         -- e.g. 2026-27-S2
  academic_year_id text not null references public.academic_years(id),
  name text not null,                          -- Semester 1, Semester 2, Summer
  seq int not null,
  start_date date not null,
  end_date date not null
);

create table public.programmes (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  name text not null,
  level text not null check (level in ('UG','PG'))
);

create table public.faculty (
  id uuid primary key default gen_random_uuid(),
  staff_id text unique not null,
  full_name text not null,
  type text not null check (type in ('full_time','part_time','adjunct')),
  department text,
  max_credits int,
  availability text,
  expertise text[] not null default '{}',
  email text unique,
  active boolean not null default true
);

-- People who can sign in. auth_user_id is linked on first sign-in by email.
create table public.app_users (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete set null,
  email text unique not null,
  full_name text not null,
  faculty_id uuid references public.faculty(id),
  active boolean not null default true   -- deactivated people cannot sign in; history is kept
);

create table public.user_roles (
  user_id uuid not null references public.app_users(id) on delete cascade,
  role text not null check (role in ('system_admin','coordinator','ug_scheduler','pg_scheduler','faculty','contracts_officer','director')),
  primary key (user_id, role)
);

create table public.programme_coordinators (
  programme_id uuid not null references public.programmes(id) on delete cascade,
  user_id uuid not null references public.app_users(id) on delete cascade,
  primary key (programme_id, user_id)
);

create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  building text,
  capacity int not null,
  equipment text
);

create table public.courses (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  title text not null,
  level text not null check (level in ('UG','PG')),
  programme_id uuid not null references public.programmes(id),
  credits int not null default 3,
  delivery_mode text not null check (delivery_mode in ('face_to_face','online','blended')),
  semester text
);

-- ============================================================ overrides (before sections: sections point to them)
create table public.overrides (
  id uuid primary key default gen_random_uuid(),
  faculty_id uuid not null references public.faculty(id),
  section_ids uuid[] not null,
  term_id text not null references public.terms(id),
  course_count int not null,
  course_limit int not null,
  total_workload numeric,
  reason text not null,
  role_type text not null check (role_type in ('staffing_shortage','specialist_expertise','overload_pay','temporary_cover','other')),
  requested_by uuid not null references public.app_users(id),
  requested_at timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending','approved','declined','more_info')),
  director_comment text,
  decided_by uuid references public.app_users(id),
  decided_at timestamptz
);

-- ============================================================ the single source of truth
create table public.sections (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id),
  term_id text not null references public.terms(id),
  section_no text not null default 'A',
  faculty_id uuid references public.faculty(id),
  suggested_faculty_id uuid references public.faculty(id),
  day text check (day in ('Mon','Tue','Wed','Thu','Fri','Sat','Sun')),
  start_time time,
  end_time time,
  room_id uuid references public.rooms(id),
  online_link text,
  expected_enrolment int,
  actual_enrolment int,
  cap int,
  submitted_by uuid references public.app_users(id),
  submitted_at timestamptz default now(),
  status text not null default 'requested' check (status in
    ('requested','drafted','pending_override','sent','acknowledged','queried','room_confirmed','published','withdrawn')),
  needs_reassignment boolean not null default false,
  override_approved boolean not null default false,
  override_id uuid references public.overrides(id),
  acknowledged_warnings jsonb not null default '[]',
  notes text,
  unique (course_id, term_id, section_no)
);
create index sections_term_faculty on public.sections(term_id, faculty_id);
create index sections_term_room on public.sections(term_id, room_id, day);
create index sections_course on public.sections(course_id);

-- ============================================================ leave (public part / private part)
create table public.leave (
  id uuid primary key default gen_random_uuid(),
  faculty_id uuid not null references public.faculty(id),
  is_full boolean not null,
  courses_released int not null default 0,
  start_date date not null,
  end_date date not null check (end_date >= start_date),
  status text not null default 'pending' check (status in ('pending','approved')),  -- Director approves
  approved_by uuid references public.app_users(id),
  approval_date date,
  entered_by uuid references public.app_users(id),
  entered_at timestamptz default now()
);
create index leave_faculty on public.leave(faculty_id, start_date, end_date);

-- Leave type, reason and documents: faculty member, Director, Contracts/Admin only.
create table public.leave_private (
  leave_id uuid primary key references public.leave(id) on delete cascade,
  leave_type text not null check (leave_type in ('sabbatical','study','research_release','secondment','vacation','sick','other','partial_release')),
  reason text,
  document text
);

-- ============================================================ duties
create table public.duty_types (
  code text primary key,
  label text not null,
  category text not null check (category in ('supervision','coordination','committee','other')),
  unit text not null
);

create table public.duty_weightings (
  id uuid primary key default gen_random_uuid(),
  duty_type text not null references public.duty_types(code),
  value numeric,                               -- course-equivalents per unit; blank until the Director sets it
  effective_academic_year text not null references public.academic_years(id),
  set_by uuid references public.app_users(id),
  set_at timestamptz,
  unique (duty_type, effective_academic_year)
);

create table public.duties (
  id uuid primary key default gen_random_uuid(),
  faculty_id uuid not null references public.faculty(id),
  duty_type text not null references public.duty_types(code),
  title text not null,
  academic_year_id text not null references public.academic_years(id),
  term_id text references public.terms(id),    -- null = whole academic year
  start_date date,
  end_date date,
  approved_by uuid references public.app_users(id),
  status text not null default 'pending' check (status in ('pending','approved'))
);

create table public.supervision (
  id uuid primary key default gen_random_uuid(),
  faculty_id uuid not null references public.faculty(id),
  student_ref text not null,                   -- identifier only, never the student record
  level text not null check (level in ('MA','MPhil','PhD','EdD','UG project')),
  role text not null check (role in ('main','co')),
  student_status text not null check (student_status in ('active','writing_up','completed','withdrawn')),
  academic_year_id text references public.academic_years(id),
  term_id text references public.terms(id),
  start_date date,
  expected_completion date
);

-- ============================================================ adjunct contracts
create table public.contracts (
  id uuid primary key default gen_random_uuid(),
  faculty_id uuid not null references public.faculty(id),
  term_id text references public.terms(id),
  section_ids uuid[] not null default '{}',
  rate numeric,
  currency text default 'JMD',
  hours numeric,
  status text not null default 'drafted' check (status in ('drafted','approved','issued','signed')),
  start_date date,
  end_date date,
  due_date date,
  documents text[] not null default '{}',
  updated_at timestamptz default now()
);

-- ============================================================ conversation, notifications, audit
create table public.comments (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null references public.sections(id) on delete cascade,
  author_user_id uuid not null references public.app_users(id),
  kind text not null default 'comment' check (kind in ('comment','change_request')),
  body text not null,
  at timestamptz not null default now(),
  status text
);

create table public.queries (
  id uuid primary key default gen_random_uuid(),
  faculty_id uuid not null references public.faculty(id),
  target_table text not null check (target_table in ('sections','duties','supervision','leave')),
  target_id uuid not null,
  body text not null,
  status text not null default 'open' check (status in ('open','answered','closed')),
  at timestamptz not null default now(),
  response text
);

-- Notes between coordinators (UG and PG) and schedulers about one lecturer's load in one term.
create table public.coordination_notes (
  id uuid primary key default gen_random_uuid(),
  faculty_id uuid not null references public.faculty(id),
  term_id text not null references public.terms(id),
  author_user_id uuid not null references public.app_users(id),
  body text not null,
  at timestamptz not null default now()
);
create index coordination_notes_fac on public.coordination_notes(faculty_id, term_id);

-- Direct messages between programme coordinators. Optionally tagged with the lecturer and term they are about.
create table public.direct_messages (
  id uuid primary key default gen_random_uuid(),
  from_user_id uuid not null references public.app_users(id),
  to_user_id uuid not null references public.app_users(id),
  body text not null check (char_length(body) <= 4000),
  faculty_id uuid references public.faculty(id),
  term_id text references public.terms(id),
  at timestamptz not null default now(),
  read_at timestamptz
);
create index direct_messages_to on public.direct_messages(to_user_id, read_at);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_user_id uuid not null references public.app_users(id) on delete cascade,
  type text not null,
  message text not null,
  related_table text,
  related_id uuid,
  created_at timestamptz not null default now(),
  read boolean not null default false
);
create index notifications_recipient on public.notifications(recipient_user_id, read);

create table public.audit (
  id uuid primary key default gen_random_uuid(),
  at timestamptz not null default now(),
  user_id uuid,
  action text not null,
  table_name text not null,
  record_id uuid,
  old_value jsonb,
  new_value jsonb
);
create index audit_record on public.audit(table_name, record_id);
