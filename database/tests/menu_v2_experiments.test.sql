\set ON_ERROR_STOP on
begin;
update pothead_private.preview_gate set enabled=true;
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $$ declare p jsonb:='{"label":"Fictional test experiment","priceCents":1399,"enabled":false,"allergens":"","description":"Fixture only","slots":{"butter":8},"experimentNumber":1}'; req uuid:=gen_random_uuid(); s jsonb;begin
 s:=public.pothead_preview_save_menu_v2(req,'recipe','lab_fixture',0,p);
 if s->>'revision'<>'1' or s->'payload'->>'experimentNumber'<>'1' or s<>public.pothead_preview_save_menu_v2(req,'recipe','lab_fixture',0,p) then raise exception 'experiment revision mismatch';end if;
 begin perform public.pothead_preview_save_menu_v2(gen_random_uuid(),'recipe','lab_duplicate',0,p);raise exception 'duplicate number accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_MENU_V2' then raise;end if;end;
 begin perform public.pothead_preview_save_menu_v2(gen_random_uuid(),'recipe','lab_fixture',1,p-'experimentNumber');raise exception 'experiment number removed';exception when raise_exception then if sqlerrm<>'PH_INVALID_MENU_V2' then raise;end if;end;
 begin perform public.pothead_preview_save_menu_v2(gen_random_uuid(),'recipe','lab_fixture',1,jsonb_set(p,'{experimentNumber}','2'));raise exception 'experiment number changed';exception when raise_exception then if sqlerrm<>'PH_INVALID_MENU_V2' then raise;end if;end;
 begin perform public.pothead_preview_save_menu_v2(gen_random_uuid(),'recipe','classic',1,p);raise exception 'signature converted';exception when raise_exception then if sqlerrm<>'PH_INVALID_MENU_V2' then raise;end if;end;
 begin perform public.pothead_preview_save_menu_v2(gen_random_uuid(),'recipe','lab_bad',0,jsonb_set(p,'{experimentNumber}','0'));raise exception 'bad experiment number accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_MENU_V2' then raise;end if;end;
 s:=public.pothead_preview_save_menu_v2(gen_random_uuid(),'recipe','lab_fixture',1,jsonb_set(p,'{enabled}','true'));
 if s->'payload'->>'enabled'<>'true' then raise exception 'rerelease failed';end if;
 s:=public.pothead_preview_save_menu_v2(gen_random_uuid(),'recipe','lab_fixture',2,p);
 if s->'payload'->>'enabled'<>'false' then raise exception 'retirement failed';end if;
end $$;
reset role;
do $$ begin
 if (select count(*) from pothead_private.menu_v2_revisions where kind='recipe' and key='lab_fixture')<>3 or (select payload->>'priceCents' from pothead_private.menu_v2_revisions where kind='recipe' and key='classic' and revision=1)<>'999' then raise exception 'recipe history mismatch';end if;
 if exists(select 1 from pothead_private.menu_v2_customer_control where enabled or payment_enabled or recovery_enabled or refund_enabled) then raise exception 'commerce gates changed';end if;
end $$;
rollback;
