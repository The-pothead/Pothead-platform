-- PH-053D3A: optional experiment identity inside existing immutable recipe revisions.
-- All prices, portions, availability, stock, checkout and drop publication retain existing authority.
begin;
create or replace function pothead_private.menu_v2_validate(k text,p_key text,p jsonb) returns void
language plpgsql stable set search_path='' as $$
declare x record; prior_number integer;
begin
 if p is null or jsonb_typeof(p)<>'object' or octet_length(p::text)>12000 or not pothead_private.menu_v2_text(p->'label',1,120) then raise exception 'PH_INVALID_MENU_V2';end if;
 if k in ('recipe','topping','side','drink') then
  if not pothead_private.menu_v2_int(p->'priceCents',0,100000) or jsonb_typeof(p->'enabled') is distinct from 'boolean' or not pothead_private.menu_v2_text(p->'allergens',0,1000) then raise exception 'PH_INVALID_MENU_V2';end if;
 end if;
 if k='recipe' then
  if p-(array['label','priceCents','enabled','allergens','description','slots','experimentNumber'])<>'{}'::jsonb or not pothead_private.menu_v2_text(p->'description',0,2000) or jsonb_typeof(p->'slots') is distinct from 'object' or not pothead_private.menu_v2_int(p->'slots'->'butter',1,320) then raise exception 'PH_INVALID_MENU_V2';end if;
  -- The existing save function serializes all catalog revisions with the same transaction lock.
  -- Once assigned, an experiment number belongs to that recipe key for its entire history.
  select (r.payload->>'experimentNumber')::integer into prior_number from pothead_private.menu_v2_revisions r where r.kind='recipe' and r.key=p_key and r.payload?'experimentNumber' order by r.revision desc limit 1;
  if p?'experimentNumber' then
   if p_key in ('classic','pothead','po_taco','pot_of_gold','wake_and_bake','hotbox','build_your_own') or not pothead_private.menu_v2_int(p->'experimentNumber',1,9999) then raise exception 'PH_INVALID_MENU_V2';end if;
   if prior_number is not null and prior_number<>(p->>'experimentNumber')::integer then raise exception 'PH_INVALID_MENU_V2';end if;
   if exists(select 1 from pothead_private.menu_v2_revisions r where r.kind='recipe' and r.key<>p_key and r.payload->'experimentNumber'=p->'experimentNumber') then raise exception 'PH_INVALID_MENU_V2';end if;
  elsif prior_number is not null then raise exception 'PH_INVALID_MENU_V2';end if;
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
commit;
