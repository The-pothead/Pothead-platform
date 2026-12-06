-- PH-020: preview recipe versioning and inventory definitions.
begin;
alter table pothead_private.recipe_versions add column creation_fingerprint text check(creation_fingerprint ~ '^[a-f0-9]{64}$');

create function pothead_private.preview_menu() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 perform pothead_private.preview_require_owner();
 return jsonb_build_object(
 'inventory',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'sku',sku,'name',name,'kind',kind,'unit',base_unit,'active',active) order by name),'[]'::jsonb) from (select * from pothead_private.inventory_items order by name limit 500) i),
 'menu',(select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'name',m.name,'versions',
 (select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'version',r.version,'status',r.status,'price_cents',r.price_cents,'description',r.description,'allergens',r.allergen_notes,'components',
 (select coalesce(jsonb_agg(jsonb_build_object('inventory_id',c.inventory_item_id,'quantity',c.quantity_base) order by c.inventory_item_id),'[]'::jsonb) from pothead_private.recipe_components c where c.recipe_version_id=r.id)) order by r.version desc),'[]'::jsonb)
 from (select * from pothead_private.recipe_versions where menu_item_id=m.id order by version desc limit 30) r)) order by m.sort_order),'[]'::jsonb) from pothead_private.menu_items m));
end $$;

create function pothead_private.preview_inventory_definition(p_id uuid,p_sku text,p_name text,p_kind text,p_unit text) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare i pothead_private.inventory_items%rowtype;
begin
 perform pothead_private.preview_require_owner();
 if p_id is null or p_sku is null or length(trim(p_sku)) not between 1 and 80 or p_name is null or length(trim(p_name)) not between 1 and 120 or p_kind is null or p_kind not in ('ingredient','packaging','supply') or p_unit is null or p_unit not in ('g','ml','each') or (p_kind='packaging' and p_unit<>'each') then raise exception 'PH_INVALID_INVENTORY'; end if;
 perform pg_advisory_xact_lock(hashtextextended('pothead-inventory-definition',0));
 select * into i from pothead_private.inventory_items where id=p_id;
 if found then
  if (i.sku,i.name,i.kind,i.base_unit) is distinct from (upper(trim(p_sku)),trim(p_name),p_kind,p_unit) then raise exception 'PH_IDEMPOTENCY_CONFLICT'; end if;
  return jsonb_build_object('id',i.id);
 end if;
 if exists(select 1 from pothead_private.inventory_items where sku=upper(trim(p_sku))) then raise exception 'PH_DUPLICATE_SKU'; end if;
 if (select count(*) from pothead_private.inventory_items)>=500 then raise exception 'PH_INVENTORY_LIMIT'; end if;
 insert into pothead_private.inventory_items(id,sku,name,kind,base_unit) values(p_id,upper(trim(p_sku)),trim(p_name),p_kind,p_unit);
 return jsonb_build_object('id',p_id);
end $$;

