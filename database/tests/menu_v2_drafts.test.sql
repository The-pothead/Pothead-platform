\set ON_ERROR_STOP on
begin;
insert into pothead_private.preview_gate(enabled) values(true);
do $$ begin
 if has_function_privilege('anon','public.pothead_preview_menu_v2()','EXECUTE') or has_function_privilege('anon','public.pothead_preview_save_menu_v2(uuid,text,text,integer,jsonb)','EXECUTE') or has_table_privilege('authenticated','pothead_private.menu_v2_revisions','UPDATE') or has_table_privilege('authenticated','pothead_private.menu_v2_revisions','SELECT') then raise exception 'V2 grant leak';end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000002","session_id":"00000000-0000-4000-8000-000000000012"}',true);
do $$ begin
 begin perform public.pothead_preview_menu_v2();raise exception 'nonowner read';exception when raise_exception then if sqlerrm<>'PH_OWNER_REQUIRED' then raise;end if;end;
 begin perform public.pothead_preview_save_menu_v2(gen_random_uuid(),'recipe','classic',1,'{}');raise exception 'nonowner write';exception when raise_exception then if sqlerrm<>'PH_OWNER_REQUIRED' then raise;end if;end;
end $$;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $$ declare data jsonb; original jsonb; changed jsonb; saved jsonb; k uuid:=gen_random_uuid();p jsonb;begin
 data:=public.pothead_preview_menu_v2();
 if (select count(*) from jsonb_array_elements(data->'records') e where e->>'kind'='recipe')<>7 or (select count(*) from jsonb_array_elements(data->'records') e where e->>'kind'='topping')<>27 or (select count(*) from jsonb_array_elements(data->'records') e where e->>'kind'='side')<>3 or (select count(*) from jsonb_array_elements(data->'records') e where e->>'kind'='drink')<>7 then raise exception 'incorrect V2 baseline';end if;
 select e->'payload' into original from jsonb_array_elements(data->'records') e where e->>'kind'='recipe' and e->>'key'='classic';
 if original->>'priceCents'<>'999' or original->'slots'->>'bacon'<>'16' then raise exception 'baseline mismatch';end if;
 changed:=jsonb_set(original,'{priceCents}','1099');
 saved:=public.pothead_preview_save_menu_v2(k,'recipe','classic',1,changed);
 if saved->>'revision'<>'2' or saved<>public.pothead_preview_save_menu_v2(k,'recipe','classic',1,changed) then raise exception 'save replay failed';end if;
 begin perform public.pothead_preview_save_menu_v2(k,'recipe','classic',1,original);raise exception 'changed replay accepted';exception when raise_exception then if sqlerrm<>'PH_IDEMPOTENCY_CONFLICT' then raise;end if;end;
 begin perform public.pothead_preview_save_menu_v2(gen_random_uuid(),'recipe','classic',1,original);raise exception 'stale update accepted';exception when raise_exception then if sqlerrm<>'PH_MENU_V2_CONFLICT' then raise;end if;end;
 begin perform public.pothead_preview_save_menu_v2(gen_random_uuid(),'recipe','classic',2,jsonb_set(original,'{priceCents}','-1'));raise exception 'negative price accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_MENU_V2' then raise;end if;end;
 begin perform public.pothead_preview_save_menu_v2(gen_random_uuid(),'recipe','classic',2,jsonb_set(original,'{slots,unknown}','8'));raise exception 'unknown topping accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_MENU_V2' then raise;end if;end;
 perform public.pothead_preview_save_menu_v2(gen_random_uuid(),'recipe','seasonal_ci',0,jsonb_set(original,'{enabled}','false'));
 select e->'payload' into p from jsonb_array_elements(data->'records') e where e->>'kind'='drink' and e->>'key'='bottled_water';
 begin perform public.pothead_preview_save_menu_v2(gen_random_uuid(),'drink','bottled_water',1,jsonb_set(p,'{priceCents}','100'));raise exception 'water charge accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_MENU_V2' then raise;end if;end;
 begin perform public.pothead_preview_save_menu_v2(gen_random_uuid(),'drop','40000000-0000-4000-8000-000000000004',0,'{"label":"CI","dessertName":"Fictional","description":"","servingSize":"1 slice","allergens":"","allergensVerified":false,"servings":4,"photoUrl":""}');raise exception 'active drop changed';exception when raise_exception then if sqlerrm<>'PH_DRAFT_ONLY' then raise;end if;end;
end $$;
reset role;
do $$ begin
 if (select payload->>'priceCents' from pothead_private.menu_v2_revisions where kind='recipe' and key='classic' and revision=1)<>'999' then raise exception 'old revision mutated';end if;
 if (select count(*) from pothead_private.menu_v2_revisions where kind='recipe' and key='classic')<>2 then raise exception 'duplicate revision';end if;
end $$;
rollback;
