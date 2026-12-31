alter table public.accounts
  add column if not exists skin text not null default 'default';

alter table public.accounts
  drop constraint if exists accounts_skin_check;

alter table public.accounts
  add constraint accounts_skin_check
  check (skin in ('default', 'dr_spider'));
