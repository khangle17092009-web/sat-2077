-- SAT://2077 — Supabase Schema & Row Level Security
-- Run this SQL in your Supabase project's SQL Editor

create table if not exists public.sat_user_state (
  user_id uuid primary key references auth.users (id) on delete cascade,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.sat_user_state enable row level security;

create policy "Users can view their own SAT state"
  on public.sat_user_state for select
  using (auth.uid() = user_id);

create policy "Users can insert their own SAT state"
  on public.sat_user_state for insert
  with check (auth.uid() = user_id);

create policy "Users can update their own SAT state"
  on public.sat_user_state for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Optional Storage Bucket for PDF uploads (<= 50MB per file on Supabase Free)
insert into storage.buckets (id, name, public)
values ('sat-pdfs', 'sat-pdfs', true)
on conflict (id) do nothing;

create policy "Authenticated users can upload SAT PDFs"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'sat-pdfs' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "Anyone can read SAT PDFs"
  on storage.objects for select
  using (bucket_id = 'sat-pdfs');
