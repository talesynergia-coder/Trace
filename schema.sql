-- ============================================================================
-- TRACE — Supabase schema
-- Run once: Supabase dashboard → SQL Editor → New query → paste this → Run.
-- Safe to re-run.
-- ============================================================================

create extension if not exists pgcrypto;

-- ---------- Tables ----------------------------------------------------------

create table if not exists public.collections (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name        text not null,
  emoji       text not null default '✨',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.memories (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind           text not null default 'note'
                 check (kind in ('note','idea','link','photo','voice','file')),
  title          text not null default '',
  content        text not null default '',
  url            text,
  tags           text[] not null default '{}',
  collection_id  uuid references public.collections(id) on delete set null,
  file_path      text,
  file_name      text,
  file_type      text,
  file_size      bigint,
  thumb          text,
  pinned         boolean not null default false,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index if not exists memories_user_created_idx on public.memories (user_id, created_at desc);
create index if not exists memories_user_updated_idx on public.memories (user_id, updated_at desc);
create index if not exists collections_user_idx      on public.collections (user_id);

-- ---------- Row Level Security: every user only ever sees their own rows ----

alter table public.memories    enable row level security;
alter table public.collections enable row level security;

drop policy if exists "memories: owner full access" on public.memories;
create policy "memories: owner full access" on public.memories
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "collections: owner full access" on public.collections;
create policy "collections: owner full access" on public.collections
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ---------- Private file storage (photos, voice, documents) -----------------
-- Files live at   <user_id>/<memory_id>/<filename>   and are only readable by that user.

insert into storage.buckets (id, name, public, file_size_limit)
values ('trace-files', 'trace-files', false, 26214400)   -- 25 MB per file
on conflict (id) do nothing;

drop policy if exists "trace-files: owner read"   on storage.objects;
drop policy if exists "trace-files: owner insert" on storage.objects;
drop policy if exists "trace-files: owner update" on storage.objects;
drop policy if exists "trace-files: owner delete" on storage.objects;

create policy "trace-files: owner read" on storage.objects
  for select to authenticated
  using (bucket_id = 'trace-files' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "trace-files: owner insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'trace-files' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "trace-files: owner update" on storage.objects
  for update to authenticated
  using (bucket_id = 'trace-files' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'trace-files' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "trace-files: owner delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'trace-files' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------- Realtime: push changes to every signed-in device instantly ------

do $$
begin
  begin
    alter publication supabase_realtime add table public.memories;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.collections;
  exception when duplicate_object then null;
  end;
end $$;

-- ---------- AI usage log (powers the per-user daily limit in the "ask" function) ----------
-- Users can read and add their own rows but never edit or delete them, so the limit can't be reset.

create table if not exists public.ai_usage (
  id          bigint generated always as identity primary key,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind        text not null default 'ask',
  created_at  timestamptz not null default now()
);
create index if not exists ai_usage_user_time_idx on public.ai_usage (user_id, created_at desc);
alter table public.ai_usage enable row level security;

drop policy if exists "ai_usage: owner read"   on public.ai_usage;
drop policy if exists "ai_usage: owner insert" on public.ai_usage;
create policy "ai_usage: owner read"   on public.ai_usage for select to authenticated using (auth.uid() = user_id);
create policy "ai_usage: owner insert" on public.ai_usage for insert to authenticated with check (auth.uid() = user_id);
