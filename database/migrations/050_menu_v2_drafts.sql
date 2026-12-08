-- PH-050M2: owner-only immutable draft menu revisions. No legacy drop/payment changes.
begin;
create table pothead_private.menu_v2_revisions(
 kind text not null check(kind in ('recipe','topping','side','drink','policy','drop')),
 key text not null check(key ~ '^[a-z0-9_][a-z0-9_-]{0,79}$'),
 revision integer not null check(revision>0),
 payload jsonb not null check(jsonb_typeof(payload)='object'),
 request_id uuid unique,
 saved_by uuid,
 saved_at timestamptz not null default now(),
 primary key(kind,key,revision)
);
alter table pothead_private.menu_v2_revisions enable row level security;
revoke all on table pothead_private.menu_v2_revisions from public,anon,authenticated,service_role;
insert into pothead_private.menu_v2_revisions(kind,key,revision,payload) values
('topping','smoked_brisket',1,'{"label":"Smoked brisket","category":"Protein","addEighths":16,"priceCents":350,"enabled":true,"allergens":"","supplier":"","inventorySku":""}'::jsonb),
('topping','taco_meat',1,'{"label":"Taco meat","category":"Protein","addEighths":16,"priceCents":250,"enabled":true,"allergens":"","supplier":"","inventorySku":""}'::jsonb),
('topping','buffalo_chicken',1,'{"label":"Buffalo chicken","category":"Protein","addEighths":16,"priceCents":250,"enabled":true,"allergens":"","supplier":"","inventorySku":""}'::jsonb),
('topping','sausage',1,'{"label":"Sausage","category":"Protein","addEighths":16,"priceCents":200,"enabled":true,"allergens":"","supplier":"","inventorySku":""}'::jsonb),
('topping','scrambled_eggs',1,'{"label":"Scrambled eggs","category":"Protein","addEighths":16,"priceCents":150,"enabled":true,"allergens":"","supplier":"","inventorySku":""}'::jsonb),
('topping','bacon',1,'{"label":"Bacon","category":"Protein","addEighths":8,"priceCents":150,"enabled":true,"allergens":"","supplier":"","inventorySku":""}'::jsonb),
('topping','cheddar',1,'{"label":"Cheddar cheese","category":"Cheese/dairy","addEighths":8,"priceCents":100,"enabled":true,"allergens":"","supplier":"","inventorySku":""}'::jsonb),
('topping','cheese_blend',1,'{"label":"Cheese blend","category":"Cheese/dairy","addEighths":8,"priceCents":100,"enabled":true,"allergens":"","supplier":"","inventorySku":""}'::jsonb),
('topping','sour_cream',1,'{"label":"Sour cream","category":"Cheese/dairy","addEighths":8,"priceCents":50,"enabled":true,"allergens":"","supplier":"","inventorySku":""}'::jsonb),
('topping','butter',1,'{"label":"Regular butter","category":"Cheese/dairy","addEighths":4,"priceCents":50,"enabled":true,"allergens":"","supplier":"","inventorySku":""}'::jsonb),
('topping','garlic_butter',1,'{"label":"Garlic butter","category":"Cheese/dairy","addEighths":4,"priceCents":50,"enabled":true,"allergens":"","supplier":"","inventorySku":""}'::jsonb),
('topping','mac_and_cheese',1,'{"label":"Mac and cheese","category":"Specialty","addEighths":24,"priceCents":200,"enabled":true,"allergens":"","supplier":"","inventorySku":""}'::jsonb),
('topping','jalapeno_baked_beans',1,'{"label":"Jalapeño-baked beans","category":"Specialty","addEighths":16,"priceCents":150,"enabled":true,"allergens":"","supplier":"","inventorySku":""}'::jsonb),
('topping','crispy_fried_onions',1,'{"label":"Crispy fried onions","category":"Specialty","addEighths":4,"priceCents":50,"enabled":true,"allergens":"","supplier":"","inventorySku":""}'::jsonb),
('topping','chives',1,'{"label":"Chives","category":"Produce","addEighths":2,"priceCents":50,"enabled":true,"allergens":"","supplier":"","inventorySku":""}'::jsonb),
('topping','green_onions',1,'{"label":"Green onions","category":"Produce","addEighths":4,"priceCents":50,"enabled":true,"allergens":"","supplier":"","inventorySku":""}'::jsonb),
('topping','sliced_jalapenos',1,'{"label":"Sliced jalapeños","category":"Produce","addEighths":4,"priceCents":50,"enabled":true,"allergens":"","supplier":"","inventorySku":""}'::jsonb),
('topping','diced_onions',1,'{"label":"Diced onions","category":"Produce","addEighths":8,"priceCents":50,"enabled":true,"allergens":"","supplier":"","inventorySku":""}'::jsonb),
('topping','tomato',1,'{"label":"Diced tomato","category":"Produce","addEighths":8,"priceCents":50,"enabled":true,"allergens":"","supplier":"","inventorySku":""}'::jsonb),
('topping','lettuce',1,'{"label":"Lettuce","category":"Produce","addEighths":4,"priceCents":50,"enabled":true,"allergens":"","supplier":"","inventorySku":""}'::jsonb),
('topping','bbq_sauce',1,'{"label":"BBQ sauce","category":"Sauce","addEighths":12,"priceCents":50,"enabled":true,"allergens":"","supplier":"","inventorySku":""}'::jsonb),
('topping','honey_bbq',1,'{"label":"Honey BBQ","category":"Sauce","addEighths":12,"priceCents":50,"enabled":true,"allergens":"","supplier":"","inventorySku":""}'::jsonb),
('topping','buffalo_sauce',1,'{"label":"Buffalo sauce","category":"Sauce","addEighths":12,"priceCents":50,"enabled":true,"allergens":"","supplier":"","inventorySku":""}'::jsonb),
('topping','hot_sauce',1,'{"label":"Hot sauce","category":"Sauce","addEighths":4,"priceCents":50,"enabled":true,"allergens":"","supplier":"","inventorySku":""}'::jsonb),
('topping','ranch',1,'{"label":"Ranch","category":"Sauce","addEighths":12,"priceCents":50,"enabled":true,"allergens":"","supplier":"","inventorySku":""}'::jsonb),
('topping','salsa',1,'{"label":"Salsa","category":"Sauce","addEighths":12,"priceCents":50,"enabled":true,"allergens":"","supplier":"","inventorySku":""}'::jsonb),
('topping','gravy',1,'{"label":"Gravy","category":"Sauce","addEighths":16,"priceCents":50,"enabled":true,"allergens":"","supplier":"","inventorySku":""}'::jsonb),
('recipe','classic',1,'{"label":"The Classic","priceCents":999,"slots":{"butter":8,"cheddar":20,"sour_cream":16,"chives":2,"bacon":16},"enabled":true,"description":"","allergens":""}'::jsonb),
('recipe','pothead',1,'{"label":"The Pothead","priceCents":1599,"slots":{"butter":8,"smoked_brisket":44,"jalapeno_baked_beans":32,"bbq_sauce":16},"enabled":true,"description":"","allergens":""}'::jsonb),
('recipe','po_taco',1,'{"label":"The Po-Taco","priceCents":1299,"slots":{"butter":8,"cheese_blend":16,"sour_cream":12,"taco_meat":40,"salsa":12,"lettuce":8,"tomato":12},"enabled":true,"description":"","allergens":""}'::jsonb),
('recipe','pot_of_gold',1,'{"label":"The Pot of Gold","priceCents":1299,"slots":{"butter":8,"cheese_blend":12,"bacon":16,"mac_and_cheese":48},"enabled":true,"description":"","allergens":""}'::jsonb),
('recipe','wake_and_bake',1,'{"label":"Wake and Bake","priceCents":1399,"slots":{"butter":8,"cheese_blend":12,"bacon":16,"scrambled_eggs":28,"sausage":16,"gravy":24},"enabled":true,"description":"","allergens":""}'::jsonb),
('recipe','hotbox',1,'{"label":"The Hotbox","priceCents":1399,"slots":{"butter":8,"cheddar":16,"bacon":16,"buffalo_chicken":40,"ranch":16},"enabled":true,"description":"","allergens":""}'::jsonb),
('recipe','build_your_own',1,'{"label":"Build Your Own","priceCents":799,"slots":{"butter":8},"enabled":true,"description":"","allergens":""}'::jsonb),
('side','side_mac_and_cheese',1,'{"label":"Mac and cheese","size":"8 oz","priceCents":349,"ingredient":"mac_and_cheese","eighths":64,"enabled":true,"allergens":"","inventorySku":""}'::jsonb),
('side','side_jalapeno_baked_beans',1,'{"label":"Jalapeño-baked beans","size":"8 oz","priceCents":299,"ingredient":"jalapeno_baked_beans","eighths":64,"enabled":true,"allergens":"","inventorySku":""}'::jsonb),
('side','side_chips',1,'{"label":"Chips","size":"Individual bag","priceCents":149,"ingredient":null,"eighths":0,"enabled":true,"allergens":"","inventorySku":""}'::jsonb),
('drink','sweet_tea',1,'{"label":"Homemade sweet tea","size":"24 fl oz","priceCents":249,"combo":true,"enabled":true,"allergens":"","inventorySku":""}'::jsonb),
('drink','unsweet_tea',1,'{"label":"Homemade unsweet tea","size":"24 fl oz","priceCents":249,"combo":true,"enabled":true,"allergens":"","inventorySku":""}'::jsonb),
('drink','lemonade',1,'{"label":"Homemade lemonade","size":"24 fl oz","priceCents":299,"combo":true,"enabled":true,"allergens":"","inventorySku":""}'::jsonb),
('drink','dr_pepper',1,'{"label":"Dr Pepper","size":"12 fl oz","priceCents":199,"combo":true,"enabled":true,"allergens":"","inventorySku":""}'::jsonb),
('drink','diet_coke',1,'{"label":"Diet Coke","size":"12 fl oz","priceCents":199,"combo":true,"enabled":true,"allergens":"","inventorySku":""}'::jsonb),
('drink','coca_cola',1,'{"label":"Coca-Cola","size":"12 fl oz","priceCents":199,"combo":true,"enabled":true,"allergens":"","inventorySku":""}'::jsonb),
('drink','bottled_water',1,'{"label":"Bottled water","size":"16.9 fl oz","priceCents":0,"combo":false,"enabled":true,"allergens":"","inventorySku":""}'::jsonb),
('policy','default',1,'{"label":"Menu rules","comboCents":599,"containerCents":50,"paidLimit":5,"waterLimit":null,"sideLimit":null,"drinkLimit":null}'::jsonb);

