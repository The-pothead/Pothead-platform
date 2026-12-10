\set ON_ERROR_STOP on
begin;
\i database/tests/menu_v2_stock_fixture.sql
-- The worker is reachable only by service_role, and new checkout defaults off.
do $$ begin
 if has_function_privilege('anon','public.pothead_menu_v2_payment_worker(text,uuid,uuid,jsonb)','EXECUTE') or has_function_privilege('authenticated','public.pothead_menu_v2_payment_worker(text,uuid,uuid,jsonb)','EXECUTE') or not has_function_privilege('service_role','public.pothead_menu_v2_payment_worker(text,uuid,uuid,jsonb)','EXECUTE') then raise exception 'payment worker grants incorrect';end if;
end $$;
set local role service_role;
do $$ begin
 begin perform public.pothead_menu_v2_payment_worker('begin','52000000-0000-4000-8000-000000000001',gen_random_uuid(),null);raise exception 'payment gate unexpectedly open';exception when raise_exception then if sqlerrm<>'PH_V2_PAYMENT_DISABLED' then raise;end if;end;
end $$;
reset role;
rollback;
