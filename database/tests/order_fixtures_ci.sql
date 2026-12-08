\set ON_ERROR_STOP on
-- Fictional, disposable CI only. Fixed IDs for parallel tests.
insert into auth.users(id) values ('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002');
insert into auth.sessions(id,user_id) values ('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000002');
insert into pothead_private.owner_account(user_id) values ('00000000-0000-4000-8000-000000000001');
update pothead_private.menu_items set active=true where id in ('classic','hotbox');
insert into pothead_private.locations(id,name,active) values ('10000000-0000-4000-8000-000000000001','CI location',true);
insert into pothead_private.inventory_items(id,sku,name,kind,base_unit) values
 ('20000000-0000-4000-8000-000000000001','CI-ING','Fictional ingredient','ingredient','g'),
 ('20000000-0000-4000-8000-000000000002','CI-PKG','Fictional container','packaging','each');
insert into pothead_private.recipe_versions(id,menu_item_id,version,status,price_cents) values
 ('30000000-0000-4000-8000-000000000001','classic',1,'published',1000),
 ('30000000-0000-4000-8000-000000000002','hotbox',1,'published',1200);
insert into pothead_private.recipe_components values
 ('30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001',150),
 ('30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002',1),
 ('30000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001',200),
 ('30000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002',1);
-- drop 1: drop bottleneck; 2: slot; 3: item; 4: retry/lifecycle; 5: closed.
insert into pothead_private.drops(id,location_id,label,status,capacity_potatoes,sales_open_at,sales_close_at,pickup_start_at,pickup_end_at)
select ('40000000-0000-4000-8000-00000000000'||i)::uuid,'10000000-0000-4000-8000-000000000001','CI drop '||i,
 case when i=5 then 'closed' else 'published' end,case when i=1 then 1 else 10 end,
 now()-interval '1 hour',now()+interval '1 hour',now()+interval '2 hours',now()+interval '3 hours'
from generate_series(1,5) i;
insert into pothead_private.pickup_slots(id,drop_id,starts_at,ends_at,capacity_potatoes)
select ('50000000-0000-4000-8000-00000000000'||i)::uuid,id,pickup_start_at,pickup_start_at+interval '20 minutes',case when i=2 then 1 else 10 end
from pothead_private.drops cross join generate_series(1,5) i where id=('40000000-0000-4000-8000-00000000000'||i)::uuid;
insert into pothead_private.drop_items(drop_id,menu_item_id,recipe_version_id,price_cents,capacity_potatoes)
select d.id,r.menu_item_id,r.id,r.price_cents,case when d.id='40000000-0000-4000-8000-000000000003' and r.menu_item_id='classic' then 1 else 10 end
from pothead_private.drops d cross join pothead_private.recipe_versions r;