create function pothead_private.menu_v2_int(v jsonb,lo integer,hi integer) returns boolean
language sql immutable set search_path='' as $$
 select case when jsonb_typeof(v)='number' then (v::text)::numeric between lo and hi and trunc((v::text)::numeric)=(v::text)::numeric else false end;
$$;
create function pothead_private.menu_v2_text(v jsonb,lo integer,hi integer) returns boolean
language sql immutable set search_path='' as $$
 select coalesce(jsonb_typeof(v)='string' and length(btrim(v#>>'{}')) between lo and hi,false);
$$;
create function pothead_private.menu_v2_validate(k text,p_key text,p jsonb) returns void
language plpgsql stable set search_path='' as $$
declare x record;
begin
 if p is null or jsonb_typeof(p)<>'object' or octet_length(p::text)>12000 or not pothead_private.menu_v2_text(p->'label',1,120) then raise exception 'PH_INVALID_MENU_V2';end if;
 if k in ('recipe','topping','side','drink') then
  if not pothead_private.menu_v2_int(p->'priceCents',0,100000) or jsonb_typeof(p->'enabled') is distinct from 'boolean' or not pothead_private.menu_v2_text(p->'allergens',0,1000) then raise exception 'PH_INVALID_MENU_V2';end if;
 end if;
 if k='recipe' then
  if p-(array['label','priceCents','enabled','allergens','description','slots'])<>'{}'::jsonb or not pothead_private.menu_v2_text(p->'description',0,2000) or jsonb_typeof(p->'slots') is distinct from 'object' or not pothead_private.menu_v2_int(p->'slots'->'butter',1,320) then raise exception 'PH_INVALID_MENU_V2';end if;
  for x in select * from jsonb_each(p->'slots') loop
   if x.key='garlic_butter' or not pothead_private.menu_v2_int(x.value,1,320) or not exists(select 1 from pothead_private.menu_v2_revisions r where r.kind='topping' and r.key=x.key) then raise exception 'PH_INVALID_MENU_V2';end if;
  end loop;
 elsif k='topping' then
  if p-(array['label','category','addEighths','priceCents','enabled','allergens','supplier','inventorySku'])<>'{}'::jsonb or coalesce(p->>'category','') not in ('Protein','Cheese/dairy','Specialty','Produce','Sauce') or not pothead_private.menu_v2_int(p->'addEighths',1,320) or not pothead_private.menu_v2_text(p->'supplier',0,200) or not pothead_private.menu_v2_text(p->'inventorySku',0,80) then raise exception 'PH_INVALID_MENU_V2';end if;
 elsif k='side' then
  if p-(array['label','size','priceCents','ingredient','eighths','enabled','allergens','inventorySku'])<>'{}'::jsonb or not pothead_private.menu_v2_text(p->'size',1,80) or not pothead_private.menu_v2_text(p->'inventorySku',0,80) or not pothead_private.menu_v2_int(p->'eighths',0,800) or not(p?'ingredient') then raise exception 'PH_INVALID_MENU_V2';end if;
  if p->'ingredient'='null'::jsonb then if (p->>'eighths')::integer<>0 then raise exception 'PH_INVALID_MENU_V2';end if;
  elsif not exists(select 1 from pothead_private.menu_v2_revisions r where r.kind='topping' and r.key=p->>'ingredient') or (p->>'eighths')::integer<1 then raise exception 'PH_INVALID_MENU_V2';end if;
 elsif k='drink' then
  if p-(array['label','size','priceCents','combo','enabled','allergens','inventorySku'])<>'{}'::jsonb or not pothead_private.menu_v2_text(p->'size',1,80) or not pothead_private.menu_v2_text(p->'inventorySku',0,80) or jsonb_typeof(p->'combo') is distinct from 'boolean' or (p_key='bottled_water' and ((p->>'priceCents')::numeric<>0 or p->'combo'<>'false'::jsonb)) then raise exception 'PH_INVALID_MENU_V2';end if;
 elsif k='policy' then
  if p_key<>'default' or p-(array['label','comboCents','containerCents','paidLimit','waterLimit','sideLimit','drinkLimit'])<>'{}'::jsonb or not pothead_private.menu_v2_int(p->'comboCents',0,100000) or not pothead_private.menu_v2_int(p->'containerCents',0,100000) or not pothead_private.menu_v2_int(p->'paidLimit',0,27) then raise exception 'PH_INVALID_MENU_V2';end if;
  for x in select key,value from jsonb_each(p) where key in ('waterLimit','sideLimit','drinkLimit') loop
   if x.value<>'null'::jsonb and not pothead_private.menu_v2_int(x.value,0,100) then raise exception 'PH_INVALID_MENU_V2';end if;
  end loop;
  if not(p ?& array['waterLimit','sideLimit','drinkLimit']) then raise exception 'PH_INVALID_MENU_V2';end if;
 elsif k='drop' then
  if p-(array['label','dessertName','description','servingSize','allergens','allergensVerified','servings','photoUrl'])<>'{}'::jsonb or not pothead_private.menu_v2_text(p->'dessertName',0,120) or not pothead_private.menu_v2_text(p->'description',0,1000) or not pothead_private.menu_v2_text(p->'servingSize',0,100) or not pothead_private.menu_v2_text(p->'allergens',0,1000) or jsonb_typeof(p->'allergensVerified') is distinct from 'boolean' or not pothead_private.menu_v2_int(p->'servings',0,100000) or not pothead_private.menu_v2_text(p->'photoUrl',0,500) then raise exception 'PH_INVALID_MENU_V2';end if;
  if not exists(select 1 from pothead_private.drops d where d.id::text=p_key and d.status='draft') then raise exception 'PH_DRAFT_ONLY';end if;
 else raise exception 'PH_INVALID_MENU_V2';end if;
end $$;

create function pothead_private.menu_v2_read() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform pothead_private.preview_require_owner();
 return jsonb_build_object('records',(select coalesce(jsonb_agg(to_jsonb(r) - 'saved_by' - 'request_id' order by r.kind,r.key),'[]'::jsonb) from (select distinct on(kind,key) kind,key,revision,payload,saved_at from pothead_private.menu_v2_revisions order by kind,key,revision desc) r),
 'drops',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'label',label) order by created_at desc),'[]'::jsonb) from (select id,label,created_at from pothead_private.drops where status='draft' order by created_at desc limit 100) d));
