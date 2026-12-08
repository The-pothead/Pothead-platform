\set ON_ERROR_STOP on
begin;
do $$
declare
  loc uuid; d1 uuid; d2 uuid; s1 uuid; s2 uuid; rec uuid; other_rec uuid; ing uuid; pkg uuid; oid uuid;
  u uuid := gen_random_uuid(); role_name text; row_count integer; idem uuid := gen_random_uuid();
begin
  if (select count(*) from pothead_private.menu_items) <> 6 or (select array_agg(id order by sort_order) from pothead_private.menu_items) <> array['po-taco','classic','pot-of-gold','pothead','hangover','hotbox'] then raise exception 'seed mismatch'; end if;
  if exists(select 1 from pothead_private.menu_items where active) or exists(select 1 from pothead_private.recipe_versions) or exists(select 1 from pothead_private.orders) then raise exception 'unsafe initial seed'; end if;
  raise notice 'PASS: exact six inactive signatures, no invented prices, recipes or orders';
  select count(*) into row_count from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='pothead_private' and c.relkind='r' and c.relrowsecurity;
  if row_count <> 11 then raise exception 'RLS not enabled on all 11 tables'; end if;
  foreach role_name in array array['anon','authenticated','service_role'] loop
    if has_schema_privilege(role_name,'pothead_private','USAGE') or exists(select 1 from pg_tables t where t.schemaname='pothead_private' and (has_table_privilege(role_name,format('%I.%I',t.schemaname,t.tablename),'SELECT') or has_table_privilege(role_name,format('%I.%I',t.schemaname,t.tablename),'INSERT') or has_table_privilege(role_name,format('%I.%I',t.schemaname,t.tablename),'UPDATE') or has_table_privilege(role_name,format('%I.%I',t.schemaname,t.tablename),'DELETE'))) then raise exception 'unexpected grant: %',role_name; end if;
  end loop;
  raise notice 'PASS: RLS and deny-by-default privileges for all three API roles';

  insert into auth.users(id) values(u);
  insert into pothead_private.owner_account(user_id) values(u);
  begin insert into pothead_private.owner_account(singleton,user_id) values(false,u); raise exception 'invalid second owner accepted'; exception when check_violation or unique_violation then null; end;
  begin insert into pothead_private.owner_account(user_id) values(gen_random_uuid()); raise exception 'duplicate owner accepted'; exception when unique_violation or foreign_key_violation then null; end;
  raise notice 'PASS: singleton owner account and user foreign key';

  insert into pothead_private.inventory_items(sku,name,kind,base_unit) values('TEST-ING','Fictional ingredient','ingredient','g') returning id into ing;
  insert into pothead_private.inventory_items(sku,name,kind,base_unit) values('TEST-PKG','Fictional container','packaging','each') returning id into pkg;
  insert into pothead_private.recipe_versions(menu_item_id,version,status,price_cents) values('classic',1,'published',1000) returning id into rec;
  insert into pothead_private.recipe_versions(menu_item_id,version,price_cents) values('hotbox',1,null) returning id into other_rec;
  insert into pothead_private.recipe_components values(rec,ing,150),(rec,pkg,1);
  begin insert into pothead_private.recipe_components values(other_rec,ing,-1); raise exception 'negative recipe quantity accepted'; exception when check_violation then null; end;
  begin insert into pothead_private.recipe_components values(other_rec,ing,'NaN'); raise exception 'NaN recipe quantity accepted'; exception when check_violation then null; end;
  begin insert into pothead_private.recipe_versions(menu_item_id,version,status) values('classic',2,'published'); raise exception 'missing published price accepted'; exception when check_violation then null; end;
  raise notice 'PASS: recipe and packaging relationships and valid quantity/price constraints';

  insert into pothead_private.locations(name) values('Fictional test location') returning id into loc;
  insert into pothead_private.drops(location_id,label,capacity_potatoes,sales_open_at,sales_close_at,pickup_start_at,pickup_end_at)
  values(loc,'Pilot fixture',25,'2026-01-01 00:00Z','2026-01-02 00:00Z','2026-01-02 01:00Z','2026-01-02 02:00Z') returning id into d1;
  insert into pothead_private.drops(location_id,label,capacity_potatoes,sales_open_at,sales_close_at,pickup_start_at,pickup_end_at)
  values(loc,'Regular fixture',40,'2026-01-01 00:00Z','2026-01-02 00:00Z','2026-01-02 01:00Z','2026-01-02 02:00Z') returning id into d2;
  if (select pickup_interval_minutes from pothead_private.drops where id=d1) <> 20 then raise exception 'interval mismatch'; end if;
  begin update pothead_private.drops set capacity_potatoes=0 where id=d1; raise exception 'zero capacity accepted'; exception when check_violation then null; end;
  begin update pothead_private.drops set sales_close_at=sales_open_at where id=d1; raise exception 'invalid sales window accepted'; exception when check_violation then null; end;
  insert into pothead_private.pickup_slots(drop_id,starts_at,ends_at,capacity_potatoes) values(d1,'2026-01-02 01:00Z','2026-01-02 01:20Z',8) returning id into s1;
  insert into pothead_private.pickup_slots(drop_id,starts_at,ends_at,capacity_potatoes) values(d2,'2026-01-02 01:00Z','2026-01-02 01:20Z',8) returning id into s2;
  insert into pothead_private.drop_items values(d1,'classic',rec,1000,25),(d2,'classic',rec,1000,40);
  begin insert into pothead_private.drop_items values(d1,'hotbox',rec,1000,10); raise exception 'cross-menu recipe accepted'; exception when foreign_key_violation then null; end;
  raise notice 'PASS: drop windows, positive capacity, 20-minute default and recipe consistency';

  insert into pothead_private.orders(drop_id,pickup_slot_id,idempotency_key,request_fingerprint,quantity_potatoes,subtotal_cents)
    values(d1,s1,idem,repeat('a',64),4,4000) returning id into oid;
  insert into pothead_private.order_lines(order_id,drop_id,menu_item_id,recipe_version_id,menu_name_snapshot,unit_price_cents,quantity_potatoes)
    values(oid,d1,'classic',rec,'The Classic',1000,4);
  if (select line_subtotal_cents from pothead_private.order_lines where order_id=oid) <> 4000 then raise exception 'integer money calculation mismatch'; end if;
  begin insert into pothead_private.orders(drop_id,pickup_slot_id,idempotency_key,request_fingerprint,quantity_potatoes,subtotal_cents)
    values(d1,s2,gen_random_uuid(),repeat('b',64),1,1000); raise exception 'cross-drop slot accepted'; exception when foreign_key_violation then null; end;
  begin insert into pothead_private.orders(drop_id,pickup_slot_id,idempotency_key,request_fingerprint,quantity_potatoes,subtotal_cents)
    values(d1,s1,gen_random_uuid(),repeat('b',64),5,5000); raise exception 'five potatoes accepted'; exception when check_violation then null; end;
  begin insert into pothead_private.orders(drop_id,pickup_slot_id,idempotency_key,request_fingerprint,quantity_potatoes,subtotal_cents)
    values(d1,s1,idem,repeat('b',64),1,1000); raise exception 'duplicate idempotency key accepted'; exception when unique_violation then null; end;
  begin update pothead_private.orders set mode='live' where id=oid; raise exception 'live mode accepted'; exception when check_violation then null; end;
  begin update pothead_private.order_lines set drop_id=d2 where order_id=oid; raise exception 'cross-drop order line accepted'; exception when foreign_key_violation then null; end;
  raise notice 'PASS: demo-only order, one-drop references, four-potato limit, unique request key and integer cents';
end $$;
rollback;
