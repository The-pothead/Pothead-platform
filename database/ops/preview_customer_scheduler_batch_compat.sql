-- PH-053K.1: explicit preview-only operational patch, NOT a migration.
-- Confirm Pothead-preview project in connection UI before execution. Requires separate authorization.
-- No invocation, cron change, gate change, credential read or health reset.
do $$
declare original text; changed text; p oid; old_condition constant text:='n_completed between 0 and 1'; new_condition constant text:='n_completed between 0 and 2';
begin
 p:=to_regprocedure('pothead_scheduler_private.menu_v2_tick(boolean)');
 if p is null then raise exception 'PH_SCHEDULER_MISSING';end if;
 select pg_get_functiondef(oid) into strict original from pg_proc where oid=p and not prosecdef and proowner=(select oid from pg_roles where rolname='postgres');
 if position('https://yozgttytfcfornpsxcie.supabase.co/functions/v1/pothead-customer-sandbox' in original)=0 or position('pg_try_advisory_xact_lock(520052,1)' in original)=0 or position('n_reviews=0 and n_failed=0 and '||old_condition in original)=0 then raise exception 'PH_SCHEDULER_SOURCE_MISMATCH';end if;
 if (length(original)-length(replace(original,old_condition,'')))/length(old_condition)<>1 then raise exception 'PH_SCHEDULER_SOURCE_MISMATCH';end if;
 if has_function_privilege('anon',p,'EXECUTE') or has_function_privilege('authenticated',p,'EXECUTE') or has_function_privilege('service_role',p,'EXECUTE') then raise exception 'PH_SCHEDULER_GRANT_MISMATCH';end if;
 changed:=replace(original,old_condition,new_condition);
 execute changed;
 if pg_get_functiondef(p) is distinct from changed then raise exception 'PH_SCHEDULER_REPLACEMENT_MISMATCH';end if;
end $$;
