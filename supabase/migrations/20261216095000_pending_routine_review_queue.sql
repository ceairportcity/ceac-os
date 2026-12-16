-- Check review authority once per distinct pending work item, not once for
-- every routine in the organisation. Keep all dates and the original order.
-- CREATE OR REPLACE retains the existing grants. All reads still use caller RLS.
CREATE OR REPLACE FUNCTION public.my_routine_review_queue()
RETURNS TABLE (
  occurrence_id uuid,
  work_item_id uuid,
  work_ref text,
  work_title text,
  occurred_on date,
  submitted_at timestamptz,
  assignee_name text,
  unit_name text
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path TO ''
AS $function$
  WITH pending AS MATERIALIZED (
    SELECT occurrence.id, occurrence.org_id, occurrence.occurred_on,
           occurrence.created_at, routine.work_item_id
    FROM public.operation_occurrences AS occurrence
    JOIN public.recurring_operations AS routine
      ON routine.id = occurrence.operation_id
     AND routine.org_id = occurrence.org_id
    WHERE (SELECT auth.uid()) IS NOT NULL
      AND occurrence.org_id = (SELECT public.app_org_id())
      AND occurrence.recorded_by IS DISTINCT FROM (SELECT auth.uid())
      AND NOT EXISTS (
        SELECT 1 FROM public.routine_occurrence_reviews AS review
        WHERE review.org_id = occurrence.org_id
          AND review.occurrence_id = occurrence.id
      )
  ), candidates AS MATERIALIZED (
    SELECT DISTINCT org_id, work_item_id FROM pending
  ), permitted AS MATERIALIZED (
    SELECT org_id, work_item_id FROM candidates
    WHERE public.app_can_review_routine_work(work_item_id)
  )
  SELECT occurrence.id, work.id, work.ref, work.title,
         occurrence.occurred_on, occurrence.created_at,
         employee.full_name, department.name
  FROM permitted
  JOIN pending AS occurrence USING (org_id, work_item_id)
  JOIN public.work_items AS work
    ON work.id = occurrence.work_item_id
   AND work.org_id = occurrence.org_id
   AND work.kind = 'routine'
  LEFT JOIN public.profiles AS employee
    ON employee.id = work.assignee_id AND employee.org_id = work.org_id
  LEFT JOIN public.units AS department
    ON department.id = work.unit_id AND department.org_id = work.org_id
  ORDER BY occurrence.created_at ASC, occurrence.id ASC;
$function$;
