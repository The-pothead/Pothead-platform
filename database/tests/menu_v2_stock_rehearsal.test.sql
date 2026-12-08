\set ON_ERROR_STOP on
begin;
\i database/tests/menu_v2_stock_fixture.sql
do $$
declare d uuid:='52000000-0000-4000-8000-000000000001';s uuid;h uuid:=gen_random_uuid();h2 uuid:=gen_random_uuid();dem jsonb;first_hold jsonb;released jsonb;rev jsonb;
begin
 if has_function_privilege('anon','pothead_private.menu_v2_hold_stock(uuid,uuid,integer,uuid,jsonb)','EXECUTE') or has_function_privilege('authenticated','pothead_private.menu_v2_stage_stock(uuid,integer,jsonb)','EXECUTE') or has_function_privilege('service_role','pothead_private.menu_v2_release_stock(uuid,uuid)','EXECUTE') or has_table_privilege('authenticated','pothead_private.menu_v2_stock_holds','SELECT') then raise exception 'reservation grant leak';end if;
 select id into strict s from pothead_private.pickup_slots where drop_id=d order by starts_at limit 1;
 dem:='{"potato":1,"recipe:build_your_own":1,"ingredient:butter":16,"ingredient:mac_and_cheese":176,"container":1,"side:side_chips":1,"drink:bottled_water":1}'::jsonb||jsonb_build_object('slot:'||s::text,1);
 begin perform pothead_private.menu_v2_hold_stock(h,d,1,s,dem||'{"ingredient:bacon":1}');raise exception 'unknown stock accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_STOCK_DEMAND' then raise;end if;end;
 begin perform pothead_private.menu_v2_hold_stock(h,d,1,s,dem||'{"recipe:build_your_own":2}');raise exception 'recipe count mismatch accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_STOCK_DEMAND' then raise;end if;end;
 begin perform pothead_private.menu_v2_hold_stock(h,d,1,s,dem||'{"ingredient:mac_and_cheese":177}');raise exception 'short stock accepted';exception when raise_exception then if sqlerrm<>'PH_STOCK_SHORTAGE' then raise;end if;end;
 begin perform pothead_private.menu_v2_stage_stock(d,1,'{"potato":4,"container":4,"ingredient:butter":64,"ingredient:mac_and_cheese":176,"side:side_chips":4}');raise exception 'missing stock budget accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_STOCK_PLAN' then raise;end if;end;
 begin perform pothead_private.menu_v2_stage_stock(d,1,'{"potato":4,"container":4,"ingredient:butter":64,"ingredient:mac_and_cheese":177,"side:side_chips":4,"drink:bottled_water":4}');raise exception 'stock budget overwritten';exception when raise_exception then if sqlerrm<>'PH_STOCK_PLAN_IMMUTABLE' then raise;end if;end;
 begin perform pothead_private.menu_v2_hold_stock(h,d,1,s,dem||jsonb_build_object('slot:'||s::text,2));raise exception 'slot quantity mismatch accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_STOCK_DEMAND' then raise;end if;end;
 first_hold:=pothead_private.menu_v2_hold_stock(h,d,1,s,dem);
 if first_hold->>'state'<>'held' or first_hold<>pothead_private.menu_v2_hold_stock(h,d,1,s,dem) then raise exception 'hold replay failure';end if;
 begin perform pothead_private.menu_v2_hold_stock(h,d,1,s,dem||'{"container":2}');raise exception 'changed replay accepted';exception when raise_exception then if sqlerrm<>'PH_IDEMPOTENCY_CONFLICT' then raise;end if;end;
 begin perform pothead_private.menu_v2_hold_stock(h2,d,1,s,dem);raise exception 'oversell accepted';exception when raise_exception then if sqlerrm<>'PH_STOCK_SHORTAGE' then raise;end if;end;
 if (select count(*) from pothead_private.menu_v2_stock_holds where drop_id=d)<>1 then raise exception 'partial hold persisted';end if;
 released:=pothead_private.menu_v2_release_stock(h,d);
 if released->>'state'<>'released' or released<>pothead_private.menu_v2_release_stock(h,d) then raise exception 'release replay failure';end if;
 if pothead_private.menu_v2_hold_stock(h,d,1,s,dem)->>'state'<>'released' then raise exception 'released hold resurrected';end if;
 if pothead_private.menu_v2_hold_stock(h2,d,1,s,dem)->>'state'<>'held' then raise exception 'released stock not available';end if;
 -- A new menu revision must not permit the same budget to be reserved twice.
 insert into pothead_private.menu_v2_drop_snapshots(drop_id,revision,request_id,selection,catalog,dessert,saved_by)
 select drop_id,2,gen_random_uuid(),selection,catalog,dessert,saved_by from pothead_private.menu_v2_drop_snapshots where drop_id=d and revision=1;
 begin perform pothead_private.menu_v2_hold_stock(gen_random_uuid(),d,1,s,dem);raise exception 'stale snapshot accepted';exception when raise_exception then if sqlerrm<>'PH_MENU_V2_CONFLICT' then raise;end if;end;
 begin perform pothead_private.menu_v2_stage_stock(d,2,'{"potato":4,"container":4,"ingredient:butter":64,"ingredient:mac_and_cheese":176,"side:side_chips":4,"drink:bottled_water":4}');raise exception 'new plan accepted with active hold';exception when raise_exception then if sqlerrm<>'PH_STOCK_HOLDS_ACTIVE' then raise;end if;end;
 perform pothead_private.menu_v2_release_stock(h2,d);
 rev:=pothead_private.menu_v2_stage_stock(d,2,'{"potato":4,"container":4,"ingredient:butter":64,"ingredient:mac_and_cheese":176,"side:side_chips":4,"drink:bottled_water":4}');
 if rev->>'ingredient:mac_and_cheese'<>'176' then raise exception 'new plan not staged';end if;
end $$;
rollback;
