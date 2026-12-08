\set ON_ERROR_STOP on
begin;
\ir menu_v2_stock_fixture.sql
do $$
declare d uuid:='52000000-0000-4000-8000-000000000001';s uuid;a uuid:=gen_random_uuid();b uuid:=gen_random_uuid();h uuid:=gen_random_uuid();req jsonb;q jsonb;k jsonb;dem jsonb;r jsonb;env jsonb;n bigint:=floor(extract(epoch from clock_timestamp()));role_name text;
begin
 foreach role_name in array array['anon','authenticated'] loop
  if has_function_privilege(role_name,'public.pothead_menu_v2_customer_checkout_worker(text,uuid,text,jsonb)','EXECUTE') or has_function_privilege(role_name,'pothead_private.menu_v2_customer_checkout_worker(text,uuid,text,jsonb)','EXECUTE') then raise exception 'customer checkout grant leak';end if;
 end loop;
 if not has_function_privilege('service_role','public.pothead_menu_v2_customer_checkout_worker(text,uuid,text,jsonb)','EXECUTE') then raise exception 'missing service worker grant';end if;
 begin perform public.pothead_menu_v2_customer_checkout_worker('issue',a,repeat('a',64),jsonb_build_object('issuedAt',n));raise exception 'disabled issuance accepted';exception when raise_exception then if sqlerrm<>'PH_V2_CUSTOMER_DISABLED' then raise;end if;end;
 update pothead_private.menu_v2_customer_control set enabled=true;
 update pothead_private.drops set sales_open_at=clock_timestamp()-interval '1 hour' where id=d;
 perform pothead_private.menu_v2_customer_publish(d,1);
 select id into strict s from pothead_private.pickup_slots where drop_id=d order by starts_at limit 1;
 set local role service_role;
 r:=public.pothead_menu_v2_customer_checkout_worker('issue',a,repeat('a',64),jsonb_build_object('issuedAt',n));
 if r->>'id'<>a::text or r is distinct from public.pothead_menu_v2_customer_checkout_worker('session',a,repeat('a',64),'{}') then raise exception 'issue/session mismatch';end if;
 perform public.pothead_menu_v2_customer_checkout_worker('issue',b,repeat('b',64),jsonb_build_object('issuedAt',n));
 if public.pothead_menu_v2_customer_checkout_worker('current',a,repeat('a',64),'{}') is not null then raise exception 'empty session returned reservation';end if;
 r:=public.pothead_menu_v2_customer_checkout_worker('menu',null,null,jsonb_build_object('dropId',d));
 if r->'drop'->>'id'<>d::text or r->'saved'->>'revision'<>'1' then raise exception 'published menu mismatch';end if;
 req:=jsonb_build_object('dropId',d,'version',d::text||':1','potatoes','[{"recipeKey":"build_your_own","notes":"fixture"}]'::jsonb,'extras','{}'::jsonb);
 q:='{"jumboPotatoes":1,"subtotalCents":1348,"containers":1,"dessertServings":0,"lines":[{"recipeKey":"build_your_own"}],"demand":{"butter":8,"mac_and_cheese":88},"beverages":{"bottled_water":1},"sideServings":{"side_mac_and_cheese":1,"side_chips":1}}';
 k:=jsonb_build_object('version',d::text||':1','previewOnly',true,'jumboPotatoes',1,'subtotalCents',1348,'separateContainers',1,'tickets','[{"recipeKey":"build_your_own","notes":"fixture"}]'::jsonb);
 dem:='{"potato":1,"recipe:build_your_own":1,"ingredient:butter":16,"ingredient:mac_and_cheese":176,"container":1,"side:side_chips":1,"drink:bottled_water":1}'::jsonb||jsonb_build_object('slot:'||s::text,1);
 env:=jsonb_build_object('p_id',h,'p_drop',d,'p_revision',1,'p_slot',s,'p_request',req,'p_quote',q,'p_kitchen',k,'p_demand',dem);
 r:=public.pothead_menu_v2_customer_checkout_worker('reserve',a,repeat('a',64),env);
 if r->>'state'<>'held' or r->>'subtotalCents'<>'1348' then raise exception 'reserve mismatch';end if;
 if public.pothead_menu_v2_customer_checkout_worker('status',b,repeat('b',64),jsonb_build_object('id',h)) is not null then raise exception 'cross-session reservation leak';end if;
 if public.pothead_menu_v2_customer_checkout_worker('current',a,repeat('a',64),'{}') is distinct from r||jsonb_build_object('dropId',d) then raise exception 'current reservation mismatch';end if;
 if public.pothead_menu_v2_customer_checkout_worker('recover',a,repeat('a',64),jsonb_build_object('id',h,'slotId',s,'quote',req)) is distinct from r then raise exception 'same-request recovery mismatch';end if;
 begin perform public.pothead_menu_v2_customer_checkout_worker('recover',a,repeat('a',64),jsonb_build_object('id',h,'slotId',s,'quote',req||'{"changed":true}'));raise exception 'changed request recovered';exception when raise_exception then if sqlerrm<>'PH_IDEMPOTENCY_CONFLICT' then raise;end if;end;
 reset role;
 update pothead_private.menu_v2_customer_control set enabled=false;
 set local role service_role;
 if public.pothead_menu_v2_customer_checkout_worker('recover',a,repeat('a',64),jsonb_build_object('id',h,'slotId',s,'quote',req)) is distinct from r then raise exception 'disabled recovery mismatch';end if;
 if public.pothead_menu_v2_customer_checkout_worker('menu',null,null,jsonb_build_object('dropId',d)) is not null then raise exception 'disabled menu leak';end if;
 reset role;
end $$;
rollback;
