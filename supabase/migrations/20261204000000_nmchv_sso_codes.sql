create table if not exists public.nmchv_sso_codes (
  code_hash text primary key check (code_hash ~ '^[0-9a-f]{64}$'),
  user_id uuid not null references auth.users (id) on delete cascade,
  redirect_uri text not null,
  access_token text not null,
  refresh_token text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists nmchv_sso_codes_expires_at_idx
  on public.nmchv_sso_codes (expires_at);

alter table public.nmchv_sso_codes enable row level security;

revoke all on public.nmchv_sso_codes from public, anon, authenticated;
grant all on public.nmchv_sso_codes to service_role;
