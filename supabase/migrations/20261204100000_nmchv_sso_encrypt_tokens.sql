alter table public.nmchv_sso_codes
  add column if not exists tokens_ciphertext text,
  add column if not exists tokens_iv text;

alter table public.nmchv_sso_codes
  drop column if exists access_token,
  drop column if exists refresh_token;

alter table public.nmchv_sso_codes
  alter column tokens_ciphertext set not null,
  alter column tokens_iv set not null;
