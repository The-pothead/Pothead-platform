-- Hosted isolated preview ONLY. Run after schema 023, as project admin.
-- Never commit or print the generated scheduler token.
begin;
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
do $$ declare t text; h text; begin
 if not exists(select 1 from pothead_private.preview_gate where enabled) or not exists(select 1 from pothead_private.commerce_control where singleton and worker_enabled and not edge_webhook_enabled and not edge_scheduler_enabled) then raise exception 'unexpected preview edge state';end if;
 if exists(select 1 from vault.secrets where name='pothead_preview_edge_scheduler') then raise exception 'scheduler secret already exists; inspect without reading';end if;
 t:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
 h:=encode(sha256(convert_to(t,'UTF8')),'hex');
 perform vault.create_secret(t,'pothead_preview_edge_scheduler','Isolated Pothead sandbox scheduler token; never expose');
 update pothead_private.commerce_control set edge_scheduler_digest=h where singleton;
end $$;
create function pothead_private.dispatch_edge(p_probe boolean) returns bigint
language plpgsql volatile security invoker set search_path='' as $$
declare t text;c pothead_private.commerce_control%rowtype;
begin
 select * into c from pothead_private.commerce_control where singleton;
 if not found or not c.worker_enabled or not exists(select 1 from pothead_private.preview_gate where enabled) or (not p_probe and not c.edge_scheduler_enabled) then return null;end if;
 select decrypted_secret into strict t from vault.decrypted_secrets where name='pothead_preview_edge_scheduler';
 if c.edge_scheduler_digest is distinct from encode(sha256(convert_to(t,'UTF8')),'hex') then raise exception 'scheduler token mismatch';end if;
 return net.http_post(url:='https://yozgttytfcfornpsxcie.supabase.co/functions/v1/pothead-commerce-sandbox',headers:=jsonb_build_object('Content-Type','application/json','x-pothead-scheduler-key',t),body:=jsonb_build_object('action',case when p_probe then 'probe' else 'tick' end),timeout_milliseconds:=60000);
end $$;
revoke all on function pothead_private.dispatch_edge(boolean) from public,anon,authenticated,service_role;
do $$ declare jid bigint;begin
 if exists(select 1 from cron.job where jobname='pothead-preview-commerce') then raise exception 'scheduler job already exists';end if;
 jid:=cron.schedule('pothead-preview-commerce','*/5 * * * *','select pothead_private.dispatch_edge(false);');
 perform cron.alter_job(jid,active:=false);
end $$;
commit;
