\set ON_ERROR_STOP on
begin;
insert into pothead_private.preview_gate(enabled) values(true);
do $$ begin
 if has_function_privilege('anon','public.pothead_preview_stock()','EXECUTE') or has_table_privilege('authenticated','pothead_private.stock_movements','INSERT') then raise exception 'stock grant leak'; end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000002","session_id":"00000000-0000-4000-8000-000000000012"}',true);
do $$ begin
 begin perform public.pothead_preview_stock(); raise exception 'nonowner stock access'; exception when raise_exception then if sqlerrm<>'PH_OWNER_REQUIRED' then raise; end if; end;
end $$;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $$
declare i uuid; p uuid; k uuid:=gen_random_uuid(); a jsonb;
begin
 select (value->>'id')::uuid into i from jsonb_array_elements(public.pothead_preview_menu()->'inventory') where value->>'sku'='CI-ING';
 select (value->>'id')::uuid into p from jsonb_array_elements(public.pothead_preview_menu()->'inventory') where value->>'sku'='CI-PKG';
 if i is null or p is null then raise exception 'fixture inventory missing'; end if;
 a:=public.pothead_preview_stock_move(k,i,'purchase',1,'kg',1000,'CI purchase');
 if a<>public.pothead_preview_stock_move(k,i,'purchase',1000,'g',1000,'CI purchase') then raise exception 'retry mismatch'; end if;
 perform public.pothead_preview_stock_move(gen_random_uuid(),p,'opening',10,'each',null,'CI opening');
 begin perform public.pothead_preview_stock_move(gen_random_uuid(),p,'opening',10,'each',null,'duplicate'); raise exception 'opening duplicated'; exception when raise_exception then if sqlerrm<>'PH_OPENING_EXISTS' then raise; end if; end;
 begin perform public.pothead_preview_stock_move(gen_random_uuid(),p,'adjustment',-11,'each',null,'CI shortage'); raise exception 'negative stock accepted'; exception when raise_exception then if sqlerrm<>'PH_STOCK_SHORTAGE' then raise; end if; end;
 perform public.pothead_preview_stock_move(gen_random_uuid(),i,'waste',50,'g',null,'CI waste');
 perform public.pothead_preview_stock_move(gen_random_uuid(),p,'adjustment',-1,'each',null,'CI correction');
 select value into a from jsonb_array_elements(public.pothead_preview_stock()->'items') where value->>'id'=i::text;
 if (a->>'on_hand')::numeric<>950 or (a->>'purchase_cents')::numeric<>1000 then raise exception 'ingredient ledger mismatch'; end if;
 select value into a from jsonb_array_elements(public.pothead_preview_stock()->'items') where value->>'id'=p::text;
 if (a->>'on_hand')::numeric<>9 then raise exception 'packaging ledger mismatch'; end if;
 raise notice 'PH-022A PASS: owner-only ledger, conversion, idempotent purchases, opening, adjustment, waste and nonnegative stock';
end $$;
reset role;
rollback;
