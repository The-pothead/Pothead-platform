\set ON_ERROR_STOP on
begin;
insert into pothead_private.preview_gate(enabled) values(true);
do $$ begin
 if has_function_privilege('anon','public.pothead_preview_finance(uuid,integer)','EXECUTE') or has_table_privilege('authenticated','pothead_private.drop_expenses','UPDATE') then raise exception 'finance grant leak'; end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000002","session_id":"00000000-0000-4000-8000-000000000012"}',true);
do $$ begin
 begin perform public.pothead_preview_finance('40000000-0000-4000-8000-000000000004',0); raise exception 'nonowner finance access'; exception when raise_exception then if sqlerrm<>'PH_OWNER_REQUIRED' then raise; end if; end;
end $$;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $$
declare d uuid:='40000000-0000-4000-8000-000000000004'; s uuid:='50000000-0000-4000-8000-000000000004'; i uuid:='20000000-0000-4000-8000-000000000001'; p uuid:='20000000-0000-4000-8000-000000000002'; e uuid:=gen_random_uuid(); o uuid; q jsonb; r jsonb; baseline bigint;
begin
 q:=public.pothead_preview_finance(d,0);
 if not exists(select 1 from jsonb_array_elements(q->'menu') where value->>'menu_item_id'='classic' and value->'estimated_unit_cost_cents'='null'::jsonb) then raise exception 'unknown cost represented as known'; end if;
 baseline:=(q->'sales'->>'booked_cents')::bigint;
 o:=(public.pothead_preview_place(d,s,gen_random_uuid(),'[{"menu_id":"classic","quantity":1,"quoted_price_cents":1000}]')->>'order_id')::uuid;
 q:=public.pothead_preview_finance(d,0);
 if (q->'sales'->>'booked_cents')::bigint<>baseline+1000 or q->'costs'->'estimated_booked_cost_cents'<>'null'::jsonb then raise exception 'missing cost gate failed'; end if;
 perform public.pothead_preview_stock_move(gen_random_uuid(),i,'purchase',1,'kg',1000,'CI cost');
 perform public.pothead_preview_stock_move(gen_random_uuid(),p,'purchase',10,'each',500,'CI cost');
 q:=public.pothead_preview_finance(d,0);
 if not exists(select 1 from jsonb_array_elements(q->'menu') where value->>'menu_item_id'='classic' and (value->>'estimated_unit_cost_cents')::int=200) then raise exception 'recipe cost mismatch'; end if;
 r:=public.pothead_preview_expense(e,d,'fuel','CI fuel',300,current_date);
 if r<>public.pothead_preview_expense(e,d,'fuel','CI fuel',300,current_date) then raise exception 'expense retry mismatch'; end if;
 q:=public.pothead_preview_finance(d,0);
 if (q->>'expense_cents')::int<>300 or (q->>'purchase_spend_all_drops_cents')::int<>1500 then raise exception 'expense/purchase mismatch'; end if;
 perform public.pothead_preview_void_expense(e,'CI correction'); perform public.pothead_preview_void_expense(e,'CI correction');
 perform public.pothead_preview_transition(o,'cancelled');
 q:=public.pothead_preview_finance(d,0);
 if (q->>'expense_cents')::int<>0 or (q->'sales'->>'booked_cents')::bigint<>baseline or (q->'sales'->>'cancelled_cents')::bigint<1000 then raise exception 'void/cancellation mismatch'; end if;
 if jsonb_array_length(q->'expenses')<>1 or q->'expenses'->0->>'void_reason'<>'CI correction' then raise exception 'void history lost'; end if;
 raise notice 'PH-024 PASS: owner authorization, missing cost, purchase-based estimate, expense retry, void history and cancellation';
end $$;
reset role;
rollback;
