\set ON_ERROR_STOP on
begin;
insert into pothead_private.preview_gate(enabled) values(true);
do $$ begin
 if has_function_privilege('anon','public.pothead_preview_menu()','EXECUTE') or has_function_privilege('anon','public.pothead_preview_save_recipe(uuid,text,integer,text,text,jsonb)','EXECUTE') or has_table_privilege('authenticated','pothead_private.recipe_versions','UPDATE') then raise exception 'menu privilege leak'; end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000002","session_id":"00000000-0000-4000-8000-000000000012"}',true);
do $$ begin
 begin perform public.pothead_preview_menu(); raise exception 'nonowner accessed menu'; exception when raise_exception then if sqlerrm<>'PH_OWNER_REQUIRED' then raise; end if; end;
end $$;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $$
declare i uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); k uuid:=gen_random_uuid(); r jsonb; c jsonb; src uuid:='40000000-0000-4000-8000-000000000004'; d uuid:=gen_random_uuid(); a text:=to_char((now() at time zone 'America/Chicago')-interval '1 day','YYYY-MM-DD"T"HH24:MI'); b text:=to_char((now() at time zone 'America/Chicago')+interval '2 days','YYYY-MM-DD"T"HH24:MI'); s text:=to_char((now() at time zone 'America/Chicago')+interval '3 days','YYYY-MM-DD"T"HH24:MI'); e text:=to_char((now() at time zone 'America/Chicago')+interval '3 days 100 minutes','YYYY-MM-DD"T"HH24:MI'); q jsonb;
begin
 perform public.pothead_preview_inventory_definition(i,'CI-NEW','Fictional topping','ingredient','g');
 perform public.pothead_preview_inventory_definition(i,'ci-new','Fictional topping','ingredient','g');
 perform public.pothead_preview_inventory_definition(p,'CI-BOX','Fictional box','packaging','each');
 begin perform public.pothead_preview_inventory_definition(gen_random_uuid(),'CI-NEW','Other','ingredient','g'); raise exception 'duplicate accepted'; exception when raise_exception then if sqlerrm<>'PH_DUPLICATE_SKU' then raise; end if; end;
 c:=jsonb_build_array(jsonb_build_object('inventory_id',i,'quantity',125.5),jsonb_build_object('inventory_id',p,'quantity',1));
 begin perform public.pothead_preview_save_recipe(gen_random_uuid(),'classic',1250,'','',jsonb_build_array(jsonb_build_object('inventory_id',p,'quantity',0.5))); raise exception 'fractional packaging accepted'; exception when raise_exception then if sqlerrm<>'PH_INVALID_RECIPE' then raise; end if; end;
 r:=public.pothead_preview_save_recipe(k,'classic',1250,'test','test only',c);
 if r->>'status'<>'draft' or r<>public.pothead_preview_save_recipe(k,'classic',1250,'test','test only',jsonb_build_array(c->1,c->0)) then raise exception 'recipe replay failed'; end if;
 perform public.pothead_preview_publish_recipe(k);
 begin perform public.pothead_preview_save_recipe(k,'classic',1300,'test','test only',c); raise exception 'published recipe overwritten'; exception when raise_exception then if sqlerrm<>'PH_IDEMPOTENCY_CONFLICT' then raise; end if; end;
 begin perform public.pothead_preview_refresh_draft_menu(src); raise exception 'published drop changed'; exception when raise_exception then if sqlerrm<>'PH_DRAFT_ONLY' then raise; end if; end;
 perform public.pothead_preview_create_drop(d,src,'Recipe test',25,20,5,a,b,s,e);
 perform public.pothead_preview_refresh_draft_menu(d);
 select value into q from jsonb_array_elements(public.pothead_preview_catalog()) where value->>'id'=d::text;
 if not exists(select 1 from jsonb_array_elements(q->'items') where value->>'id'='classic' and (value->>'price_cents')::int=1250) then raise exception 'new draft price not updated'; end if;
 select value into q from jsonb_array_elements(public.pothead_preview_catalog()) where value->>'id'=src::text;
 if not exists(select 1 from jsonb_array_elements(q->'items') where value->>'id'='classic' and (value->>'price_cents')::int=1000) then raise exception 'historical price changed'; end if;
 raise notice 'PH-020 PASS: owner-only inventory definitions, versioned recipe, price/quantity validation, retry, publishing and draft-only price refresh';
end $$;
reset role;
rollback;
