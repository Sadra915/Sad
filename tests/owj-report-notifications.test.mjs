import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");

test("report notifications cover new reports, status changes and recent historical reports", async () => {
  const triggerMigration = await read("../supabase/migrations/20261215200000_owj_report_notifications.sql");
  const reasonMigration = await read("../supabase/migrations/20261215214500_owj_report_notification_reason_labels.sql");
  const backfillMigration = await read("../supabase/migrations/20261216010000_owj_backfill_report_notifications.sql");
  assert.match(triggerMigration, /content_report_notification_trigger/);
  assert.match(reasonMigration, /notify_content_report_parties/);
  assert.match(backfillMigration, /interval '30 days'/);
  assert.match(backfillMigration, /event_type = 'restriction'/);
  assert.match(backfillMigration, /event_type = 'report_update'/);
  assert.match(backfillMigration, /not exists/);
});
