create table if not exists public.billionaire_content (
  uri text primary key,
  name text not null,
  country text,
  industry text,
  bio_original text,
  bio_bg text not null default '',
  image_url text,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.billionaire_content enable row level security;
revoke all on public.billionaire_content from anon, authenticated;
grant all on public.billionaire_content to service_role;
