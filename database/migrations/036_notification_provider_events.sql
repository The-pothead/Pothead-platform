-- PH-040F1: append-only signed provider event evidence; never changes orders or sends mail.
begin;
alter table pothead_private.commerce_control add column notification_webhook_enabled boolean not null default false;
create table pothead_private.notification_provider_events(
 event_id text primary key check(event_id ~ '^msg_[A-Za-z0-9_-]{1,180}$'),
 provider_id uuid not null,
 kind text not null check(kind in ('email.sent','email.delivered','email.delivery_delayed','email.bounced','email.failed','email.suppressed','email.complained')),
 occurred_at timestamptz not null,
 received_at timestamptz not null default clock_timestamp()
);
create index notification_provider_events_provider on pothead_private.notification_provider_events(provider_id,occurred_at);
alter table pothead_private.notification_provider_events enable row level security;
revoke all on pothead_private.notification_provider_events from public,anon,authenticated,service_role;
create function pothead_private.record_notification_provider_event(p_event text,p_provider uuid,p_kind text,p_occurred timestamptz) returns text
language plpgsql volatile security definer set search_path='' as $$
declare prior pothead_private.notification_provider_events%rowtype;
begin
 if not exists(select 1 from pothead_private.preview_gate where enabled) or not exists(select 1 from pothead_private.commerce_control where singleton and notification_webhook_enabled) then raise exception 'PH_NOTIFICATION_WEBHOOK_DISABLED';end if;
 if p_event is null or p_event !~ '^msg_[A-Za-z0-9_-]{1,180}$' or p_provider is null or p_kind is null or p_kind not in ('email.sent','email.delivered','email.delivery_delayed','email.bounced','email.failed','email.suppressed','email.complained') or p_occurred is null or p_occurred>clock_timestamp()+interval '5 minutes' then raise exception 'PH_INVALID_PROVIDER_EVENT';end if;
 -- Retain early signed simulator evidence even if provider acceptance has not yet been attached.
 -- It is visible in the report only after exact provider UUID correlation.
 insert into pothead_private.notification_provider_events(event_id,provider_id,kind,occurred_at) values(p_event,p_provider,p_kind,p_occurred) on conflict do nothing;
 if found then return 'recorded';end if;
 select * into prior from pothead_private.notification_provider_events where event_id=p_event;
 if prior.provider_id is distinct from p_provider or prior.kind is distinct from p_kind or prior.occurred_at is distinct from p_occurred then raise exception 'PH_PROVIDER_EVENT_CONFLICT';end if;
 return 'duplicate';
end $$;
create function public.pothead_record_notification_provider_event(p_event text,p_provider uuid,p_kind text,p_occurred timestamptz) returns text
language sql volatile security invoker set search_path='' as $$ select pothead_private.record_notification_provider_event(p_event,p_provider,p_kind,p_occurred); $$;
revoke all on function pothead_private.record_notification_provider_event(text,uuid,text,timestamptz),public.pothead_record_notification_provider_event(text,uuid,text,timestamptz) from public,anon,authenticated,service_role;
grant execute on function pothead_private.record_notification_provider_event(text,uuid,text,timestamptz),public.pothead_record_notification_provider_event(text,uuid,text,timestamptz) to service_role;
create function pothead_private.preview_notifications(p_drop uuid,p_offset integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 perform pothead_private.preview_require_owner();
 if p_drop is null or not exists(select 1 from pothead_private.drops where id=p_drop) or p_offset is null or p_offset not between 0 and 1000000 then raise exception 'PH_INVALID_NOTIFICATION_FILTER';end if;
 with scope as materialized (
 select i.id,i.order_id,i.kind,i.created_at,r.state as rehearsal,b.state as submission,b.attempts,b.result_code,b.provider_id,b.first_submit_at,
 case when b.state='accepted' then
   case when coalesce(e.failed,false) and coalesce(e.delivered,false) then 'review'
   when coalesce(e.failed,false) then 'failed'
   when coalesce(e.delivered,false) then 'delivered'
   when coalesce(e.delayed,false) then 'delayed'
   when coalesce(e.sent,false) then 'sent'
   else 'accepted' end
 when b.state is not null then b.state
 when c.email is distinct from 'delivered@resend.dev' then 'not_allowlisted'
 else 'awaiting_submission' end as delivery,
 e.last_event_at
 from pothead_private.notification_intents i join pothead_private.orders o on o.id=i.order_id and o.drop_id=p_drop
 left join pothead_private.payment_holds h on h.converted_order_id=o.id
 left join pothead_private.checkout_contacts c on c.hold_id=h.id
 left join pothead_private.notification_rehearsal_jobs r on r.intent_id=i.id
 left join pothead_private.notification_test_outbox b on b.intent_id=i.id
 left join lateral(select bool_or(kind='email.delivered') as delivered,bool_or(kind in ('email.bounced','email.failed','email.suppressed','email.complained')) as failed,bool_or(kind='email.delivery_delayed') as delayed,bool_or(kind='email.sent') as sent,max(occurred_at) as last_event_at from pothead_private.notification_provider_events where provider_id=b.provider_id)e on true
 ), page as (select * from scope order by created_at desc,id limit 50 offset p_offset)
 select jsonb_build_object('total',(select count(*) from scope),'counts',(select coalesce(jsonb_object_agg(delivery,n),'{}'::jsonb) from (select delivery,count(*) n from scope group by delivery)x),'rows',(select coalesce(jsonb_agg(to_jsonb(p) order by created_at desc,id),'[]'::jsonb) from page p)) into result;
 return result;
end $$;
create function public.pothead_preview_notifications(p_drop uuid,p_offset integer) returns jsonb language sql stable security invoker set search_path='' as $$ select pothead_private.preview_notifications(p_drop,p_offset); $$;
revoke all on function pothead_private.preview_notifications(uuid,integer),public.pothead_preview_notifications(uuid,integer) from public,anon,authenticated,service_role;
grant execute on function pothead_private.preview_notifications(uuid,integer),public.pothead_preview_notifications(uuid,integer) to authenticated;
commit;
