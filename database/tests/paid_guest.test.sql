\set ON_ERROR_STOP on
begin;
update pothead_private.commerce_control set checkout_enabled=true,worker_enabled=true;
insert into pothead_private.stock_movements(id,inventory_item_id,kind,quantity_base,purchase_cost_cents,note,actor_user_id) values(gen_random_uuid(),'20000000-0000-4000-8000-000000000002','purchase',2,100,'CI paid guest','00000000-0000-4000-8000-000000000001');
select set_config('pothead.checkout_slot',(select id::text from pothead_private.pickup_slots where drop_id='41000000-0000-4000-8000-000000000001' order by starts_at limit 1),true);
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $$ begin perform set_config('pothead.paid_pass',public.pothead_preview_issue_guest_pass()->>'code',true);perform set_config('pothead.other_pass',public.pothead_preview_issue_guest_pass()->>'code',true);end $$;
reset role;
set local role service_role;
do $$ declare c text:=current_setting('pothead.paid_pass');other text:=current_setting('pothead.other_pass');d uuid:='41000000-0000-4000-8000-000000000001';s uuid:=current_setting('pothead.checkout_slot')::uuid;lines jsonb:='[{"menu_id":"classic","quantity":1,"quoted_price_cents":1000}]';q jsonb;k uuid;begin
 if has_function_privilege('anon','public.pothead_paid_guest_worker(text,text,uuid,uuid,jsonb)','EXECUTE') or has_function_privilege('authenticated','public.pothead_paid_guest_worker(text,text,uuid,uuid,jsonb)','EXECUTE') then raise exception 'paid guest grant leak';end if;
 begin perform public.pothead_paid_guest_worker(repeat('a',64),'catalog',null,null,null);raise exception 'invalid pass accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_PASS' then raise;end if;end;
 if jsonb_array_length(public.pothead_paid_guest_worker(c,'catalog',null,null,null)->'drops')=0 then raise exception 'empty guest catalog';end if;
 q:=public.pothead_paid_guest_worker(c,'reserve',d,s,lines); k:=(q->>'reservationId')::uuid;
 if q<>public.pothead_paid_guest_worker(c,'reserve',d,s,lines) or q<>public.pothead_paid_guest_worker(c,'resume',null,null,null) then raise exception 'guest retry mismatch';end if;
 if (public.pothead_paid_guest_worker(other,'status',null,null,null)->>'reservationId') is not null then raise exception 'other pass sees reservation';end if;
 begin perform public.pothead_paid_guest_worker(c,'reserve',d,s,'[{"menu_id":"classic","quantity":2,"quoted_price_cents":1000}]');raise exception 'second paid cart accepted';exception when raise_exception then if sqlerrm<>'PH_IDEMPOTENCY_CONFLICT' then raise;end if;end;
 if public.pothead_paid_guest_worker(c,'status',null,null,null)->>'reservationId'<>k::text then raise exception 'own pass cannot recover hold';end if;
end $$;
reset role;
set local role anon;
do $$ begin
 begin perform public.pothead_guest_place(current_setting('pothead.paid_pass'),'41000000-0000-4000-8000-000000000001',current_setting('pothead.checkout_slot')::uuid,'[{"menu_id":"classic","quantity":1,"quoted_price_cents":1000}]');raise exception 'paid pass used for demo order';exception when raise_exception then if sqlerrm<>'PH_INVALID_PASS' then raise;end if;end;
end $$;
reset role;
update pothead_private.guest_passes set expires_at=now()-interval '1 second' where digest=encode(sha256(convert_to(current_setting('pothead.paid_pass'),'UTF8')),'hex');
set local role service_role;
do $$ begin
 if public.pothead_paid_guest_worker(current_setting('pothead.paid_pass'),'status',null,null,null)->>'reservationId' is null then raise exception 'receipt recovery window lost';end if;
 begin perform public.pothead_paid_guest_worker(current_setting('pothead.paid_pass'),'reserve','41000000-0000-4000-8000-000000000001',current_setting('pothead.checkout_slot')::uuid,'[{"menu_id":"classic","quantity":1,"quoted_price_cents":1000}]');raise exception 'expired pass accepted new checkout';exception when raise_exception then if sqlerrm<>'PH_INVALID_PASS' then raise;end if;end;
 raise notice 'PH-033E3 PASS: one paid reservation per pass, exact retry, cross-pass denial, demo exclusion and expired receipt recovery';
end $$;
reset role;
rollback;
