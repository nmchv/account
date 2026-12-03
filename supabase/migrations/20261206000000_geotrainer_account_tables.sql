begin;

create table if not exists public.geotrainer_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  source_id text not null,
  legacy_username text,
  attempt_data jsonb not null,
  created_at timestamptz not null default now(),
  unique (user_id, source_id)
);

create index if not exists geotrainer_attempts_user_created_idx
  on public.geotrainer_attempts (user_id, created_at desc);

alter table public.geotrainer_attempts enable row level security;

drop policy if exists "geotrainer_attempts_select_own" on public.geotrainer_attempts;
create policy "geotrainer_attempts_select_own" on public.geotrainer_attempts
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "geotrainer_attempts_select_admin" on public.geotrainer_attempts;
create policy "geotrainer_attempts_select_admin" on public.geotrainer_attempts
  for select to authenticated using (public.is_admin());

drop policy if exists "geotrainer_attempts_insert_own" on public.geotrainer_attempts;
create policy "geotrainer_attempts_insert_own" on public.geotrainer_attempts
  for insert to authenticated with check (user_id = (select auth.uid()));

drop policy if exists "geotrainer_attempts_update_own" on public.geotrainer_attempts;
create policy "geotrainer_attempts_update_own" on public.geotrainer_attempts
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on public.geotrainer_attempts from public, anon, authenticated;
grant select, insert, update on public.geotrainer_attempts to authenticated;
grant all on public.geotrainer_attempts to service_role;

create table if not exists public.geotrainer_links (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  legacy_key text not null,
  legacy_name text not null,
  linked_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (legacy_key)
);

create index if not exists geotrainer_links_legacy_key_idx
  on public.geotrainer_links (legacy_key);

alter table public.geotrainer_links enable row level security;

drop policy if exists "geotrainer_links_select_own" on public.geotrainer_links;
create policy "geotrainer_links_select_own" on public.geotrainer_links
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "geotrainer_links_insert_own" on public.geotrainer_links;
create policy "geotrainer_links_insert_own" on public.geotrainer_links
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and lower(email) = lower(coalesce((select auth.jwt() ->> 'email'), ''))
  );

drop policy if exists "geotrainer_links_update_own" on public.geotrainer_links;
create policy "geotrainer_links_update_own" on public.geotrainer_links
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and lower(email) = lower(coalesce((select auth.jwt() ->> 'email'), ''))
  );

do $$
begin
  if to_regprocedure('public.is_admin()') is not null then
    execute 'drop policy if exists "geotrainer_links_select_admin" on public.geotrainer_links';
    execute 'create policy "geotrainer_links_select_admin" on public.geotrainer_links for select to authenticated using (public.is_admin())';
  end if;
end $$;

revoke all on public.geotrainer_links from public, anon;
grant select, insert, update on public.geotrainer_links to authenticated;
grant all on public.geotrainer_links to service_role;

create or replace function public.link_geotrainer_account(
  p_email text,
  p_legacy_key text,
  p_legacy_name text
)
returns public.geotrainer_links
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid;
  v_email text;
  v_row public.geotrainer_links;
begin
  v_uid := auth.uid();
  v_email := lower(coalesce(auth.jwt() ->> 'email', ''));
  if v_uid is null or v_email = '' then
    raise exception 'not_authenticated';
  end if;
  if lower(coalesce(p_email, '')) <> v_email then
    raise exception 'email_mismatch';
  end if;
  if coalesce(trim(p_legacy_key), '') = '' then
    raise exception 'legacy_key_required';
  end if;

  insert into public.geotrainer_links (user_id, email, legacy_key, legacy_name, linked_at, updated_at)
  values (
    v_uid,
    v_email,
    trim(p_legacy_key),
    coalesce(nullif(trim(p_legacy_name), ''), trim(p_legacy_key)),
    now(),
    now()
  )
  on conflict (user_id) do update set
    email = excluded.email,
    legacy_key = excluded.legacy_key,
    legacy_name = excluded.legacy_name,
    updated_at = now()
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.link_geotrainer_account(text, text, text) from public, anon;
grant execute on function public.link_geotrainer_account(text, text, text) to authenticated;

create or replace function public.sync_geotrainer_attempts(p_legacy_name text, p_attempts jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid;
  v_item jsonb;
  v_source text;
  v_created timestamptz;
  v_count integer := 0;
begin
  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  if p_attempts is null or jsonb_typeof(p_attempts) <> 'array' then
    return 0;
  end if;

  for v_item in select value from jsonb_array_elements(p_attempts)
  loop
    v_source := coalesce(
      nullif(v_item ->> 'source_id', ''),
      coalesce(v_item ->> 'ts', '') || ':' || coalesce(v_item ->> 'id', '')
    );
    if v_source = '' or v_source = ':' then
      continue;
    end if;

    begin
      v_created := to_timestamp((v_item ->> 'ts')::double precision / 1000.0);
    exception when others then
      v_created := now();
    end;
    if v_created is null then
      v_created := now();
    end if;

    insert into public.geotrainer_attempts (user_id, source_id, legacy_username, attempt_data, created_at)
    values (
      v_uid,
      v_source,
      nullif(trim(coalesce(p_legacy_name, '')), ''),
      v_item,
      v_created
    )
    on conflict (user_id, source_id) do update set
      legacy_username = coalesce(excluded.legacy_username, geotrainer_attempts.legacy_username),
      attempt_data = excluded.attempt_data;
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

revoke all on function public.sync_geotrainer_attempts(text, jsonb) from public, anon;
grant execute on function public.sync_geotrainer_attempts(text, jsonb) to authenticated;

create or replace function public.record_geotrainer_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_project_id uuid;
begin
  select p.id into v_project_id
  from public.projects p
  where p.slug = 'geotrainer';
  if v_project_id is null then
    raise exception 'Project registry entry geotrainer is missing';
  end if;

  insert into public.user_activity (
    user_id, project_id, event_type, source_event_id, metadata, created_at
  )
  select
    new.user_id,
    v_project_id,
    'test_completed',
    'geo:' || new.source_id,
    jsonb_build_object('legacy_username', new.legacy_username),
    new.created_at
  where not exists (
    select 1
    from public.user_activity a
    where a.user_id = new.user_id
      and a.project_id = v_project_id
      and a.source_event_id = 'geo:' || new.source_id
  );
  return new;
end;
$$;

drop trigger if exists geotrainer_account_activity on public.geotrainer_attempts;
create trigger geotrainer_account_activity
  after insert on public.geotrainer_attempts
  for each row execute function public.record_geotrainer_activity();

notify pgrst, 'reload schema';
commit;
