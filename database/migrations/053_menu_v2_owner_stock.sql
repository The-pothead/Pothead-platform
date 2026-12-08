-- PH-050M3: owner allocation only; no customer hold or payment endpoint.
begin;
create function pothead_private.menu_v2_stock_read(p_drop uuid,p_revision integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare d pothead_private.drops%rowtype;s pothead_private.menu_v2_drop_snapshots%rowtype;plan jsonb;resources jsonb;k text;maximum integer;label text;
begin
 perform pothead_private.preview_require_owner();
 select * into d from pothead_private.drops where id=p_drop;
 if not found or d.status<>'draft' then raise exception 'PH_DRAFT_ONLY';end if;
 select * into s from pothead_private.menu_v2_drop_snapshots where drop_id=p_drop order by revision desc limit 1;
 if not found or s.revision is distinct from p_revision then raise exception 'PH_MENU_V2_CONFLICT';end if;
 select budget into plan from pothead_private.menu_v2_stock_plans where drop_id=p_drop and revision=p_revision;
 resources:='[]'::jsonb;
 foreach k in array pothead_private.menu_v2_stock_keys(p_drop,p_revision) loop
  maximum:=case when k='potato' then d.capacity_potatoes when k='dessert' then (s.dessert->'payload'->>'servings')::integer else 100000000 end;
  label:=case when k='potato' then 'Jumbo potatoes' when k='container' then 'Separate topping containers' when k='dessert' then s.dessert->'payload'->>'dessertName' when k like 'ingredient:%' then s.catalog->('topping:'||split_part(k,':',2))->'payload'->>'label' else s.catalog->k->'payload'->>'label' end;
  resources:=resources||jsonb_build_array(jsonb_build_object('key',k,'label',coalesce(label,k),'maximum',maximum,'unit',case when k like 'ingredient:%' then 'prepared_oz' else 'count' end));
 end loop;
 return jsonb_build_object('revision',s.revision,'resources',resources,'budget',plan,'priorHolds',exists(select 1 from pothead_private.menu_v2_stock_holds where drop_id=p_drop and revision<>p_revision and state='held'));
end $$;
create function pothead_private.menu_v2_stock_save(p_drop uuid,p_revision integer,p_budget jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
begin
 perform pothead_private.preview_require_owner();
 return pothead_private.menu_v2_stage_stock(p_drop,p_revision,p_budget);
end $$;
create function public.pothead_preview_menu_v2_stock(p_drop uuid,p_revision integer) returns jsonb language sql stable security invoker set search_path='' as $$select pothead_private.menu_v2_stock_read(p_drop,p_revision);$$;
create function public.pothead_preview_save_menu_v2_stock(p_drop uuid,p_revision integer,p_budget jsonb) returns jsonb language sql volatile security invoker set search_path='' as $$select pothead_private.menu_v2_stock_save(p_drop,p_revision,p_budget);$$;
revoke all on function pothead_private.menu_v2_stock_read(uuid,integer),pothead_private.menu_v2_stock_save(uuid,integer,jsonb),public.pothead_preview_menu_v2_stock(uuid,integer),public.pothead_preview_save_menu_v2_stock(uuid,integer,jsonb) from public,anon,authenticated,service_role;
grant execute on function pothead_private.menu_v2_stock_read(uuid,integer),pothead_private.menu_v2_stock_save(uuid,integer,jsonb),public.pothead_preview_menu_v2_stock(uuid,integer),public.pothead_preview_save_menu_v2_stock(uuid,integer,jsonb) to authenticated;
commit;
