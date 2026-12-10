#!/usr/bin/env bash
set -euo pipefail
# Never accept a remote URL. CI fixture password is disposable, not a production secret.
export PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres PGPASSWORD=pothead-ci-only
unset PGDATABASE PGSERVICE PGSERVICEFILE PGOPTIONS
case "${GITHUB_ACTIONS:-}" in true) ;; *) echo 'Use a disposable GitHub Actions service database only.' >&2; exit 1;; esac
psql -X -d postgres -v ON_ERROR_STOP=1 -f database/tests/bootstrap_ci.sql
createdb ph012_fresh
psql -X -d ph012_fresh -v ON_ERROR_STOP=1 -c 'create schema auth; create table auth.users(id uuid primary key);'
psql -X -d ph012_fresh -v ON_ERROR_STOP=1 -f database/migrations/001_initial.sql
psql -X -d ph012_fresh -v ON_ERROR_STOP=1 -f database/tests/schema.test.sql
pg_dump --format=custom --file=/tmp/ph012.dump ph012_fresh
createdb ph012_restore
pg_restore --exit-on-error --dbname=ph012_restore /tmp/ph012.dump
psql -X -d ph012_restore -v ON_ERROR_STOP=1 -f database/tests/schema.test.sql
createdb ph012_reapply
psql -X -d ph012_reapply -v ON_ERROR_STOP=1 -c 'create schema auth; create table auth.users(id uuid primary key);'
psql -X -d ph012_reapply -v ON_ERROR_STOP=1 -f database/migrations/001_initial.sql
psql -X -d ph012_reapply -v ON_ERROR_STOP=1 -f database/tests/schema.test.sql
echo 'PH-012: fresh apply, dump/restore, independent reapply all passed.'

# Verify owner authorization in a separate disposable database.
createdb ph013_auth
psql -X -d ph013_auth -v ON_ERROR_STOP=1 -c 'create schema auth; create table auth.users(id uuid primary key);'
psql -X -d ph013_auth -v ON_ERROR_STOP=1 -f database/tests/auth_stub_ci.sql
psql -X -d ph013_auth -v ON_ERROR_STOP=1 -f database/migrations/001_initial.sql
psql -X -d ph013_auth -v ON_ERROR_STOP=1 -f database/migrations/002_owner_auth.sql
psql -X -d ph013_auth -v ON_ERROR_STOP=1 -f database/tests/owner_auth.test.sql
echo 'PH-013: disposable authorization checks passed.'

# PH-014 candidate, isolated fixtures and two-client concurrency checks.
createdb ph014_orders
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -c 'create schema auth; create table auth.users(id uuid primary key);'
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/auth_stub_ci.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/001_initial.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/002_owner_auth.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/003_demo_ordering.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/order_fixtures_ci.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/demo_order.test.sql
bash database/tests/order_race_ci.sh

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/004_preview_operations.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/preview_operations.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/005_guest_test_pass.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/guest_pass.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/006_drop_management.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/drop_management.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/007_recipe_versions.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/recipe_versions.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/008_stock_ledger.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/stock_ledger.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/009_order_stock.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/order_stock.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/010_kitchen_snapshot.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/kitchen_snapshot.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/011_finance_preview.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/finance_preview.test.sql

