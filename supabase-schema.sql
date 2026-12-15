-- DIT STUDY [TEST] — Supabase starter schema
-- Run in Supabase SQL Editor. Review policies and bucket visibility before production.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null check (char_length(username) between 3 and 24),
  display_name text,
  role text not null default 'student' check (role in ('student','admin')),
  xp integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  post_type text not null check (post_type in ('homework','question','resource')),
  subject text not null,
  course_code text,
  title text not null,
  description text not null,
  submission_status text not null default 'For reference',
  resource_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.post_files (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  file_path text not null,
  file_name text not null,
  mime_type text,
  file_size bigint,
  created_at timestamptz not null default now()
);

create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);

create table if not exists public.post_likes (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(post_id,user_id)
);

create table if not exists public.bookmarks (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(post_id,user_id)
);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  reporter_id uuid not null references auth.users(id) on delete cascade,
  reason text not null,
  status text not null default 'open' check (status in ('open','reviewed','dismissed')),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.posts enable row level security;
alter table public.post_files enable row level security;
alter table public.comments enable row level security;
alter table public.post_likes enable row level security;
alter table public.bookmarks enable row level security;
alter table public.reports enable row level security;

-- Public reading is intentional because the requested community is public.
create policy "profiles are publicly readable" on public.profiles for select using (true);
create policy "users create own profile" on public.profiles for insert with check (auth.uid() = id);
create policy "users update own profile" on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);

create policy "posts are publicly readable" on public.posts for select using (true);
create policy "signed-in users create posts" on public.posts for insert to authenticated with check (auth.uid() = user_id);
create policy "authors update own posts" on public.posts for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "authors delete own posts" on public.posts for delete to authenticated using (auth.uid() = user_id);

create policy "post files are publicly readable" on public.post_files for select using (true);
create policy "users add own file records" on public.post_files for insert to authenticated with check (auth.uid() = user_id);
create policy "owners delete own file records" on public.post_files for delete to authenticated using (auth.uid() = user_id);

create policy "comments publicly readable" on public.comments for select using (true);
create policy "signed-in users comment" on public.comments for insert to authenticated with check (auth.uid() = user_id);
create policy "authors delete own comments" on public.comments for delete to authenticated using (auth.uid() = user_id);

create policy "likes publicly readable" on public.post_likes for select using (true);
create policy "users like as self" on public.post_likes for insert to authenticated with check (auth.uid() = user_id);
create policy "users remove own likes" on public.post_likes for delete to authenticated using (auth.uid() = user_id);

create policy "bookmarks private to owner" on public.bookmarks for select to authenticated using (auth.uid() = user_id);
create policy "users bookmark as self" on public.bookmarks for insert to authenticated with check (auth.uid() = user_id);
create policy "users remove own bookmarks" on public.bookmarks for delete to authenticated using (auth.uid() = user_id);

create policy "users submit own reports" on public.reports for insert to authenticated with check (auth.uid() = reporter_id);
create policy "reporters see own reports" on public.reports for select to authenticated using (auth.uid() = reporter_id);

-- Storage:
-- Create a bucket named homework-files in Supabase Dashboard.
-- For public attachments, configure public read and authenticated upload policies.
-- Example policies for an existing bucket:
create policy "public can read homework files" on storage.objects for select using (bucket_id = 'homework-files');
create policy "authenticated users upload homework files" on storage.objects for insert to authenticated with check (bucket_id = 'homework-files' and auth.uid()::text = (storage.foldername(name))[1]);
create policy "users delete own homework files" on storage.objects for delete to authenticated using (bucket_id = 'homework-files' and auth.uid()::text = (storage.foldername(name))[1]);

-- NOTE:
-- Do not allow clients to set their own role to admin. Assign admin role manually
-- in SQL Editor after verifying the account:
-- update public.profiles set role = 'admin' where username = 'your_admin_username';
-- Protect role updates with a trigger or stricter column-level/server-side controls before production.