end $$;
create function pothead_private.menu_v2_save(p_id uuid,p_kind text,p_key text,p_expected integer,p_payload jsonb) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare prior pothead_private.menu_v2_revisions%rowtype; current_revision integer; saved pothead_private.menu_v2_revisions%rowtype;
begin
 perform pothead_private.preview_require_owner();
 if p_id is null or p_kind is null or p_kind not in ('recipe','topping','side','drink','policy','drop') or p_payload is null or p_key is null or p_key !~ '^[a-z0-9_][a-z0-9_-]{0,79}$' or p_expected is null or p_expected<0 then raise exception 'PH_INVALID_MENU_V2';end if;
 -- Serialize draft writes, including a repeated request ID across different keys.
 perform pg_advisory_xact_lock(504902);
 select * into prior from pothead_private.menu_v2_revisions where request_id=p_id;
 if found then
  if prior.kind<>p_kind or prior.key<>p_key or prior.revision<>p_expected+1 or prior.payload is distinct from p_payload then raise exception 'PH_IDEMPOTENCY_CONFLICT';end if;
  return to_jsonb(prior)-'saved_by'-'request_id';
 end if;
 select coalesce(max(revision),0) into current_revision from pothead_private.menu_v2_revisions where kind=p_kind and key=p_key;
 if current_revision<>p_expected then raise exception 'PH_MENU_V2_CONFLICT';end if;
 if current_revision=0 and p_kind not in ('recipe','drop') then raise exception 'PH_INVALID_MENU_V2';end if;
 if p_kind='drop' then
  perform 1 from pothead_private.drops where id::text=p_key and status='draft' for update;
  if not found then raise exception 'PH_DRAFT_ONLY';end if;
 end if;
 perform pothead_private.menu_v2_validate(p_kind,p_key,p_payload);
 insert into pothead_private.menu_v2_revisions(kind,key,revision,payload,request_id,saved_by) values(p_kind,p_key,current_revision+1,p_payload,p_id,auth.uid()) returning * into saved;
 return to_jsonb(saved)-'saved_by'-'request_id';
end $$;
create function public.pothead_preview_menu_v2() returns jsonb language sql stable security invoker set search_path='' as $$select pothead_private.menu_v2_read();$$;
create function public.pothead_preview_save_menu_v2(p_id uuid,p_kind text,p_key text,p_expected integer,p_payload jsonb) returns jsonb language sql volatile security invoker set search_path='' as $$select pothead_private.menu_v2_save(p_id,p_kind,p_key,p_expected,p_payload);$$;
revoke all on function pothead_private.menu_v2_int(jsonb,integer,integer),pothead_private.menu_v2_text(jsonb,integer,integer),pothead_private.menu_v2_validate(text,text,jsonb),pothead_private.menu_v2_read(),pothead_private.menu_v2_save(uuid,text,text,integer,jsonb),public.pothead_preview_menu_v2(),public.pothead_preview_save_menu_v2(uuid,text,text,integer,jsonb) from public,anon,authenticated,service_role;
grant execute on function pothead_private.menu_v2_read(),pothead_private.menu_v2_save(uuid,text,text,integer,jsonb),public.pothead_preview_menu_v2(),public.pothead_preview_save_menu_v2(uuid,text,text,integer,jsonb) to authenticated;
commit;
