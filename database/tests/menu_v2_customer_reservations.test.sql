\set ON_ERROR_STOP on
begin;
\ir menu_v2_stock_fixture.sql
do $$
declare d uuid:='52000000-0000-4000-8000-000000000001';s uuid;a uuid:=gen_random_uuid();b uuid:=gen_random_uuid();h uuid:=gen_random_uuid();h2 uuid:=gen_random_uuid();req jsonb;q jsonb;k jsonb;dem jsonb;r jsonb;n bigint:=floor(extract(epoch from clock_timestamp()));role_name text;
begin
 foreach role_name in array array['anon','authenticated','service_role'] loop
  if has_table_privilege(role_name,'pothead_private.menu_v2_customer_reservations','SELECT,INSERT,UPDATE,DELETE') or has_function_privilege(role_name,'pothead_private.menu_v2_customer_reserve(uuid,text,uuid,uuid,integer,uuid,jsonb,jsonb,jsonb,jsonb)','EXECUTE') or has_function_privilege(role_name,'pothead_private.menu_v2_customer_reservation_status(uuid,text,uuid)','EXECUTE') then raise exception 'customer reservation grant leak';end if;
 end loop;
 update pothead_private.menu_v2_customer_control set enabled=true;
 update pothead_private.drops set sales_open_at=clock_timestamp()-interval '1 hour' where id=d;
 perform pothead_private.menu_v2_customer_publish(d,1);
 select id into strict s from pothead_private.pickup_slots where drop_id=d order by starts_at limit 1;
 perform pothead_private.menu_v2_customer_session_issue(a,repeat('a',64),n);
 perform pothead_private.menu_v2_customer_session_issue(b,repeat('b',64),n);
 req:=jsonb_build_object('dropId',d,'version',d::text||':1','potatoes','[{"recipeKey":"build_your_own","notes":"fixture"}]'::jsonb,'extras','{}'::jsonb);
 q:='{"jumboPotatoes":1,"subtotalCents":1348,"containers":1,"dessertServings":0,"lines":[{"recipeKey":"build_your_own"}],"demand":{"butter":8,"mac_and_cheese":88},"beverages":{"bottled_water":1},"sideServings":{"side_mac_and_cheese":1,"side_chips":1}}';
 k:=jsonb_build_object('version',d::text||':1','previewOnly',true,'jumboPotatoes',1,'subtotalCents',1348,'separateContainers',1,'tickets','[{"recipeKey":"build_your_own","notes":"fixture"}]'::jsonb);
 dem:='{"potato":1,"recipe:build_your_own":1,"ingredient:butter":16,"ingredient:mac_and_cheese":176,"container":1,"side:side_chips":1,"drink:bottled_water":1}'::jsonb||jsonb_build_object('slot:'||s::text,1);
 begin perform pothead_private.menu_v2_customer_reserve(a,repeat('b',64),h,d,1,s,req,q,k,dem);raise exception 'wrong proof accepted';exception when raise_exception then if sqlerrm<>'PH_CHECKOUT_SESSION_REQUIRED' then raise;end if;end;
 begin perform pothead_private.menu_v2_customer_reserve(a,repeat('a',64),h,d,2,s,req,q,k,dem);raise exception 'wrong revision accepted';exception when raise_exception then if sqlerrm<>'PH_MENU_V2_CONFLICT' then raise;end if;end;
 begin perform pothead_private.menu_v2_customer_reserve(a,repeat('a',64),h,d,1,s,req,q,k,dem-'ingredient:butter');raise exception 'wrong demand accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_CUSTOMER_RESERVATION' then raise;end if;end;
 begin perform pothead_private.menu_v2_customer_reserve(a,repeat('a',64),h,d,1,s,req,q,k||'{"subtotalCents":1}',dem);raise exception 'wrong subtotal accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_CUSTOMER_RESERVATION' then raise;end if;end;
 r:=pothead_private.menu_v2_customer_reserve(a,repeat('a',64),h,d,1,s,req,q,k,dem);
 if r->>'state'<>'held' or r->>'subtotalCents'<>'1348' or r is distinct from pothead_private.menu_v2_customer_reserve(a,repeat('a',64),h,d,1,s,req,q,k,dem) or r is distinct from pothead_private.menu_v2_customer_reservation_status(a,repeat('a',64),h) then raise exception 'reservation replay/status mismatch';end if;
 if pothead_private.menu_v2_customer_reservation_status(b,repeat('b',64),h) is not null then raise exception 'cross customer disclosure';end if;
 begin perform pothead_private.menu_v2_customer_reserve(b,repeat('b',64),h,d,1,s,req,q,k,dem);raise exception 'cross customer replay accepted';exception when raise_exception then if sqlerrm<>'PH_CHECKOUT_SESSION_REQUIRED' then raise;end if;end;
 begin perform pothead_private.menu_v2_customer_reserve(a,repeat('a',64),h,d,1,s,req||'{"changed":true}',q,k,dem);raise exception 'changed replay accepted';exception when raise_exception then if sqlerrm<>'PH_IDEMPOTENCY_CONFLICT' then raise;end if;end;
 begin perform pothead_private.menu_v2_customer_reserve(a,repeat('a',64),h2,d,1,s,req,q,k,dem);raise exception 'double hold accepted';exception when raise_exception then if sqlerrm<>'PH_CHECKOUT_ALREADY_HELD' then raise;end if;end;
 begin perform pothead_private.menu_v2_customer_reserve(b,repeat('b',64),h2,d,1,s,req,q,k,dem);raise exception 'oversell accepted';exception when raise_exception then if sqlerrm<>'PH_STOCK_SHORTAGE' then raise;end if;end;
 if exists(select 1 from pothead_private.menu_v2_customer_allocations where id=h2) or exists(select 1 from pothead_private.menu_v2_customer_reservations where id=h2) then raise exception 'partial reservation persisted';end if;
 begin update pothead_private.pickup_slots set capacity_potatoes=100 where id=s;raise exception 'published slot changed';exception when raise_exception then if sqlerrm<>'PH_V2_CUSTOMER_DROP' then raise;end if;end;
 update pothead_private.menu_v2_customer_control set enabled=false;
 if r is distinct from pothead_private.menu_v2_customer_reserve(a,repeat('a',64),h,d,1,s,req,q,k,dem) then raise exception 'disabled recovery failed';end if;
 begin perform pothead_private.menu_v2_customer_reserve(b,repeat('b',64),h2,d,1,s,req,q,k,dem);raise exception 'disabled new hold accepted';exception when raise_exception then if sqlerrm<>'PH_V2_CUSTOMER_DISABLED' then raise;end if;end;
 -- Fixture-only transition; no application release API exists yet.
 update pothead_private.menu_v2_customer_allocations set state='released' where id=h;
 update pothead_private.menu_v2_customer_control set enabled=true;
 if pothead_private.menu_v2_customer_reserve(a,repeat('a',64),h,d,1,s,req,q,k,dem)->>'state'<>'released' then raise exception 'released hold resurrected';end if;
 if pothead_private.menu_v2_customer_reserve(b,repeat('b',64),h2,d,1,s,req,q,k,dem)->>'state'<>'held' then raise exception 'released capacity not reusable';end if;
 perform pothead_private.menu_v2_customer_session_revoke(b,repeat('b',64));
 if pothead_private.menu_v2_customer_reservation_status(b,repeat('b',64),h2) is not null or not exists(select 1 from pothead_private.menu_v2_customer_allocations where id=h2 and state='held') then raise exception 'revocation incorrectly released stock or allowed read';end if;
end $$;
rollback;
