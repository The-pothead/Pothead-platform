-- PH-050M2: immutable per-drop menu draft snapshots; never activate legacy checkout.
begin;
create table pothead_private.menu_v2_drop_snapshots(
 drop_id uuid not null references pothead_private.drops(id),
 revision integer not null check(revision>0),
 request_id uuid not null unique,
 selection jsonb not null,
 catalog jsonb not null,
 dessert jsonb,
 saved_at timestamptz not null default now(),
 saved_by uuid not null,
 primary key(drop_id,revision)
);
alter table pothead_private.menu_v2_drop_snapshots enable row level security;
revoke all on table pothead_private.menu_v2_drop_snapshots from public,anon,authenticated,service_role;

create function pothead_private.menu_v2_catalog_snapshot() returns jsonb
language sql stable set search_path='' as $$
 select coalesce(jsonb_object_agg(kind||':'||key,jsonb_build_object('revision',revision,'payload',payload)),'{}'::jsonb)
 from (select distinct on(kind,key) kind,key,revision,payload from pothead_private.menu_v2_revisions where kind<>'drop' order by kind,key,revision desc) r;
$$;
create function pothead_private.menu_v2_drop_read(p_drop uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare d pothead_private.drops%rowtype;c jsonb;s jsonb;dessert jsonb;
begin
 perform pothead_private.preview_require_owner();
 select * into d from pothead_private.drops where id=p_drop;
 if not found then raise exception 'PH_INVALID_DROP';end if;
 c:=pothead_private.menu_v2_catalog_snapshot();
 select to_jsonb(x)-'request_id'-'saved_by' into s from pothead_private.menu_v2_drop_snapshots x where drop_id=p_drop order by revision desc limit 1;
 select jsonb_build_object('revision',revision,'payload',payload) into dessert from pothead_private.menu_v2_revisions where kind='drop' and key=p_drop::text order by revision desc limit 1;
 return jsonb_build_object('drop',jsonb_build_object('id',d.id,'label',d.label,'status',d.status,'capacity',d.capacity_potatoes),'catalog',c,'dessert',dessert,'saved',s);
end $$;
create function pothead_private.menu_v2_drop_save(p_id uuid,p_drop uuid,p_expected integer,p_versions jsonb,p_selection jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare d pothead_private.drops%rowtype;old pothead_private.menu_v2_drop_snapshots%rowtype;saved pothead_private.menu_v2_drop_snapshots%rowtype;
 c jsonb;versions jsonb;dessert jsonb;current_revision integer; r record; i record; k text; slot text; omissions jsonb; recipe_omissions jsonb; available jsonb;
begin
 perform pothead_private.preview_require_owner();
 if p_id is null or p_drop is null or p_expected is null or p_expected<0 or jsonb_typeof(p_versions) is distinct from 'object' or jsonb_typeof(p_selection) is distinct from 'object' or octet_length(p_selection::text)>12000 then raise exception 'PH_INVALID_MENU_V2';end if;
 perform pg_advisory_xact_lock(504902);
 select * into old from pothead_private.menu_v2_drop_snapshots where request_id=p_id;
 if found then
  select coalesce(jsonb_object_agg(key,value->'revision'),'{}'::jsonb) into versions from jsonb_each(old.catalog);
  if old.drop_id<>p_drop or old.revision<>p_expected+1 or old.selection is distinct from p_selection or versions is distinct from p_versions then raise exception 'PH_IDEMPOTENCY_CONFLICT';end if;
  return to_jsonb(old)-'request_id'-'saved_by';
 end if;
 select * into d from pothead_private.drops where id=p_drop for update;
 if not found or d.status<>'draft' then raise exception 'PH_DRAFT_ONLY';end if;
 select coalesce(max(revision),0) into current_revision from pothead_private.menu_v2_drop_snapshots where drop_id=p_drop;
 if current_revision<>p_expected then raise exception 'PH_MENU_V2_CONFLICT';end if;
 c:=pothead_private.menu_v2_catalog_snapshot();
 select coalesce(jsonb_object_agg(key,value->'revision'),'{}'::jsonb) into versions from jsonb_each(c);
 if versions is distinct from p_versions then raise exception 'PH_MENU_V2_CONFLICT';end if;
 if p_selection-array['recipes','toppings','sides','drinks','omissions','dessertRevision']<>'{}'::jsonb or jsonb_typeof(p_selection->'recipes') is distinct from 'object' or jsonb_typeof(p_selection->'toppings') is distinct from 'array' or jsonb_typeof(p_selection->'sides') is distinct from 'array' or jsonb_typeof(p_selection->'drinks') is distinct from 'array' or jsonb_typeof(p_selection->'omissions') is distinct from 'object' or not(p_selection?'dessertRevision') then raise exception 'PH_INVALID_MENU_V2';end if;
 if p_selection->'recipes'='{}'::jsonb then raise exception 'PH_INVALID_MENU_V2';end if;
 available:=p_selection->'toppings';omissions:=p_selection->'omissions';
 -- Explicit allowlists contain only enabled, existing keys. Reject duplicate entries.
 for r in select * from (values ('topping','toppings'),('side','sides'),('drink','drinks')) as a(kind,field) loop
  if (select count(*)<>count(distinct value) from jsonb_array_elements(p_selection->r.field)) then raise exception 'PH_INVALID_MENU_V2';end if;
  for i in select value from jsonb_array_elements(p_selection->r.field) loop
   if jsonb_typeof(i.value)<>'string' or c->(r.kind||':'||(i.value#>>'{}'))->'payload'->'enabled' is distinct from 'true'::jsonb then raise exception 'PH_INVALID_MENU_V2';end if;
   if r.kind='side' and c->('side:'||(i.value#>>'{}'))->'payload'->'ingredient'<>'null'::jsonb and not(available ? (c->('side:'||(i.value#>>'{}'))->'payload'->>'ingredient')) then raise exception 'PH_INVALID_MENU_V2';end if;
  end loop;
 end loop;
 for r in select * from jsonb_each(p_selection->'recipes') loop
  if c->('recipe:'||r.key)->'payload'->'enabled' is distinct from 'true'::jsonb or (r.value<>'null'::jsonb and not pothead_private.menu_v2_int(r.value,1,d.capacity_potatoes)) then raise exception 'PH_INVALID_MENU_V2';end if;
  recipe_omissions:=coalesce(omissions->r.key,'[]'::jsonb);
  if jsonb_typeof(recipe_omissions)<>'array' or (select count(*)<>count(distinct value) from jsonb_array_elements(recipe_omissions)) then raise exception 'PH_INVALID_MENU_V2';end if;
  for i in select value from jsonb_array_elements(recipe_omissions) loop
   slot:=i.value#>>'{}';
   if jsonb_typeof(i.value)<>'string' or slot='butter' or not(c->('recipe:'||r.key)->'payload'->'slots' ? slot) or available ? slot then raise exception 'PH_INVALID_MENU_V2';end if;
  end loop;
  for slot in select jsonb_object_keys(c->('recipe:'||r.key)->'payload'->'slots') loop
   if slot='butter' then
    if not(available ? 'butter' or available ? 'garlic_butter') then raise exception 'PH_MENU_V2_REQUIRED';end if;
   elsif not(available ? slot or recipe_omissions ? slot) then raise exception 'PH_MENU_V2_REQUIRED';end if;
  end loop;
 end loop;
 for k in select jsonb_object_keys(omissions) loop
  if not(p_selection->'recipes' ? k) then raise exception 'PH_INVALID_MENU_V2';end if;
 end loop;
 select jsonb_build_object('revision',revision,'payload',payload) into dessert from pothead_private.menu_v2_revisions where kind='drop' and key=p_drop::text order by revision desc limit 1;
 if coalesce(dessert->'revision','null'::jsonb) is distinct from p_selection->'dessertRevision' then raise exception 'PH_MENU_V2_CONFLICT';end if;
 -- Capture dessert even when incomplete; combo eligibility will be fail-closed in quote layer.
 insert into pothead_private.menu_v2_drop_snapshots(drop_id,revision,request_id,selection,catalog,dessert,saved_by) values(p_drop,current_revision+1,p_id,p_selection,c,dessert,auth.uid()) returning * into saved;
 return to_jsonb(saved)-'request_id'-'saved_by';
end $$;
create function public.pothead_preview_menu_v2_drop(p_drop uuid) returns jsonb language sql stable security invoker set search_path='' as $$select pothead_private.menu_v2_drop_read(p_drop);$$;
create function public.pothead_preview_save_menu_v2_drop(p_id uuid,p_drop uuid,p_expected integer,p_versions jsonb,p_selection jsonb) returns jsonb language sql volatile security invoker set search_path='' as $$select pothead_private.menu_v2_drop_save(p_id,p_drop,p_expected,p_versions,p_selection);$$;
revoke all on function pothead_private.menu_v2_catalog_snapshot(),pothead_private.menu_v2_drop_read(uuid),pothead_private.menu_v2_drop_save(uuid,uuid,integer,jsonb,jsonb),public.pothead_preview_menu_v2_drop(uuid),public.pothead_preview_save_menu_v2_drop(uuid,uuid,integer,jsonb,jsonb) from public,anon,authenticated,service_role;
grant execute on function pothead_private.menu_v2_drop_read(uuid),pothead_private.menu_v2_drop_save(uuid,uuid,integer,jsonb,jsonb),public.pothead_preview_menu_v2_drop(uuid),public.pothead_preview_save_menu_v2_drop(uuid,uuid,integer,jsonb,jsonb) to authenticated;
commit;
