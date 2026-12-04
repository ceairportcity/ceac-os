// One approval list across task submissions and dated recurring work.
// The database has already applied per-actor reviewer authority and RLS;
// this pure adapter never manufactures review permission.
export function mergeWorkReviewQueues(taskRows = [], routineRows = []) {
  return [
    ...taskRows.filter(row => row.action_kind === "review_required"),
    ...routineRows.map(row => ({
      action_kind: "routine_review_required",
      submission_id: row.occurrence_id,
      work_item_id: row.work_item_id,
      work_title: row.work_title,
      assignee_name: row.assignee_name,
      unit_name: row.unit_name,
      action_at: row.submitted_at,
      routine_date: row.occurred_on,
    })),
  ].sort((left, right) => new Date(left.action_at) - new Date(right.action_at));
}
