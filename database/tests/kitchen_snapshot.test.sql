\set ON_ERROR_STOP on
begin;
insert into pothead_private.preview_gate(enabled) values(true);
do $$ begin
 if has_function_privilege('anon','public.pothead_preview_kitchen(uuid,uuid,text,integer)','EXECUTE') then raise exception 'guest kitchen grant'; end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000002","session_id":"00000000-0000-4000-8000-000000000012"}',true);
do $$ begin
 begin perform public.pothead_preview_kitchen('40000000-0000-4000-8000-000000000004',null,'all',0); raise exception 'nonowner kitchen access'; exception when raise_exception then if sqlerrm<>'PH_OWNER_REQUIRED' then raise; end if; end;
end $$;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $$
declare d uuid:='40000000-0000-4000-8000-000000000004'; s uuid:='50000000-0000-4000-8000-000000000004'; o uuid; cancelled uuid; q jsonb; c jsonb:='[{"menu_id":"classic","quantity":1,"quoted_price_cents":1000}]'; baseline bigint; n bigint;
begin
 q:=public.pothead_preview_kitchen(d,s,'all',0); baseline:=(q->>'queue_total')::bigint;
 o:=(public.pothead_preview_place(d,s,gen_random_uuid(),c)->>'order_id')::uuid;
 cancelled:=(public.pothead_preview_place(d,s,gen_random_uuid(),c)->>'order_id')::uuid;
 perform public.pothead_preview_transition(cancelled,'cancelled');
 perform public.pothead_preview_transition(o,'preparing');
 perform public.pothead_preview_transition(o,'ready');
 q:=public.pothead_preview_kitchen(d,s,'all',0);
 if (q->>'queue_total')::bigint<>baseline+2 then raise exception 'queue count mismatch'; end if;
 if not exists(select 1 from jsonb_array_elements(q->'queue') where value->>'id'=o::text and value->>'status'='ready') then raise exception 'ready not visible'; end if;
 if not exists(select 1 from jsonb_array_elements(q->'production') where value->>'menu_item_id'='classic' and (value->>'ready')::int=1) then raise exception 'production count mismatch'; end if;
 if not exists(select 1 from jsonb_array_elements(q->'requirements') where value->>'unit'='each' and (value->>'released')::numeric>=1 and (value->>'planned_used')::numeric>=1) then raise exception 'requirements mismatch'; end if;
 q:=public.pothead_preview_kitchen(d,s,'ready',0);
 if (q->>'queue_total')::bigint<>1 or jsonb_array_length(q->'queue')<>1 then raise exception 'filter mismatch'; end if;
 q:=public.pothead_preview_kitchen(d,s,'ready',50);
 if (q->>'queue_total')::bigint<>1 or jsonb_array_length(q->'queue')<>0 then raise exception 'pagination mismatch'; end if;
 perform public.pothead_preview_transition(o,'collected');
 q:=public.pothead_preview_kitchen(d,s,'collected',0);
 if (q->>'queue_total')::bigint<>1 then raise exception 'collection mismatch'; end if;
 begin perform public.pothead_preview_kitchen(d,'50000000-0000-4000-8000-000000000001','all',0); raise exception 'cross-drop slot accepted'; exception when raise_exception then if sqlerrm<>'PH_INVALID_KITCHEN_FILTER' then raise; end if; end;
 raise notice 'PH-023 PASS: owner-only drop/slot snapshot, historical requirements, cancelled exclusion, ready filter, pagination and collection';
end $$;
reset role;
rollback;