# Cross-module lifecycle and shared-stock race: last, because fixtures commit.
bash database/tests/operations_race_ci.sh

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/012_payment_holds.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/payment_holds.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/013_payment_reconciliation.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/payment_reconciliation.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/014_payment_jobs.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/payment_jobs.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/015_refund_ledger.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/refund_ledger.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/016_owner_payments.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/owner_payments.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/017_commerce_worker.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/commerce_worker.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/018_owner_checkout.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/owner_checkout.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/019_refund_worker.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/refund_worker.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/020_checkout_receipt.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/checkout_receipt.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/021_refund_receipt.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/refund_receipt.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/022_paid_guest.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/paid_guest.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/023_edge_commerce_guard.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/edge_commerce_guard.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/024_unknown_creation_scan.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/unknown_creation_scan.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/025_external_audit_queue.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/external_audit_queue.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/026_external_audit_integration.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/external_audit_queue.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/027_refund_preflight.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/refund_preflight.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/028_legacy_review_evidence.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/legacy_review_evidence.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/029_notification_intents.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/notification_intents.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/030_notification_rehearsal.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/notification_rehearsal.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/031_notification_reminder_rehearsal.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/notification_reminders.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/032_checkout_contacts.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/033_pickup_contact_report.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/checkout_contacts.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/034_notification_test_outbox.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/notification_test_outbox.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/035_notification_scheduler_gate.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/notification_scheduler_gate.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/036_notification_provider_events.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/notification_provider_events.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/037_notification_bounce_simulator.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/notification_bounce_simulator.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/038_sms_order_consent.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/sms_order_consent.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/039_sms_order_withdrawal.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/sms_order_withdrawal.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/040_sms_rehearsal.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/sms_rehearsal.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/041_sms_scheduler_gate.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/042_drop_waitlist.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/drop_waitlist.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/043_waitlist_availability_rehearsal.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/waitlist_rehearsal.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/044_waitlist_test_delivery.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/waitlist_test_delivery.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/045_vehicle_pickup.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/vehicle_pickup.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/046_browser_checkout.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/browser_checkout.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/047_browser_order_history.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/browser_order_history.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/048_receipt_recovery_rehearsal.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/receipt_recovery.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/049_permanent_checkout_origin.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/permanent_checkout_origin.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/050_menu_v2_drafts.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_drafts.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/051_menu_v2_drop_snapshots.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_drop_snapshots.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/052_menu_v2_stock_rehearsal.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_stock_rehearsal.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/053_menu_v2_owner_stock.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_owner_stock.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/054_menu_v2_reservation_rehearsal.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_reservation_rehearsal.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/055_menu_v2_rehearsal_transport.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_rehearsal_transport.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/056_menu_v2_payment_quotes.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_payment_quotes.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/057_menu_v2_payment_outcomes.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_payment_outcomes.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/058_menu_v2_payment_worker.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_payment_worker.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/059_menu_v2_payment_recovery_view.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_payment_recovery_view.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/060_menu_v2_kitchen_queue.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_kitchen_queue.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/061_menu_v2_receipt_finance.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_receipt_finance.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/062_menu_v2_fulfillment.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/063_menu_v2_fulfillment_queue.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_fulfillment.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/064_menu_v2_customer_sessions.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_customer_sessions.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/065_menu_v2_customer_publication.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_customer_publication.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/066_menu_v2_customer_reservations.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_customer_reservations.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/067_menu_v2_customer_payment.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_customer_payment.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/068_menu_v2_customer_payment_worker.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_customer_payment_worker.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/069_menu_v2_customer_payment_recovery.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_customer_payment_recovery.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/070_menu_v2_customer_checkout_worker.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_customer_checkout_worker.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/071_menu_v2_customer_pickup_details.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_customer_pickup_details.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/072_menu_v2_customer_publication_owner.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_customer_publication_owner.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/073_menu_v2_customer_owner_reports.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_customer_owner_reports.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/074_menu_v2_customer_fulfillment.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_customer_fulfillment.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/075_menu_v2_customer_refund_approval.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_customer_refund_approval.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/076_menu_v2_customer_refund_execution.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_customer_refund_execution.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/077_menu_v2_customer_receipt_access.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_customer_receipt_access.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/078_menu_v2_customer_tax_policy.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_customer_tax_policy.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/079_menu_v2_customer_exceptions.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_customer_exceptions.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/080_brand_content.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/brand_content.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/081_menu_v2_experiments.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_experiments.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/082_menu_v2_discovery.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_discovery.test.sql

psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/083_menu_v2_experiment_archive.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/084_menu_v2_recovery_priority.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_recovery_priority.test.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_customer_outage.test.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/085_menu_v2_recovery_health.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_recovery_health.test.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_customer_backlog.test.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_customer_distinct_recovery.test.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/086_menu_v2_recovery_heartbeat.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_recovery_heartbeat.test.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/087_menu_v2_monitor_snapshot.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_monitor_snapshot.test.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/migrations/088_menu_v2_checkout_abuse.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_checkout_abuse.test.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_scheduler_batch_compat.test.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_scheduler_install.test.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/legacy_scheduler_candidate.test.sql
psql -X -d ph014_orders -v ON_ERROR_STOP=1 -f database/tests/menu_v2_experiment_archive.test.sql

# Persistent final race fixtures must run after every rollback-only suite.
bash database/tests/commerce_race_ci.sh
bash database/tests/menu_v2_stock_race_ci.sh
bash database/tests/menu_v2_customer_race_ci.sh

bash database/tests/menu_v2_checkout_abuse_race_ci.sh
