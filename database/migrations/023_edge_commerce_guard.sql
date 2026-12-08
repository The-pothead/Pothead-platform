-- PH-033F1: dedicated edge webhook/scheduler authorization; both disabled by default.
begin;
alter table pothead_private.commerce_control add column edge_webhook_enabled boolean not null default false, add column edge_scheduler_enabled boolean not null default false, add column edge_scheduler_digest text check(edge_scheduler_digest ~ '^[a-f0-9]{64}$');
alter table pothead_private.commerce_control add constraint edge_scheduler_requires_digest check(not edge_scheduler_enabled or edge_scheduler_digest is not null);
create function pothead_private.edge_authorize(p_action text,p_digest text) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare c pothead_private.commerce_control%rowtype;
begin
 select * into c from pothead_private.commerce_control where singleton;
 if not found or not c.worker_enabled or not exists(select 1 from pothead_private.preview_gate where enabled) then return false;end if;
 if p_action='webhook' then return p_digest is null and c.edge_webhook_enabled;end if;
 if p_digest is null or p_digest !~ '^[a-f0-9]{64}$' or c.edge_scheduler_digest is distinct from p_digest then return false;end if;
 if p_action='probe' then return true;end if;
 if not c.edge_scheduler_enabled then return false;end if;
 if p_action='tick' then return true;end if;
 if p_action='refund' then return c.refund_worker_enabled;end if;
 if p_action='work' then
 return exists(select 1 from pothead_private.payment_jobs j where j.state='queued' and j.due_at<=clock_timestamp() or j.state='running' and j.lease_until<=clock_timestamp())
 or exists(select 1 from pothead_private.payment_holds h where h.state='held' and (h.phase='attached' or h.expires_epoch<=extract(epoch from clock_timestamp())) and not exists(select 1 from pothead_private.payment_jobs j where j.hold_id=h.id and j.state in ('queued','running','review')))
 or (c.refund_worker_enabled and (exists(select 1 from pothead_private.refund_jobs j where j.state='queued' and j.due_at<=clock_timestamp() or j.state='running' and j.lease_until<=clock_timestamp()) or exists(select 1 from pothead_private.refund_requests r where r.state in ('requested','submitting','pending','requires_action') and not exists(select 1 from pothead_private.refund_jobs j where j.request_id=r.id))));
 end if;
 return false;
end $$;
create function public.pothead_edge_authorize(p_action text,p_digest text) returns boolean language sql stable security invoker set search_path='' as $$ select pothead_private.edge_authorize(p_action,p_digest); $$;
revoke all on function pothead_private.edge_authorize(text,text),public.pothead_edge_authorize(text,text) from public,anon,authenticated,service_role;
grant execute on function pothead_private.edge_authorize(text,text),public.pothead_edge_authorize(text,text) to service_role;
commit;
