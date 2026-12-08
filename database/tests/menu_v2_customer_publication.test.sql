\set ON_ERROR_STOP on
begin;
\ir menu_v2_stock_fixture.sql
do $$
declare d uuid:='52000000-0000-4000-8000-000000000001'; sid uuid:='65000000-0000-4000-8000-000000000001'; aid uuid:='65000000-0000-4000-8000-000000000002'; aid2 uuid:='65000000-0000-4000-8000-000000000003'; slot uuid; a jsonb; n bigint:=floor(extract(epoch from clock_timestamp())); role_name text; t timestamptz;
begin
 foreach role_name in array array['anon','authenticated','service_role'] loop
  if has_table_privilege(role_name,'pothead_private.menu_v2_customer_publications','SELECT,INSERT,UPDATE,DELETE') or has_table_privilege(role_name,'pothead_private.menu_v2_customer_allocations','SELECT,INSERT,UPDATE,DELETE') or has_table_privilege(role_name,'pothead_private.menu_v2_customer_control','SELECT,INSERT,UPDATE,DELETE') or has_function_privilege(role_name,'pothead_private.menu_v2_customer_publish(uuid,integer)','EXECUTE') or has_function_privilege(role_name,'pothead_private.menu_v2_customer_availability(uuid)','EXECUTE') or has_function_privilege(role_name,'pothead_private.menu_v2_customer_close(uuid)','EXECUTE') then raise exception 'publication privilege leak: %',role_name;end if;
 end loop;
 if pothead_private.menu_v2_customer_availability(d) is not null then raise exception 'disabled availability';end if;
 begin perform pothead_private.menu_v2_customer_publish(d,1);raise exception 'disabled publish';exception when raise_exception then if sqlerrm<>'PH_V2_CUSTOMER_DISABLED' then raise;end if;end;
 update pothead_private.menu_v2_customer_control set enabled=true;
 if pothead_private.menu_v2_customer_availability(d) is not null then raise exception 'draft visible';end if;
 begin perform pothead_private.menu_v2_customer_publish(d,2);raise exception 'stale publication';exception when raise_exception then if sqlerrm<>'PH_MENU_V2_CONFLICT' then raise;end if;end;
 -- Reject a previously used drop, even if its rehearsal hold was released.
 select id into slot from pothead_private.pickup_slots where drop_id=d order by starts_at limit 1;
 begin
  insert into pothead_private.menu_v2_stock_holds(id,drop_id,revision,slot_id,demand,state,released_at) values(aid,d,1,slot,'{}','released',clock_timestamp());
  perform pothead_private.menu_v2_customer_publish(d,1);
  raise exception 'used rehearsal published';
 exception when raise_exception then if sqlerrm<>'PH_V2_DROP_ALREADY_USED' then raise;end if;end;
 -- Open sales before publication; other schedule values remain unchanged.
 update pothead_private.drops set sales_open_at=clock_timestamp()-interval '1 hour' where id=d;
 a:=pothead_private.menu_v2_customer_publish(d,1);
 if a is distinct from pothead_private.menu_v2_customer_publish(d,1) then raise exception 'publication replay mismatch';end if;
 a:=pothead_private.menu_v2_customer_availability(d);
 if a is null or (a->'remaining'->>'potato')::int<>4 or (a->'slots'->0->>'remaining')::int<>4 or a->'saved'->>'revision'<>'1' then raise exception 'bad initial capacity';end if;
 perform pothead_private.menu_v2_customer_session_issue(sid,repeat('a',64),n);
 insert into pothead_private.menu_v2_customer_allocations(id,session_id,drop_id,revision,slot_id,demand,state) values
 (aid,sid,d,1,slot,jsonb_build_object('potato',1,'slot:'||slot::text,1,'ingredient:butter',16),'held'),
 (aid2,sid,d,1,slot,jsonb_build_object('potato',2,'slot:'||slot::text,2,'ingredient:butter',32),'consumed');
 a:=pothead_private.menu_v2_customer_availability(d);
 if (a->'remaining'->>'potato')::int<>1 or (a->'remaining'->>'ingredient:butter')::int<>16 or (a->'slots'->0->>'remaining')::int<>1 then raise exception 'held/consumed capacity mismatch';end if;
 update pothead_private.menu_v2_customer_allocations set state='released' where id=aid;
 a:=pothead_private.menu_v2_customer_availability(d);
 if (a->'remaining'->>'potato')::int<>2 or (a->'remaining'->>'ingredient:butter')::int<>32 then raise exception 'released allocation not restored';end if;
 begin insert into pothead_private.menu_v2_stock_holds(id,drop_id,revision,slot_id,demand) values(aid,d,1,slot,'{}');raise exception 'mixed rehearsal allocation accepted';exception when raise_exception then if sqlerrm<>'PH_V2_CUSTOMER_DROP' then raise;end if;end;
 begin update pothead_private.drops set status='published' where id=d;raise exception 'legacy publication accepted';exception when raise_exception then if sqlerrm<>'PH_V2_CUSTOMER_DROP' then raise;end if;end;
 begin update pothead_private.drops set sales_close_at=sales_close_at+interval '1 hour' where id=d;raise exception 'published schedule changed';exception when raise_exception then if sqlerrm<>'PH_V2_CUSTOMER_DROP' then raise;end if;end;
 update pothead_private.menu_v2_customer_control set enabled=false;
 if pothead_private.menu_v2_customer_availability(d) is not null then raise exception 'disabled customer projection';end if;
 if not pothead_private.menu_v2_customer_close(d) then raise exception 'close failed';end if;
 select closed_at into t from pothead_private.menu_v2_customer_publications where drop_id=d;
 if not pothead_private.menu_v2_customer_close(d) or t is distinct from (select closed_at from pothead_private.menu_v2_customer_publications where drop_id=d) then raise exception 'close replay mismatch';end if;
 update pothead_private.menu_v2_customer_control set enabled=true;
 if pothead_private.menu_v2_customer_availability(d) is not null then raise exception 'closed publication visible';end if;
 begin perform pothead_private.menu_v2_customer_publish(d,1);raise exception 'closed publication reopened';exception when raise_exception then if sqlerrm<>'PH_MENU_V2_CONFLICT' then raise;end if;end;
end $$;
rollback;
