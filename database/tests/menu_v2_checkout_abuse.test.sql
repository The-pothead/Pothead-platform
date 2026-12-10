\set ON_ERROR_STOP on
begin;
-- Avoid a fixed-window rollover during this short disposable fixture.
select pg_sleep(case when mod(floor(extract(epoch from clock_timestamp()))::bigint,600)>590 then (601-mod(floor(extract(epoch from clock_timestamp()))::bigint,600))::double precision else 0 end);
update pothead_private.preview_gate set enabled=true;
do $$ begin
 if has_table_privilege('anon','pothead_private.menu_v2_checkout_rate_budget','SELECT') or has_table_privilege('service_role','pothead_private.menu_v2_checkout_rate_budget','SELECT') or has_function_privilege('anon','public.pothead_preview_menu_v2_checkout_rate_take(text,text)','EXECUTE') or has_function_privilege('authenticated','public.pothead_preview_menu_v2_checkout_rate_take(text,text)','EXECUTE') then raise exception 'rate privilege leak';end if;
end $$;
insert into pothead_private.menu_v2_checkout_rate_budget values(floor(extract(epoch from clock_timestamp())/600)::bigint-1,repeat('c',64),'issue',12);
set local role service_role;
do $$ begin
 for i in 1..12 loop if not public.pothead_preview_menu_v2_checkout_rate_take(repeat('a',64),'issue') then raise exception 'early limit';end if;end loop;
 if public.pothead_preview_menu_v2_checkout_rate_take(repeat('a',64),'issue') then raise exception 'issue limit bypass';end if;
 if not public.pothead_preview_menu_v2_checkout_rate_take(repeat('b',64),'issue') then raise exception 'network isolation';end if;
 for i in 1..24 loop if not public.pothead_preview_menu_v2_checkout_rate_take(repeat('a',64),'reserve') then raise exception 'early reserve limit';end if;end loop;
 if public.pothead_preview_menu_v2_checkout_rate_take(repeat('a',64),'reserve') then raise exception 'reserve limit bypass';end if;
 begin perform public.pothead_preview_menu_v2_checkout_rate_take('bad','issue');raise exception 'bad input accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_CHECKOUT_COMMAND' then raise;end if;end;
end $$;
reset role;
do $$ begin if exists(select 1 from pothead_private.menu_v2_checkout_rate_budget where network_digest=repeat('c',64)) then raise exception 'cleanup failed';end if;end $$;
-- Fill only this rollback fixture to the global row ceiling.
insert into pothead_private.menu_v2_checkout_rate_budget(window_id,network_digest,action,used)
select floor(extract(epoch from clock_timestamp())/600)::bigint,lpad(i::text,64,'0'),'issue',1
from generate_series(1,4093) i;
set local role service_role;
do $cap_test$ begin
 if public.pothead_preview_menu_v2_checkout_rate_take(repeat('d',64),'issue') then raise exception 'row ceiling bypass';end if;
 if not public.pothead_preview_menu_v2_checkout_rate_take(repeat('b',64),'issue') then raise exception 'existing bucket wrongly denied at ceiling';end if;
end $cap_test$;
reset role;
do $cap_test$ begin if (select count(*) from pothead_private.menu_v2_checkout_rate_budget)<>4096 then raise exception 'row ceiling mismatch';end if;end $cap_test$;
rollback;
