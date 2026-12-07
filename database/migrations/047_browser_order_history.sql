-- PH-050E2: browser-private read-only order history. No cross-device identity inference.
begin;
alter table pothead_private.commerce_control add column browser_history_enabled boolean not null default false;
alter table pothead_private.guest_passes add column prior_order_key uuid references pothead_private.guest_passes(order_key) on delete restrict;
alter table pothead_private.guest_passes add constraint guest_history_not_self check(prior_order_key is null or (browser_issued and prior_order_key<>order_key));
create or replace function pothead_private.issue_browser_checkout(p_code text,p_prior text) returns boolean
language plpgsql volatile security definer set search_path='' as $$
declare g pothead_private.guest_passes%rowtype;h pothead_private.payment_holds%rowtype;digest_new text;
begin
 if current_setting('transaction_isolation')<>'read committed' or not exists(select 1 from pothead_private.preview_gate where enabled) or not exists(select 1 from pothead_private.commerce_control where singleton and browser_checkout_enabled and checkout_enabled and worker_enabled) then raise exception 'PH_CHECKOUT_DISABLED';end if;
 if p_code is null or p_code !~ '^[a-f0-9]{64}$' or (p_prior is not null and (p_prior !~ '^[a-f0-9]{64}$' or p_prior=p_code)) then raise exception 'PH_INVALID_PASS';end if;
 perform pg_advisory_xact_lock(hashtextextended('pothead-browser-checkout-issue',0));
 digest_new:=encode(sha256(convert_to(p_code,'UTF8')),'hex');
 -- No user-visible capability is returned. Only the server supplies random bytes.
 if exists(select 1 from pothead_private.guest_passes where digest=digest_new) then raise exception 'PH_INVALID_PASS';end if;
 if p_prior is not null then
  select * into g from pothead_private.guest_passes where digest=encode(sha256(convert_to(p_prior,'UTF8')),'hex') for update;
  if not found or g.order_id is not null then raise exception 'PH_INVALID_PASS';end if;
  select * into h from pothead_private.payment_holds where id=g.order_key;
  if found then
   if h.state<>'released' and not(h.state='converted' and exists(select 1 from pothead_private.orders o where o.id=h.converted_order_id and o.status in ('collected','cancelled'))) then raise exception 'PH_EXISTING_ORDER';end if;
  elsif g.expires_at>clock_timestamp() then raise exception 'PH_EXISTING_SESSION';end if;
  if exists(select 1 from pothead_private.drop_waitlist w where w.guest_key=g.order_key and w.withdrawn_at is null and w.expires_at>clock_timestamp()) then raise exception 'PH_EXISTING_SESSION';end if;
 end if;
 -- Preview abuse bound. No Stripe call or inventory reservation from issuance.
 if (select count(*) from pothead_private.guest_passes where browser_issued and created_at>clock_timestamp()-interval '24 hours')>=60 then raise exception 'PH_PASS_LIMIT';end if;
 insert into pothead_private.guest_passes(digest,expires_at,browser_issued,prior_order_key) values(digest_new,clock_timestamp()+interval '24 hours',true,g.order_key);
 return true;
end $$;

create function pothead_private.browser_order_history(p_code text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare g pothead_private.guest_passes%rowtype; result jsonb;
begin
 if not exists(select 1 from pothead_private.preview_gate where enabled) or not exists(select 1 from pothead_private.commerce_control where singleton and browser_history_enabled) then raise exception 'PH_HISTORY_DISABLED';end if;
 if p_code is null or p_code !~ '^[a-f0-9]{64}$' then raise exception 'PH_INVALID_PASS';end if;
 select * into g from pothead_private.guest_passes where digest=encode(sha256(convert_to(p_code,'UTF8')),'hex') and expires_at+interval '7 days'>statement_timestamp() and order_id is null;
 if not found then raise exception 'PH_INVALID_PASS';end if;
 -- Only traverse backward through server-issued successors. Never grant access by order ID, email or phone.
 with recursive lineage as (
  select g.order_key as order_key,g.prior_order_key as prior_order_key,0 as depth,array[g.order_key] as visited
  union all
  select p.order_key,p.prior_order_key,l.depth+1,l.visited||p.order_key
  from lineage l join pothead_private.guest_passes p on p.order_key=l.prior_order_key
  where l.depth<59 and not p.order_key=any(l.visited)
 ), receipts as (
  select o.created_at,o.id,pothead_private.checkout_receipt(h.id)->'receipt' as receipt
  from lineage l join pothead_private.payment_holds h on h.id=l.order_key and h.state='converted'
  join pothead_private.orders o on o.id=h.converted_order_id and o.mode='stripe_test'
  where o.created_at>=statement_timestamp()-interval '30 days'
  order by o.created_at desc,o.id limit 20
 )
 select coalesce(jsonb_agg(receipt order by created_at desc,id),'[]'::jsonb) into result from receipts where receipt is not null and receipt<>'null'::jsonb;
 return jsonb_build_object('receipts',result);
end $$;
create function public.pothead_browser_order_history(p_code text) returns jsonb
language sql stable security invoker set search_path='' as $$ select pothead_private.browser_order_history(p_code); $$;
revoke all on function pothead_private.browser_order_history(text),public.pothead_browser_order_history(text) from public,anon,authenticated,service_role;
grant execute on function pothead_private.browser_order_history(text),public.pothead_browser_order_history(text) to service_role;
commit;
