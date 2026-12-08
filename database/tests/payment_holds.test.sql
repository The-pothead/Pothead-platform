\set ON_ERROR_STOP on
begin;
do $$
declare d uuid:='41000000-0000-4000-8000-000000000001'; d2 uuid:='41000000-0000-4000-8000-000000000002'; s uuid; s2 uuid; k uuid:=gen_random_uuid(); k2 uuid:=gen_random_uuid(); k3 uuid:=gen_random_uuid(); p uuid:='20000000-0000-4000-8000-000000000002'; c jsonb:='[{"menu_id":"classic","quantity":1,"quoted_price_cents":1000}]'; q jsonb; n bigint; b record;
begin
 if has_function_privilege('anon','pothead_private.reserve_test_payment(uuid,uuid,uuid,jsonb)','EXECUTE') or has_function_privilege('authenticated','pothead_private.payment_attach_session(uuid,text)','EXECUTE') or has_function_privilege('service_role','pothead_private.payment_release_unsent(uuid)','EXECUTE') or has_table_privilege('authenticated','pothead_private.payment_holds','SELECT') then raise exception 'payment primitive exposed'; end if;
 select id into s from pothead_private.pickup_slots where drop_id=d order by starts_at limit 1;
 select id into s2 from pothead_private.pickup_slots where drop_id=d2 order by starts_at limit 1;
 -- PH-026 consumed the single package; seed new stock only inside rollback.
 insert into pothead_private.stock_movements(id,inventory_item_id,kind,quantity_base,purchase_cost_cents,note,actor_user_id) values(gen_random_uuid(),p,'purchase',1,50,'CI hold test','00000000-0000-4000-8000-000000000001');
 select count(*) into n from pothead_private.orders;
 q:=pothead_private.reserve_test_payment(d,s,k,c);
 if q->>'state'<>'held' or (q->>'subtotalCents')::int<>1000 or q<>pothead_private.reserve_test_payment(d,s,k,c) or (q->>'expiresAt')::bigint-(q->>'createdAt')::bigint<>2100 then raise exception 'hold quote/retry mismatch'; end if;
 if (select count(*) from pothead_private.orders)<>n then raise exception 'hold created order'; end if;
 select * into b from pothead_private.stock_balance(p);
 if b.on_hand<>1 or b.reserved<>1 then raise exception 'hold stock mismatch'; end if;
 if pothead_private.held_capacity(d,s,'classic')<>1 then raise exception 'hold capacity mismatch'; end if;
 begin perform pothead_private.reserve_test_payment(d2,s2,k2,c); raise exception 'shared hold oversold'; exception when raise_exception then if sqlerrm<>'PH_STOCK_SHORTAGE' then raise; end if; end;
 begin perform pothead_private.place_demo_order(d2,s2,gen_random_uuid(),c); raise exception 'demo oversold hold'; exception when raise_exception then if sqlerrm<>'PH_STOCK_SHORTAGE' then raise; end if; end;
 begin perform pothead_private.payment_release_unsent(k); raise exception 'premature release'; exception when raise_exception then if sqlerrm<>'PH_PAYMENT_REVIEW' then raise; end if; end;
 -- Test an expired never-sent hold without real waiting.
 update pothead_private.payment_holds set created_epoch=created_epoch-2200,expires_epoch=expires_epoch-2200 where id=k;
 q:=pothead_private.payment_release_unsent(k);
 if q->>'state'<>'released' or q<>pothead_private.payment_release_unsent(k) then raise exception 'release retry mismatch'; end if;
 select * into b from pothead_private.stock_balance(p);
 if b.reserved<>0 or b.on_hand<>1 then raise exception 'release mismatch'; end if;
 q:=pothead_private.reserve_test_payment(d2,s2,k2,c);
 perform pothead_private.payment_begin_create(k2);
 update pothead_private.payment_holds set created_epoch=created_epoch-2200,expires_epoch=expires_epoch-2200 where id=k2;
 begin perform pothead_private.payment_release_unsent(k2); raise exception 'uncertain session released'; exception when raise_exception then if sqlerrm<>'PH_PAYMENT_REVIEW' then raise; end if; end;
 perform pothead_private.payment_attach_session(k2,'cs_test_fixture');
 begin perform pothead_private.payment_release_unsent(k2); raise exception 'attached session released'; exception when raise_exception then if sqlerrm<>'PH_PAYMENT_REVIEW' then raise; end if; end;
 begin perform pothead_private.payment_attach_session(k2,'cs_live_fixture'); raise exception 'live session attached'; exception when raise_exception then if sqlerrm<>'PH_PAYMENT_REVIEW' then raise; end if; end;
 begin perform pothead_private.reserve_test_payment(d2,s2,k3,c); raise exception 'expired uncertain hold not counted'; exception when raise_exception then if sqlerrm<>'PH_STOCK_SHORTAGE' then raise; end if; end;
 if (select count(*) from pothead_private.orders)<>n then raise exception 'unexpected confirmed order'; end if;
 raise notice 'PH-031A PASS: private immutable holds, shared stock and capacity, exact retry, unsent expiry, uncertain and attached holds retained, no confirmed order';
end $$;
rollback;
