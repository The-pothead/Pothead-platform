-- PH-053D3B: bounded, read-only discovery of currently open customer publications.
begin;
create function pothead_private.menu_v2_customer_discover() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare d record; a jsonb; result jsonb:='[]'::jsonb; experiments jsonb; has_recipe boolean; has_slot boolean; state text;
begin
 if not exists(select 1 from pothead_private.preview_gate where enabled) or not exists(select 1 from pothead_private.menu_v2_customer_control where enabled) then return jsonb_build_object('previewOnly',true,'drops',result);end if;
 for d in select x.id,x.label,x.pickup_start_at,x.pickup_end_at,x.sales_close_at,l.name as location
 from pothead_private.menu_v2_customer_publications p join pothead_private.drops x on x.id=p.drop_id join pothead_private.locations l on l.id=x.location_id
 where p.closed_at is null and x.status='draft' and l.active and x.sales_open_at<=statement_timestamp() and x.sales_close_at>statement_timestamp()+interval '35 minutes'
 order by x.pickup_start_at,x.id limit 12 loop
  a:=pothead_private.menu_v2_customer_availability(d.id);
  if a is null then continue;end if;
  select exists(select 1 from jsonb_object_keys(a->'saved'->'selection'->'recipes') k where coalesce((a->'remaining'->>('recipe:'||k))::bigint,0)>0) into has_recipe;
  select exists(select 1 from jsonb_array_elements(a->'slots') s where (s->>'remaining')::bigint>0) into has_slot;
  state:=case when coalesce((a->'remaining'->>'potato')::bigint,0)<=0 or not has_recipe then 'sold_out' when not has_slot then 'no_pickup' else 'open' end;
  select coalesce(jsonb_agg(jsonb_build_object('key',k,'number',(r->>'experimentNumber')::integer,'label',r->>'label','description',r->>'description','priceCents',(r->>'priceCents')::integer,'soldOut',state='sold_out' or coalesce((a->'remaining'->>('recipe:'||k))::bigint,0)<=0) order by (r->>'experimentNumber')::integer,k),'[]'::jsonb)
  into experiments from jsonb_object_keys(a->'saved'->'selection'->'recipes') k cross join lateral (select a->'saved'->'catalog'->('recipe:'||k)->'payload' as r) q where r?'experimentNumber' and r->'enabled'='true'::jsonb;
  result:=result||jsonb_build_array(jsonb_build_object('id',d.id,'label',d.label,'location',d.location,'pickupStart',d.pickup_start_at,'pickupEnd',d.pickup_end_at,'salesClose',d.sales_close_at,'state',state,'experiments',experiments));
 end loop;
 return jsonb_build_object('previewOnly',true,'drops',result);
end $$;
create function public.pothead_preview_menu_v2_customer_discover() returns jsonb language sql stable security invoker set search_path='' as $$select pothead_private.menu_v2_customer_discover();$$;
revoke all on function pothead_private.menu_v2_customer_discover(),public.pothead_preview_menu_v2_customer_discover() from public,anon,authenticated,service_role;
grant execute on function pothead_private.menu_v2_customer_discover(),public.pothead_preview_menu_v2_customer_discover() to service_role;
commit;
