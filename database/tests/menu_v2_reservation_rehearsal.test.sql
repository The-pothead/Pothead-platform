\set ON_ERROR_STOP on
begin;
\i database/tests/menu_v2_stock_fixture.sql
do $$
declare d uuid:='52000000-0000-4000-8000-000000000001';s uuid;h uuid:=gen_random_uuid();h2 uuid:=gen_random_uuid();req jsonb;q jsonb;k jsonb;dem jsonb;r jsonb;
begin
 if has_function_privilege('anon','pothead_private.menu_v2_reserve_rehearsal(uuid,uuid,integer,uuid,jsonb,jsonb,jsonb,jsonb)','EXECUTE') or has_function_privilege('authenticated','pothead_private.menu_v2_reserve_rehearsal(uuid,uuid,integer,uuid,jsonb,jsonb,jsonb,jsonb)','EXECUTE') or has_function_privilege('service_role','pothead_private.menu_v2_reserve_rehearsal(uuid,uuid,integer,uuid,jsonb,jsonb,jsonb,jsonb)','EXECUTE') or has_table_privilege('authenticated','pothead_private.menu_v2_order_rehearsals','SELECT') then raise exception 'rehearsal grant leak';end if;
 select id into strict s from pothead_private.pickup_slots where drop_id=d order by starts_at limit 1;
 req:=jsonb_build_object('dropId',d,'version',d::text||':1','potatoes','[{"recipeKey":"build_your_own","notes":"fixture"}]'::jsonb,'extras','{}'::jsonb);
 -- Synthetic trusted adapter fixture; TypeScript separately tests real quote construction.
 q:='{"jumboPotatoes":1,"subtotalCents":1348,"containers":1,"dessertServings":0,"lines":[{"recipeKey":"build_your_own"}],"demand":{"butter":8,"mac_and_cheese":88},"beverages":{"bottled_water":1},"sideServings":{"side_mac_and_cheese":1,"side_chips":1}}';
 k:=jsonb_build_object('version',d::text||':1','previewOnly',true,'jumboPotatoes',1,'subtotalCents',1348,'separateContainers',1,'tickets','[{"recipeKey":"build_your_own","notes":"fixture"}]'::jsonb);
 dem:='{"potato":1,"recipe:build_your_own":1,"ingredient:butter":16,"ingredient:mac_and_cheese":176,"container":1,"side:side_chips":1,"drink:bottled_water":1}'::jsonb||jsonb_build_object('slot:'||s::text,1);
 begin perform pothead_private.menu_v2_reserve_rehearsal(h,d,1,s,req,q,k,dem-'ingredient:butter');raise exception 'wrong stock demand accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_V2_REHEARSAL' then raise;end if;end;
 begin perform pothead_private.menu_v2_reserve_rehearsal(h,d,1,s,req,q,k||'{"subtotalCents":1}',dem);raise exception 'mismatched subtotal accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_V2_REHEARSAL' then raise;end if;end;
 begin perform pothead_private.menu_v2_reserve_rehearsal(h,d,2,s,req,q,k,dem);raise exception 'stale version accepted';exception when raise_exception then if sqlerrm<>'PH_MENU_V2_CONFLICT' then raise;end if;end;
 r:=pothead_private.menu_v2_reserve_rehearsal(h,d,1,s,req,q,k,dem);
 if r->>'state'<>'held' or r->>'subtotalCents'<>'1348' or r is distinct from pothead_private.menu_v2_reserve_rehearsal(h,d,1,s,req,q,k,dem) then raise exception 'reservation replay failure';end if;
 if not exists(select 1 from pothead_private.menu_v2_order_rehearsals where id=h and request=req and quote=q and kitchen=k and subtotal_cents=1348) then raise exception 'immutable rehearsal missing';end if;
 begin perform pothead_private.menu_v2_reserve_rehearsal(h,d,1,s,jsonb_set(req,'{potatoes,0,notes}','"changed"'),q,k,dem);raise exception 'changed request replay accepted';exception when raise_exception then if sqlerrm<>'PH_IDEMPOTENCY_CONFLICT' then raise;end if;end;
 begin perform pothead_private.menu_v2_reserve_rehearsal(h2,d,1,s,req,q,k,dem);raise exception 'oversell accepted';exception when raise_exception then if sqlerrm<>'PH_STOCK_SHORTAGE' then raise;end if;end;
 if exists(select 1 from pothead_private.menu_v2_order_rehearsals where id=h2) or exists(select 1 from pothead_private.menu_v2_stock_holds where id=h2) then raise exception 'partial reservation persisted';end if;
 perform pothead_private.menu_v2_release_stock(h,d);
 if pothead_private.menu_v2_reserve_rehearsal(h,d,1,s,req,q,k,dem)->>'state'<>'released' then raise exception 'released reservation resurrected';end if;
 if pothead_private.menu_v2_reserve_rehearsal(h2,d,1,s,req,q,k,dem)->>'state'<>'held' then raise exception 'released capacity not available';end if;
end $$;
rollback;
