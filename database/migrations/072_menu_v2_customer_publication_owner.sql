-- PH-051J: owner-authorized dedicated test publication controls.
begin;
create function pothead_private.menu_v2_customer_publication_owner(p_action text,p_drop uuid,p_revision integer) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare d pothead_private.drops%rowtype;p pothead_private.menu_v2_customer_publications%rowtype;latest_revision integer;plan_ready boolean;used boolean;enabled boolean;
begin
 perform pothead_private.preview_require_owner();
 if p_drop is null or p_action is null or p_action not in ('read','publish','close') or (p_action='publish' and (p_revision is null or p_revision<1)) or (p_action<>'publish' and p_revision is not null) then raise exception 'PH_INVALID_CUSTOMER_PUBLICATION';end if;
 select * into d from pothead_private.drops where id=p_drop for update;
 if not found then raise exception 'PH_INVALID_DROP';end if;
 if p_action='publish' then
  perform pothead_private.menu_v2_customer_publish(p_drop,p_revision);
 elsif p_action='close' then
  if not pothead_private.menu_v2_customer_close(p_drop) then raise exception 'PH_INVALID_CUSTOMER_PUBLICATION';end if;
 end if;
 select * into p from pothead_private.menu_v2_customer_publications where drop_id=p_drop;
 select max(s.revision) into latest_revision from pothead_private.menu_v2_drop_snapshots s where s.drop_id=p_drop;
 select exists(select 1 from pothead_private.menu_v2_stock_plans s where s.drop_id=p_drop and s.revision=latest_revision and (s.budget->>'potato')::integer>0) into plan_ready;
 select exists(select 1 from pothead_private.menu_v2_stock_holds where drop_id=p_drop) or exists(select 1 from pothead_private.payment_holds where drop_id=p_drop) or exists(select 1 from pothead_private.orders where drop_id=p_drop) into used;
 select c.enabled into enabled from pothead_private.menu_v2_customer_control c where singleton;
 return jsonb_build_object('dropId',p_drop,'revision',coalesce(p.revision,latest_revision),'state',case when p.closed_at is not null then 'closed' when p.drop_id is not null then 'published' else 'unpublished' end,'publishedAt',p.published_at,'closedAt',p.closed_at,'planReady',plan_ready,'alreadyUsed',used,'creationEnabled',coalesce(enabled,false),'acceptingOrders',p.drop_id is not null and pothead_private.menu_v2_customer_availability(p_drop) is not null,'previewOnly',true);
end $$;
create function public.pothead_preview_menu_v2_customer_publication(p_action text,p_drop uuid,p_revision integer) returns jsonb
language sql volatile security invoker set search_path='' as $$select pothead_private.menu_v2_customer_publication_owner(p_action,p_drop,p_revision);$$;
revoke all on function pothead_private.menu_v2_customer_publication_owner(text,uuid,integer),public.pothead_preview_menu_v2_customer_publication(text,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function pothead_private.menu_v2_customer_publication_owner(text,uuid,integer),public.pothead_preview_menu_v2_customer_publication(text,uuid,integer) to authenticated;
commit;
