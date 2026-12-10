\set ON_ERROR_STOP on
begin;
\i database/tests/menu_v2_stock_fixture.sql
do $$ begin
 if has_function_privilege('anon','public.pothead_menu_v2_rehearsal_worker(text,uuid,uuid,jsonb)','EXECUTE') or has_function_privilege('authenticated','public.pothead_menu_v2_rehearsal_worker(text,uuid,uuid,jsonb)','EXECUTE') or has_function_privilege('service_role','pothead_private.menu_v2_reserve_rehearsal(uuid,uuid,integer,uuid,jsonb,jsonb,jsonb,jsonb)','EXECUTE') then raise exception 'rehearsal transport grant leak';end if;
end $$;
set local role service_role;
do $$ begin
 begin perform public.pothead_menu_v2_rehearsal_worker('slots','52000000-0000-4000-8000-000000000001',null,null);raise exception 'default gate open';exception when raise_exception then if sqlerrm<>'PH_V2_REHEARSAL_DISABLED' then raise;end if;end;
end $$;
reset role;
update pothead_private.menu_v2_rehearsal_control set enabled=true;
set local role service_role;
do $$
declare d uuid:='52000000-0000-4000-8000-000000000001';s uuid;h uuid:='55000000-0000-4000-8000-000000000001';cancelled uuid:='55000000-0000-4000-8000-000000000002';req jsonb;q jsonb;k jsonb;dem jsonb;e jsonb;r jsonb;
begin
 r:=public.pothead_menu_v2_rehearsal_worker('slots',d,null,null);
 if r->>'revision'<>'1' or jsonb_array_length(r->'slots')<1 then raise exception 'slot list unavailable';end if;
 s:=(r->'slots'->0->>'id')::uuid;
 req:=jsonb_build_object('dropId',d,'version',d::text||':1','potatoes','[{"recipeKey":"build_your_own","notes":"fixture"}]'::jsonb,'extras','{}'::jsonb);
 q:='{"jumboPotatoes":1,"subtotalCents":1348,"containers":1,"dessertServings":0,"lines":[{"recipeKey":"build_your_own"}],"demand":{"butter":8,"mac_and_cheese":88},"beverages":{"bottled_water":1},"sideServings":{"side_mac_and_cheese":1,"side_chips":1}}';
 k:=jsonb_build_object('version',d::text||':1','previewOnly',true,'jumboPotatoes',1,'subtotalCents',1348,'separateContainers',1,'tickets','[{"recipeKey":"build_your_own","notes":"fixture"}]'::jsonb);
 dem:='{"potato":1,"recipe:build_your_own":1,"ingredient:butter":16,"ingredient:mac_and_cheese":176,"container":1,"side:side_chips":1,"drink:bottled_water":1}'::jsonb||jsonb_build_object('slot:'||s::text,1);
 e:=jsonb_build_object('p_id',h,'p_drop',d,'p_revision',1,'p_slot',s,'p_request',req,'p_quote',q,'p_kitchen',k,'p_demand',dem);
 if jsonb_array_length(public.pothead_menu_v2_rehearsal_worker('list',d,null,null)->'active')<>0 then raise exception 'unexpected active rehearsal';end if;
 if public.pothead_menu_v2_rehearsal_worker('release',d,cancelled,null)->>'state'<>'cancelled' then raise exception 'cancellation fence missing';end if;
 if public.pothead_menu_v2_rehearsal_worker('status',d,cancelled,null)->>'state'<>'cancelled' then raise exception 'cancelled status missing';end if;
 if public.pothead_menu_v2_rehearsal_worker('reserve',d,cancelled,jsonb_set(e,'{p_id}',to_jsonb(cancelled)))->>'state'<>'cancelled' then raise exception 'late reserve bypassed cancellation';end if;
 if public.pothead_menu_v2_rehearsal_worker('status',d,h,null)->>'state'<>'not_found' then raise exception 'unknown reservation status';end if;
 begin perform public.pothead_menu_v2_rehearsal_worker('reserve',d,h,e||'{"unexpected":true}');raise exception 'unknown envelope field accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_V2_REHEARSAL' then raise;end if;end;
 r:=public.pothead_menu_v2_rehearsal_worker('reserve',d,h,e);
 if r->>'state'<>'held' or r is distinct from public.pothead_menu_v2_rehearsal_worker('status',d,h,null) then raise exception 'rehearsal status mismatch';end if;
 if r is distinct from public.pothead_menu_v2_rehearsal_worker('reserve',d,h,e) then raise exception 'rehearsal retry mismatch';end if;
 if jsonb_array_length(public.pothead_menu_v2_rehearsal_worker('list',d,null,null)->'active')<>1 or public.pothead_menu_v2_rehearsal_worker('list',d,null,null)->'active'->0->>'id'<>h::text then raise exception 'active recovery list missing hold';end if;
 if (public.pothead_menu_v2_rehearsal_worker('slots',d,null,null)->'slots'->0->>'remaining')::integer<>4 then raise exception 'slot remaining not adjusted';end if;
end $$;
reset role;
update pothead_private.menu_v2_rehearsal_control set enabled=false;
set local role service_role;
do $$
declare d uuid:='52000000-0000-4000-8000-000000000001';h uuid:='55000000-0000-4000-8000-000000000001';r jsonb;
begin
 if public.pothead_menu_v2_rehearsal_worker('status',d,h,null)->>'state'<>'held' then raise exception 'disabled gate prevented recovery';end if;
 r:=public.pothead_menu_v2_rehearsal_worker('release',d,h,null);
 if r->>'state'<>'released' or r is distinct from public.pothead_menu_v2_rehearsal_worker('release',d,h,null) then raise exception 'release retry failed';end if;
 if jsonb_array_length(public.pothead_menu_v2_rehearsal_worker('list',d,null,null)->'active')<>0 then raise exception 'released rehearsal still active';end if;
end $$;
reset role;
rollback;
