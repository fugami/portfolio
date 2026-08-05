-- ===========================================================================
-- Supabase schema for the portfolio site.
-- Run this in the Supabase SQL editor when you're ready to move off the local
-- JSON store. Then set the env vars from .env.local.example and the app will
-- read/write Supabase automatically — no code changes needed.
-- ===========================================================================

create table if not exists public.projects (
  id            text primary key,
  date          date not null,
  title         text not null,
  -- v2 archive model: multi-value facets. Element 0 is the PRIMARY (drives
  -- display); filtering matches ANY element.
  disciplines   text[] not null default '{}',  -- e.g. {"Fashion","Film & Video"}
  format        text,                            -- format value(s) + optional date-precision metadata
  roles         text[] not null default '{}',   -- credits; roles[1] is the lead
  collaborators text[] not null default '{}',   -- blurred client/collaborator
  featured      boolean not null default false,
  link_type     text not null default 'page' check (link_type in ('external','page')),
  external_url  text,
  slug          text unique,
  thumbnail     text,                            -- auto-pulled index thumbnail
  cover_image   text,                            -- hero for the project page
  content       text,
  published     boolean not null default true,
  created_at    timestamptz not null default now()
);

-- Migrating an existing table from the v1 shape? Run once:
--   alter table public.projects
--     add column if not exists disciplines   text[] not null default '{}',
--     add column if not exists format         text,
--     add column if not exists roles          text[] not null default '{}',
--     add column if not exists collaborators  text[] not null default '{}',
--     add column if not exists thumbnail      text;
-- then re-run `npm run import-supabase` to backfill from the migrated store.json.

create table if not exists public.roles (
  id          text primary key,
  start_year  int not null,
  end_year    int,                 -- null = present
  org         text not null,
  role        text not null default '',
  details     text,
  created_at  timestamptz not null default now()
);

create index if not exists projects_date_idx on public.projects (date desc);
create index if not exists projects_disciplines_idx on public.projects using gin (disciplines);
create index if not exists projects_roles_idx on public.projects using gin (roles);
create index if not exists projects_collaborators_idx on public.projects using gin (collaborators);
create index if not exists roles_start_year_idx on public.roles (start_year desc);

-- ---------------------------------------------------------------------------
-- Row Level Security
-- Public site reads published projects + all roles with the anon key.
-- Writes go through the service-role key (server-side), which bypasses RLS.
-- ---------------------------------------------------------------------------
alter table public.projects enable row level security;
alter table public.roles enable row level security;

drop policy if exists "public read published projects" on public.projects;
create policy "public read published projects"
  on public.projects for select
  using (published = true);

drop policy if exists "public read roles" on public.roles;
create policy "public read roles"
  on public.roles for select
  using (true);

-- ---------------------------------------------------------------------------
-- Storage bucket for cover/inline images (public read).
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('media', 'media', true)
on conflict (id) do nothing;

drop policy if exists "public read media" on storage.objects;
create policy "public read media"
  on storage.objects for select
  using (bucket_id = 'media');
