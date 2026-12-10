\set ON_ERROR_STOP on
-- Preview-only operator installation. Never run on a live scheduler or production.
-- Verify connected project independently; explicit operator acknowledgement is not a project identity check.
\if :{?confirmed_preview_project}
\else
 \echo 'Supply -v confirmed_preview_project=yozgttytfcfornpsxcie only after verifying the target.'
 \quit
\endif
begin;
select set_config('pothead.confirmed_preview_project', :'confirmed_preview_project', true);
do $$ begin
 if current_setting('pothead.confirmed_preview_project',true) is distinct from 'yozgttytfcfornpsxcie' then raise exception 'PH_SCHEDULER_WRONG_PROJECT';end if;
 if not exists(select 1 from pg_extension e join pg_namespace n on n.oid=e.extnamespace where e.extname='http' and e.extversion='1.6' and n.nspname='pothead_scheduler_private') or not exists(select 1 from pg_extension where extname='pg_cron' and extversion='1.6.4') or not exists(select 1 from pg_extension e join pg_namespace n on n.oid=e.extnamespace where e.extname='supabase_vault' and e.extversion='0.3.2' and n.nspname='vault') then raise exception 'PH_SCHEDULER_EXTENSION_MISMATCH';end if;
end $$;
\ir preview_customer_scheduler_install_core.sql
commit;
