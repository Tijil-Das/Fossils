-- Migration: Add new columns to resources table for v2 publish schema
-- Run this in your Supabase SQL Editor

alter table public.resources
  add column if not exists title text,
  add column if not exists description text,
  add column if not exists drive_url text,
  add column if not exists thumbnail_url text,
  add column if not exists category text,
  add column if not exists tags text[] default '{}';

-- Drop thumbnail_public_id if it exists
alter table public.resources 
  drop column if exists thumbnail_public_id;

-- Drop old columns if safe to do so (comment out if you have existing data to migrate)
-- alter table public.resources drop column if exists file_name;
-- alter table public.resources drop column if exists metadata;
-- alter table public.resources drop column if exists drive_file_id;

-- Ensure RLS policies exist
do $$
begin
  if not exists (
    select 1 from pg_policies where tablename = 'resources' and policyname = 'Public read'
  ) then
    create policy "Public read" on public.resources for select using (true);
  end if;

  if not exists (
    select 1 from pg_policies where tablename = 'resources' and policyname = 'Publisher insert'
  ) then
    create policy "Publisher insert" on public.resources
      for insert with check (auth.uid() = publisher_id);
  end if;

  if not exists (
    select 1 from pg_policies where tablename = 'resources' and policyname = 'Publisher update'
  ) then
    create policy "Publisher update" on public.resources
      for update using (auth.uid() = publisher_id);
  end if;

  if not exists (
    select 1 from pg_policies where tablename = 'resources' and policyname = 'Publisher delete'
  ) then
    create policy "Publisher delete" on public.resources
      for delete using (auth.uid() = publisher_id);
  end if;
end $$;
