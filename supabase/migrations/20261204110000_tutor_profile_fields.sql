alter table public.profiles
  add column if not exists main_goal text not null default '',
  add column if not exists directions jsonb not null default '[]'::jsonb,
  add column if not exists start_date date,
  add column if not exists status text not null default 'Активно занимается',
  add column if not exists motivation text not null default '',
  add column if not exists notify_freq text not null default 'all';
