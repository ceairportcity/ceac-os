import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mergeWorkReviewQueues } from "../src/lib/workReviewQueues.js";

const source = (path) => readFileSync(path,"utf8");

test("staff Work includes only their assigned, unit-visible recurring responsibilities", () => {
  const staff = source("src/components/AssignedRoutineOccurrences.jsx");
  const parent = source("src/screens/Work.jsx");
  assert.match(parent, /\(mode === "all" \|\| mode === "assigned"\) && !loading && !loadError && <AssignedRoutineOccurrences/);
  assert.match(staff, /\.eq\("assignee_id", me\.id\)/);
  assert.match(staff, /\.eq\("kind", "routine"\)/);
  assert.match(staff, /\.eq\("visibility", "unit"\)/);
  assert.match(staff, /\.in\("work_item_id", templates\.map/);
  assert.match(staff, /readRoutineSchedulePreview\(supabase/);
  assert.match(staff, /item\.state==="unrecorded_past"/);
  assert.match(staff, /onOpen\?\.\(item\.routine\.work_item_id,item\.date\)/);
  assert.match(staff, /item\.state === "skipped"/);
  assert.match(staff, /Skipped with authorised reason/);
  assert.doesNotMatch(staff, /\.insert\(|\.update\(|\.delete\(|\.rpc\(/);
});

test("existing routine completion remains on the accountable official work record", () => {
  const detail = source("src/screens/Item.jsx");
  const planner = source("src/lib/organisationRoutineSchedule.js");
  assert.match(detail, /record_routine_occurrence/);
  assert.match(detail, /change_routine_schedule/);
  assert.match(detail, /set_routine_paused/);
  assert.match(planner, /unrecorded_past/);
  assert.doesNotMatch(planner, /status:"completed"|state:"completed"/);
});

test("P4 assigned/Manager recurring work rejects incomplete provider pages and avoids stale cross-user schedule exposure",()=>{
  const assigned=source("src/components/AssignedRoutineOccurrences.jsx");
  const manager=source("src/components/ManagerRoutineOccurrences.jsx");
  for(const view of [assigned,manager]){
    assert.match(view,/count:"exact"/);
    assert.match(view,/typeof \w+\.count!=="number"|typeof operationCount!=="number"/);
    assert.match(view,/verifiedIdentity===identity/);
    assert.match(view,/setVerifiedIdentity\(""\)/);
    assert.match(view,/document\.addEventListener\("visibilitychange",refresh\)/);
    assert.match(view,/window\.setInterval\(refresh,60000\)/);
    assert.match(view,/window\.clearInterval\(timer\)/);
  }
  assert.match(assigned,/source\.count!==source\.data\.length/);
  assert.match(assigned,/result\.count!==result\.data\.length/);
  const reader=source("src/lib/readRoutineSchedulePreview.js");
  assert.match(reader,/count:"exact"/);
  assert.match(reader,/expected!==result\.count/);
  assert.match(reader,/batchRows\.length<expected/);
  assert.doesNotMatch(assigned,/catch \{ return \[\]; \}/);
  assert.match(manager,/operationCount!==operations\.length/);
  assert.match(manager,/openItem\?\.\(item\.operation\.work_item_id,item\.date\)/);
  assert.match(manager,/Skipped with authorised reason/);
  assert.doesNotMatch(manager,/series\.filter\(\(operation\)=>!operation\.paused_at\)/);
  for (const view of [assigned,manager]) assert.match(view,/readRoutineSchedulePreview\(supabase/);
  assert.match(manager,/const items = !ready \? \[\] :/);
  assert.doesNotMatch(manager,/catch \{\s*return \[\];\s*\}/);
});

test("P4 confirmed schedule reads refresh when the person or organisation changes even if unit assignments do not",()=>{
  const assigned=source("src/components/AssignedRoutineOccurrences.jsx");
  const manager=source("src/components/ManagerRoutineOccurrences.jsx");
  assert.match(assigned,/\[me\.id,me\.org_id,today\]/);
  assert.match(manager,/\[unitKey, today, me\.id, me\.org_id\]/);
});


test("staff sends a completed routine date to the responsible human reviewer, not the master task flow", () => {
  const item=source("src/screens/Item.jsx");
  const progress=source("src/components/RoutineDateProgress.jsx");
  const manager=source("src/screens/ManagerWork.jsx");
  const migration=source("supabase/migrations/20261204075200_routine_review_queue.sql");
  assert.match(progress,/Send completed date for review/);
  assert.match(progress,/does not send a completed routine for review/);
  assert.match(item,/Send completed routine for review/);
  assert.match(item,/record_routine_occurrence/);
  assert.match(item,/Send this date for review/);
  assert.match(manager,/supabase\.rpc\("my_routine_review_queue"\)/);
  assert.match(manager,/pendingReviews\.map\(row=>/);
  assert.match(manager,/openItem\(row\.work_item_id, row\.routine_date \|\| undefined\)/);
  assert.match(migration,/SECURITY INVOKER/);
  assert.match(migration,/public\.app_can_review_routine_work\(work\.id\)/);
  assert.match(migration,/occurrence\.recorded_by IS DISTINCT FROM auth\.uid\(\)/);
  assert.match(migration,/NOT EXISTS \([\s\S]*?public\.routine_occurrence_reviews/);
  assert.match(migration,/REVOKE ALL ON FUNCTION public\.my_routine_review_queue\(\) FROM PUBLIC, anon/);
  assert.match(migration,/GRANT EXECUTE ON FUNCTION public\.my_routine_review_queue\(\) TO authenticated/);
  assert.doesNotMatch(migration,/SECURITY DEFINER/);
});


test("Manager, HR and Executive use the same real-authority routine review queue", () => {
  for (const path of ["src/screens/ManagerWork.jsx","src/screens/AdminWork.jsx","src/screens/ExecutiveWork.jsx"]) {
    const screen=source(path);
    assert.match(screen,/supabase\.rpc\("my_routine_review_queue"\)/);
    assert.match(screen,/mergeWorkReviewQueues\(/);
    assert.match(screen,/row\.routine_date \|\| undefined/);
    assert.match(screen,/For review/);
  }
  const reviews=mergeWorkReviewQueues(
    [{action_kind:"review_required",submission_id:"task1",action_at:"2026-12-03T08:00:00Z"}],
    [{occurrence_id:"date1",work_item_id:"routine1",work_title:"Report",occurred_on:"2026-12-02",submitted_at:"2026-12-02T18:00:00Z"}]
  );
  assert.deepEqual(reviews.map(row=>row.submission_id),["date1","task1"]);
  assert.equal(reviews[0].routine_date,"2026-12-02");
});

test("routine queue checks distinct pending work under the existing caller's authority", () => {
  const migration = source("supabase/migrations/20261216095000_pending_routine_review_queue.sql");
  assert.match(migration, /SECURITY INVOKER/);
  assert.doesNotMatch(migration, /SECURITY DEFINER|GRANT EXECUTE/);
  assert.match(migration, /recorded_by IS DISTINCT FROM \(SELECT auth.uid\(\)\)/);
  assert.match(migration, /NOT EXISTS[\s\S]+review.occurrence_id = occurrence.id/);
  assert.match(migration, /SELECT DISTINCT org_id, work_item_id FROM pending/);
  assert.match(migration, /FROM candidates\s+WHERE public\.app_can_review_routine_work\(work_item_id\)/);
  assert.match(migration, /JOIN pending AS occurrence USING \(org_id, work_item_id\)/);
  assert.match(migration, /ORDER BY occurrence.created_at ASC, occurrence.id ASC/);
});
