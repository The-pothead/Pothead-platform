\set ON_ERROR_STOP on
begin;
-- PH-014 CI fixture already installed. Gate is initially empty.
do $$ begin
 if has_function_privilege('anon','public.pothead_preview_place(uuid,uuid,uuid,jsonb)','EXECUTE') or has_function_privilege('service_role','public.pothead_preview_queue()','EXECUTE') or has_table_privilege('authenticated','pothead_private.preview_gate','SELECT') or has_function_privilege('authenticated','pothead_private.place_demo_order(uuid,uuid,uuid,jsonb)','EXECUTE') then raise exception 'unexpected preview grant'; end if;
 raise notice 'PH-015 PASS: raw engine and gate remain private; no anonymous mutations';
end $$;
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $$ begin
 begin perform public.pothead_preview_catalog(); raise exception 'disabled gate accepted'; exception when raise_exception then if sqlerrm<>'PH_PREVIEW_DISABLED' then raise; end if; end;
 raise notice 'PH-015 PASS: empty preview gate fails closed';
end $$;
reset role;
insert into pothead_private.preview_gate(enabled) values(true);
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000002","session_id":"00000000-0000-4000-8000-000000000012"}',true);
do $$ begin
 begin perform public.pothead_preview_queue(); raise exception 'nonowner accepted'; exception when raise_exception then if sqlerrm<>'PH_OWNER_REQUIRED' then raise; end if; end;
 raise notice 'PH-015 PASS: other authenticated user cannot see queue';
end $$;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $$
declare r jsonb; oid uuid; k uuid:=gen_random_uuid(); q jsonb;
begin
 if jsonb_array_length(public.pothead_preview_catalog())<>5 then raise exception 'catalog mismatch'; end if;
 r:=public.pothead_preview_place('40000000-0000-4000-8000-000000000004','50000000-0000-4000-8000-000000000004',k,'[{"menu_id":"classic","quantity":1,"quoted_price_cents":1000}]');
 oid:=(r->>'order_id')::uuid;
 if r<>public.pothead_preview_place('40000000-0000-4000-8000-000000000004','50000000-0000-4000-8000-000000000004',k,'[{"menu_id":"classic","quantity":1,"quoted_price_cents":1000}]') then raise exception 'retry mismatch'; end if;
 perform public.pothead_preview_transition(oid,'preparing');
 perform public.pothead_preview_transition(oid,'ready');
 perform public.pothead_preview_transition(oid,'collected');
 select value into q from jsonb_array_elements(public.pothead_preview_queue()) where value->>'id'=oid::text;
 if q->>'status' is distinct from 'collected' or jsonb_array_length(q->'requirements')<>2 then raise exception 'queue mismatch'; end if;
 raise notice 'PH-015 PASS: owner catalog, persistent demo order, replay, queue, preparation and collection';
end $$;
reset role;
rollback;
