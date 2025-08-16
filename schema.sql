-- Supabase SQL schema for Pump Pilot (simplified, aligns with PRD)
-- Run this in Supabase SQL editor. Create storage bucket 'photos' (public) separately.

create table if not exists profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  weak_points text,
  created_at timestamp with time zone default now()
);

create table if not exists exercises (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  name text not null,
  bodypart text,
  created_at timestamp with time zone default now()
);

create table if not exists sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  date date not null,
  day_name text not null,
  created_at timestamp with time zone default now()
);

create table if not exists sets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  session_id uuid references sessions(id) on delete cascade,
  exercise_id uuid references exercises(id) on delete set null,
  weight numeric,
  reps integer not null,
  created_at timestamp with time zone default now()
);

-- Feedback is dual-use:
-- 1) Session feedback (link via session_id)
-- 2) Daily check-ins (leave session_id null, set date + metrics)
create table if not exists feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  session_id uuid references sessions(id) on delete cascade,
  date date default (now()::date),
  sleep_hours numeric,
  stress int,
  pumps int,
  soreness int,
  fatigue int,
  created_at timestamp with time zone default now()
);

create table if not exists macro_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  name text not null,
  calories int,
  protein_g int,
  carbs_g int,
  fats_g int,
  created_at timestamp with time zone default now()
);

-- Unique per user + date so upsert works
create table if not exists macro_days (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  date date not null,
  day_of_week text,
  macro_profile_id uuid references macro_profiles(id) on delete set null,
  created_at timestamp with time zone default now(),
  unique(user_id, date)
);

create table if not exists meals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  date date not null,
  macro_profile_id uuid references macro_profiles(id) on delete set null,
  name text not null,
  protein_g int default 0,
  carbs_g int default 0,
  fats_g int default 0,
  created_at timestamp with time zone default now()
);

create table if not exists bodyweights (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  date date not null,
  weight numeric not null,
  created_at timestamp with time zone default now()
);

-- Storage: Create bucket 'photos' (public). Files stored under folder {user_id}/
-- Enable RLS for all tables and add policies

alter table profiles enable row level security;
alter table exercises enable row level security;
alter table sessions enable row level security;
alter table sets enable row level security;
alter table feedback enable row level security;
alter table macro_profiles enable row level security;
alter table macro_days enable row level security;
alter table meals enable row level security;
alter table bodyweights enable row level security;

-- RLS policies (basic owner-only access)
create policy "Owner can read own" on profiles for select using ( auth.uid() = user_id );
create policy "Owner can upsert own" on profiles for insert with check ( auth.uid() = user_id );
create policy "Owner can update own" on profiles for update using ( auth.uid() = user_id );

create policy "Owner read" on exercises for select using ( auth.uid() = user_id );
create policy "Owner write" on exercises for insert with check ( auth.uid() = user_id );
create policy "Owner update" on exercises for update using ( auth.uid() = user_id );
create policy "Owner delete" on exercises for delete using ( auth.uid() = user_id );

create policy "Owner read" on sessions for select using ( auth.uid() = user_id );
create policy "Owner write" on sessions for insert with check ( auth.uid() = user_id );
create policy "Owner update" on sessions for update using ( auth.uid() = user_id );
create policy "Owner delete" on sessions for delete using ( auth.uid() = user_id );

create policy "Owner read" on sets for select using ( auth.uid() = user_id );
create policy "Owner write" on sets for insert with check ( auth.uid() = user_id );
create policy "Owner delete" on sets for delete using ( auth.uid() = user_id );

create policy "Owner read" on feedback for select using ( auth.uid() = user_id );
create policy "Owner write" on feedback for insert with check ( auth.uid() = user_id );
create policy "Owner delete" on feedback for delete using ( auth.uid() = user_id );

create policy "Owner read" on macro_profiles for select using ( auth.uid() = user_id );
create policy "Owner write" on macro_profiles for insert with check ( auth.uid() = user_id );
create policy "Owner update" on macro_profiles for update using ( auth.uid() = user_id );
create policy "Owner delete" on macro_profiles for delete using ( auth.uid() = user_id );

create policy "Owner read" on macro_days for select using ( auth.uid() = user_id );
create policy "Owner write" on macro_days for insert with check ( auth.uid() = user_id );
create policy "Owner upsert update" on macro_days for update using ( auth.uid() = user_id );
create policy "Owner delete" on macro_days for delete using ( auth.uid() = user_id );

create policy "Owner read" on meals for select using ( auth.uid() = user_id );
create policy "Owner write" on meals for insert with check ( auth.uid() = user_id );
create policy "Owner delete" on meals for delete using ( auth.uid() = user_id );

create policy "Owner read" on bodyweights for select using ( auth.uid() = user_id );
create policy "Owner write" on bodyweights for insert with check ( auth.uid() = user_id );
create policy "Owner delete" on bodyweights for delete using ( auth.uid() = user_id );
