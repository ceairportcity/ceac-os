-- Expose only accountable, unreviewed dated routine occurrences to the
-- authorised human reviewers. Routine masters remain active and never enter
-- the one-time task approval state.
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
  SELECT
    occurrence.id,
    work.id,
    work.ref,
    work.title,
    occurrence.occurred_on,
    occurrence.created_at,
    employee.full_name,
    department.name
  FROM public.operation_occurrences AS occurrence
  JOIN public.recurring_operations AS routine
    ON routine.id = occurrence.operation_id
    AND routine.org_id = occurrence.org_id
  JOIN public.work_items AS work
    ON work.id = routine.work_item_id
    AND work.org_id = occurrence.org_id
    AND work.kind = 'routine'
  LEFT JOIN public.profiles AS employee
    ON employee.id = work.assignee_id AND employee.org_id = work.org_id
  LEFT JOIN public.units AS department
    ON department.id = work.unit_id AND department.org_id = work.org_id
  WHERE auth.uid() IS NOT NULL
    AND occurrence.org_id = public.app_org_id()
    AND occurrence.recorded_by IS DISTINCT FROM auth.uid()
    AND public.app_can_review_routine_work(work.id)
    AND NOT EXISTS (
      SELECT 1 FROM public.routine_occurrence_reviews AS review
      WHERE review.org_id = occurrence.org_id
        AND review.occurrence_id = occurrence.id
    )
  ORDER BY occurrence.created_at ASC, occurrence.id ASC;
$function$;

REVOKE ALL ON FUNCTION public.my_routine_review_queue() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_routine_review_queue() TO authenticated;
