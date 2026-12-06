\set ON_ERROR_STOP on
begin;
insert into pothead_private.preview_gate(enabled) values(true);
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $$
declare i uuid; p uuid; a jsonb; d uuid:='40000000-0000-4000-8000-000000000004'; s uuid:='50000000-0000-4000-8000-000000000004'; o uuid; c jsonb:='[{"menu_id":"classic","quantity":1,"quoted_price_cents":1000}]';
begin
 select (value->>'id')::uuid into i from jsonb_array_elements(public.pothead_preview_menu()->'inventory') where value->>'sku'='CI-ING';
 select (value->>'id')::uuid into p from jsonb_array_elements(public.pothead_preview_menu()->'inventory') where value->>'sku'='CI-PKG';
 perform public.pothead_preview_stock_move(gen_random_uuid(),i,'purchase',1,'kg',1000,'CI purchase');
 perform public.pothead_preview_stock_move(gen_random_uuid(),p,'opening',1,'each',null,'CI opening');
 begin perform public.pothead_preview_enable_stock(); raise exception 'legacy allocation accepted'; exception when raise_exception then if sqlerrm<>'PH_LEGACY_ALLOCATIONS' then raise; end if; end;
 for o in select (value->>'id')::uuid from jsonb_array_elements(public.pothead_preview_queue()) where value->>'status'='confirmed' loop perform public.pothead_preview_transition(o,'cancelled'); end loop;
 perform public.pothead_preview_enable_stock();
 o:=(public.pothead_preview_place(d,s,gen_random_uuid(),c)->>'order_id')::uuid;
 select value into a from jsonb_array_elements(public.pothead_preview_stock()->'items') where value->>'id'=p::text;
 if (a->>'reserved')::numeric<>1 or (a->>'available')::numeric<>0 then raise exception 'reserve mismatch'; end if;
 begin perform public.pothead_preview_place(d,s,gen_random_uuid(),c); raise exception 'oversold stock'; exception when raise_exception then if sqlerrm<>'PH_STOCK_SHORTAGE' then raise; end if; end;
 begin perform public.pothead_preview_stock_move(gen_random_uuid(),p,'waste',1,'each',null,'CI waste'); raise exception 'reserved stock wasted'; exception when raise_exception then if sqlerrm<>'PH_STOCK_SHORTAGE' then raise; end if; end;
 perform public.pothead_preview_transition(o,'cancelled'); perform public.pothead_preview_transition(o,'cancelled');
 select value into a from jsonb_array_elements(public.pothead_preview_stock()->'items') where value->>'id'=p::text;
 if (a->>'reserved')::numeric<>0 or (a->>'on_hand')::numeric<>1 then raise exception 'release mismatch'; end if;
 o:=(public.pothead_preview_place(d,s,gen_random_uuid(),c)->>'order_id')::uuid;
 perform public.pothead_preview_transition(o,'preparing'); perform public.pothead_preview_transition(o,'preparing'); perform public.pothead_preview_transition(o,'ready'); perform public.pothead_preview_transition(o,'collected');
 select value into a from jsonb_array_elements(public.pothead_preview_stock()->'items') where value->>'id'=p::text;
 if (a->>'reserved')::numeric<>0 or (a->>'on_hand')::numeric<>0 then raise exception 'consume mismatch'; end if;
 select value into a from jsonb_array_elements(public.pothead_preview_stock()->'items') where value->>'id'=i::text;
 if (a->>'on_hand')::numeric<>850 then raise exception 'ingredient mismatch'; end if;
 raise notice 'PH-022B PASS: legacy activation guard, stock reservation, shortage, protected reserved stock, cancellation and consumption replay';
end $$;
reset role;
rollback;
