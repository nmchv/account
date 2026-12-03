begin;

alter table public.profiles
  add column if not exists avatar_config jsonb;

grant select (avatar_config) on public.profiles to authenticated;
grant update (avatar_config) on public.profiles to authenticated;

create or replace function public.nmchv_guard_avatar_config_access()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.avatar_config is distinct from old.avatar_config
     and not public.cc_maintenance_gate('avatar') then
    raise exception 'avatar_access_required';
  end if;
  return new;
end;
$$;

drop trigger if exists nmchv_guard_avatar_config_access on public.profiles;
create trigger nmchv_guard_avatar_config_access
before update of avatar_config on public.profiles
for each row execute function public.nmchv_guard_avatar_config_access();

commit;
