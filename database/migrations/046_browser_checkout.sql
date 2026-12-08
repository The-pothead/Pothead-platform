-- PH-050 UX priority: automatically issued browser capability, preview only.
begin;
alter table pothead_private.commerce_control add column browser_checkout_enabled boolean not null default false;
alter table pothead_private.guest_passes add column browser_issued boolean not null default false;
create index guest_passes_browser_issued_at on pothead_private.guest_passes(created_at) where browser_issued;
create function pothead_private.issue_browser_checkout(p_code text,p_prior text) returns boolean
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
 insert into pothead_private.guest_passes(digest,expires_at,browser_issued) values(digest_new,clock_timestamp()+interval '24 hours',true);
 return true;
end $$;
create function public.pothead_issue_browser_checkout(p_code text,p_prior text) returns boolean language sql volatile security invoker set search_path='' as $$ select pothead_private.issue_browser_checkout(p_code,p_prior); $$;
revoke all on function pothead_private.issue_browser_checkout(text,text),public.pothead_issue_browser_checkout(text,text) from public,anon,authenticated,service_role;
grant execute on function pothead_private.issue_browser_checkout(text,text),public.pothead_issue_browser_checkout(text,text) to service_role;
-- Browser-issued capabilities cannot be used for the legacy public demo order path.
create or replace function pothead_private.require_guest_pass(p_code text) returns text
language plpgsql stable security invoker set search_path='' as $$
declare h text;
begin
 if not exists(select 1 from pothead_private.preview_gate where enabled) then raise exception 'PH_PREVIEW_DISABLED';end if;
 if p_code is null or p_code !~ '^[a-f0-9]{64}$' then raise exception 'PH_INVALID_PASS';end if;
 h:=encode(sha256(convert_to(p_code,'UTF8')),'hex');
 if not exists(select 1 from pothead_private.guest_passes where digest=h and expires_at>clock_timestamp() and not browser_issued) then raise exception 'PH_INVALID_PASS';end if;
 return h;
end $$;
commit;