create function pothead_private.preview_save_recipe(p_id uuid,p_menu text,p_price integer,p_description text,p_allergens text,p_components jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare r pothead_private.recipe_versions%rowtype; f text; x jsonb; q numeric; iid uuid; n integer; canonical jsonb;
begin
 perform pothead_private.preview_require_owner();
 if p_id is null or p_menu is null or p_price is null or p_price not between 0 and 1000000 or p_description is null or length(p_description)>2000 or p_allergens is null or length(p_allergens)>1000 or p_components is null or jsonb_typeof(p_components)<>'array' then raise exception 'PH_INVALID_RECIPE'; end if;
 if jsonb_array_length(p_components) not between 1 and 50 or pg_column_size(p_components)>16000 then raise exception 'PH_INVALID_RECIPE'; end if;
 for x in select value from jsonb_array_elements(p_components) loop
  if jsonb_typeof(x)<>'object' then raise exception 'PH_INVALID_RECIPE'; end if;
  if (select count(*) from jsonb_object_keys(x))<>2 or not (x ?& array['inventory_id','quantity']) or jsonb_typeof(x->'inventory_id')<>'string' or jsonb_typeof(x->'quantity')<>'number' then raise exception 'PH_INVALID_RECIPE'; end if;
  begin iid:=(x->>'inventory_id')::uuid; q:=(x->>'quantity')::numeric; exception when others then raise exception 'PH_INVALID_RECIPE'; end;
  if q<=0 or q>1000000 or q<>round(q,3) or not exists(select 1 from pothead_private.inventory_items where id=iid and active and (base_unit<>'each' or q=trunc(q))) then raise exception 'PH_INVALID_RECIPE'; end if;
 end loop;
 if (select count(distinct (value->>'inventory_id')::uuid) from jsonb_array_elements(p_components))<>jsonb_array_length(p_components) then raise exception 'PH_INVALID_RECIPE'; end if;
 select jsonb_agg(jsonb_build_object('inventory_id',(value->>'inventory_id')::uuid,'quantity',(value->>'quantity')::numeric(14,3)) order by (value->>'inventory_id')::uuid) into canonical from jsonb_array_elements(p_components);
 f:=encode(sha256(convert_to(jsonb_build_array(p_menu,p_price,p_description,p_allergens,canonical)::text,'UTF8')),'hex');
 perform pg_advisory_xact_lock(hashtextextended('pothead-recipe:'||p_id::text,0));
 perform 1 from pothead_private.menu_items where id=p_menu for update;
 if not found then raise exception 'PH_INVALID_RECIPE'; end if;
 select * into r from pothead_private.recipe_versions where id=p_id;
 if found then
  if r.creation_fingerprint is distinct from f then raise exception 'PH_IDEMPOTENCY_CONFLICT'; end if;
  return jsonb_build_object('id',r.id,'version',r.version,'status',r.status);
 end if;
 select coalesce(max(version),0)+1 into n from pothead_private.recipe_versions where menu_item_id=p_menu;
 insert into pothead_private.recipe_versions(id,menu_item_id,version,status,price_cents,description,allergen_notes,creation_fingerprint) values(p_id,p_menu,n,'draft',p_price,p_description,p_allergens,f);
 insert into pothead_private.recipe_components(recipe_version_id,inventory_item_id,quantity_base) select p_id,(value->>'inventory_id')::uuid,(value->>'quantity')::numeric from jsonb_array_elements(canonical);
 return jsonb_build_object('id',p_id,'version',n,'status','draft');
end $$;

create function pothead_private.preview_publish_recipe(p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare r pothead_private.recipe_versions%rowtype;
begin
 perform pothead_private.preview_require_owner();
 select * into r from pothead_private.recipe_versions where id=p_id for update;
 if not found or r.status not in ('draft','published') then raise exception 'PH_INVALID_RECIPE'; end if;
 if r.status='published' then return jsonb_build_object('id',r.id,'status',r.status); end if;
 if r.price_cents is null or not exists(select 1 from pothead_private.recipe_components where recipe_version_id=p_id) or exists(select 1 from pothead_private.recipe_components c join pothead_private.inventory_items i on i.id=c.inventory_item_id where c.recipe_version_id=p_id and not i.active) then raise exception 'PH_INVALID_RECIPE'; end if;
 update pothead_private.recipe_versions set status='published' where id=p_id;
 return jsonb_build_object('id',p_id,'status','published');
end $$;

-- Existing drops keep their recipe and price. Explicitly refresh only unused drafts.
create function pothead_private.preview_refresh_draft_menu(p_drop uuid) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare d pothead_private.drops%rowtype; n integer;
begin
 perform pothead_private.preview_require_owner();
 select * into d from pothead_private.drops where id=p_drop for update;
 if not found or d.status<>'draft' or exists(select 1 from pothead_private.orders where drop_id=p_drop) then raise exception 'PH_DRAFT_ONLY'; end if;
 perform pothead_private.preview_require_owner();
 update pothead_private.drop_items di set recipe_version_id=r.id,price_cents=r.price_cents
 from (select distinct on (menu_item_id) id,menu_item_id,price_cents from pothead_private.recipe_versions where status='published' order by menu_item_id,version desc) r
 where di.drop_id=p_drop and di.menu_item_id=r.menu_item_id and di.recipe_version_id<>r.id;
 get diagnostics n=row_count;
 return jsonb_build_object('id',p_drop,'updated',n);
end $$;

create function public.pothead_preview_menu() returns jsonb language sql stable security invoker set search_path='' as $$ select pothead_private.preview_menu(); $$;
create function public.pothead_preview_inventory_definition(p_id uuid,p_sku text,p_name text,p_kind text,p_unit text) returns jsonb language sql volatile security invoker set search_path='' as $$ select pothead_private.preview_inventory_definition(p_id,p_sku,p_name,p_kind,p_unit); $$;
create function public.pothead_preview_save_recipe(p_id uuid,p_menu text,p_price integer,p_description text,p_allergens text,p_components jsonb) returns jsonb language sql volatile security invoker set search_path='' as $$ select pothead_private.preview_save_recipe(p_id,p_menu,p_price,p_description,p_allergens,p_components); $$;
create function public.pothead_preview_publish_recipe(p_id uuid) returns jsonb language sql volatile security invoker set search_path='' as $$ select pothead_private.preview_publish_recipe(p_id); $$;
create function public.pothead_preview_refresh_draft_menu(p_drop uuid) returns jsonb language sql volatile security invoker set search_path='' as $$ select pothead_private.preview_refresh_draft_menu(p_drop); $$;
revoke all on function pothead_private.preview_menu(),pothead_private.preview_inventory_definition(uuid,text,text,text,text),pothead_private.preview_save_recipe(uuid,text,integer,text,text,jsonb),pothead_private.preview_publish_recipe(uuid),pothead_private.preview_refresh_draft_menu(uuid),public.pothead_preview_menu(),public.pothead_preview_inventory_definition(uuid,text,text,text,text),public.pothead_preview_save_recipe(uuid,text,integer,text,text,jsonb),public.pothead_preview_publish_recipe(uuid),public.pothead_preview_refresh_draft_menu(uuid) from public,anon,authenticated,service_role;
grant execute on function pothead_private.preview_menu(),pothead_private.preview_inventory_definition(uuid,text,text,text,text),pothead_private.preview_save_recipe(uuid,text,integer,text,text,jsonb),pothead_private.preview_publish_recipe(uuid),pothead_private.preview_refresh_draft_menu(uuid),public.pothead_preview_menu(),public.pothead_preview_inventory_definition(uuid,text,text,text,text),public.pothead_preview_save_recipe(uuid,text,integer,text,text,jsonb),public.pothead_preview_publish_recipe(uuid),public.pothead_preview_refresh_draft_menu(uuid) to authenticated;
commit;
