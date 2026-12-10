-- PH-053E2: historical experiment presentation; no inventory, order or publication writes.
begin;
create function pothead_private.menu_v2_experiment_archive() returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('previewOnly',true,'experiments',coalesce((
 select jsonb_agg(jsonb_build_object('number',h.number,'label',h.label,'description',h.description,'releaseLabel',h.release_label,'pickupEnd',h.pickup_end) order by h.pickup_end desc,h.number)
 from (
  select * from (
   select distinct on (number) number,label,description,release_label,pickup_end,drop_id
   from (
    select (r->>'experimentNumber')::integer number,r->>'label' label,r->>'description' description,d.label release_label,d.pickup_end_at pickup_end,d.id drop_id
    from pothead_private.menu_v2_customer_publications p
    join pothead_private.drops d on d.id=p.drop_id
    join pothead_private.menu_v2_drop_snapshots s on s.drop_id=p.drop_id and s.revision=p.revision
    cross join lateral jsonb_object_keys(s.selection->'recipes') k
    cross join lateral (select s.catalog->('recipe:'||k)->'payload' as r) q
    where d.pickup_end_at<=statement_timestamp()
     and p.published_at<d.sales_close_at
     and coalesce(p.closed_at,d.sales_close_at)>greatest(p.published_at,d.sales_open_at)
     and r?'experimentNumber' and r->'enabled'='true'::jsonb
     and d.status<>'cancelled'
     and exists(select 1 from pothead_private.preview_gate where enabled)
   ) historical order by number,pickup_end desc,drop_id
  ) latest order by pickup_end desc,number limit 20
 ) h
 ),'[]'::jsonb));
$$;
create function public.pothead_preview_menu_v2_experiment_archive() returns jsonb language sql stable security invoker set search_path='' as $$select pothead_private.menu_v2_experiment_archive();$$;
revoke all on function pothead_private.menu_v2_experiment_archive(),public.pothead_preview_menu_v2_experiment_archive() from public,anon,authenticated,service_role;
grant execute on function pothead_private.menu_v2_experiment_archive(),public.pothead_preview_menu_v2_experiment_archive() to service_role;
commit;
