import { Button } from "../experience-v2/components";
import { workTimeout } from "../lib/workspaceFeedback";
import { useEditorPosition } from "../lib/useEditorPosition";
import WorkOversightWorkspace from "../components/WorkOversight";
import { useEffect, useMemo, useRef, useState } from "react";
import ManagerRoutineOccurrences from "../components/ManagerRoutineOccurrences";
import { supabase } from "../lib/supabase";
import { mergeWorkReviewQueues } from "../lib/workReviewQueues";
import SelfWorkComposer from "../components/SelfWorkComposer";
import WorkRegisterLayout from "../components/WorkRegisterInspector";
import ResponsibilityRegister from "../components/ResponsibilityRegister";
import { ProductNotice, LoadingState } from "../components/bits";
import { humanError } from "../lib/productLanguage";
import {
  WorkEmpty,
  WorkFootnote,
  WorkGroup,
  WorkPageHeader,
  WorkReviewRow,
  WorkTabs,
} from "../experience-v2/work-family/WorkFamilyV2";

const COMPLETE = new Set(["completed", "self_certified", "cancelled"]);

export default function ManagerWork({ me, openItem, goAssign, openWeeklyPlan }) {
  const [view, setView] = useState("mine");
  const [addingMyWork, setAddingMyWork] = useEditorPosition(me, "manager-own-work", false);
  const [selectedWorkId, setSelectedWorkId] = useState(null);
  const [mine, setMine] = useState([]);
  const [given, setGiven] = useState([]);
  const [team, setTeam] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [routineReviews, setRoutineReviews] = useState([]);
  const [routineIssue, setRoutineIssue] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const readGeneration = useRef(0);
  const [loadedScope, setLoadedScope] = useState("");
  const managedUnitIds = (me.memberships || []).filter(member => member.role === "manager")
    .map(member => member.unit_id).filter(Boolean).sort();
  const actorScope = [me.org_id, me.id, me.unit_id, managedUnitIds.join(",")].join(":");
  const scopedLoading = loading || loadedScope !== actorScope;

  useEffect(() => {
    const request = ++readGeneration.current;
    setSelectedWorkId(null);
    void load(request, actorScope);
    return () => { readGeneration.current += 1; };
  }, [actorScope]);

  async function load(request = ++readGeneration.current, requestedScope = actorScope) {
    setLoadedScope("");
    setLoading(true);
    setRoutineIssue(false);
    setRetrying(false);
    setError(null);
    setMine([]); setGiven([]); setTeam([]); setReviews([]); setRoutineReviews([]);
    try {
      const [mineResult, givenResult, teamResult, reviewResult, routineReviewResult] = await Promise.all([
        supabase.from("work_items")
          .select("id,ref,title,kind,status,origin,project_id,due_at,created_at,assigned_by,assignee_id,projects(name),profiles!work_items_assignee_id_fkey(full_name)")
          .eq("org_id", me.org_id).eq("assignee_id", me.id).order("created_at", { ascending: false }),
        supabase.from("work_items")
          .select("id,ref,title,kind,status,origin,project_id,due_at,created_at,assigned_by,assignee_id,projects(name),profiles!work_items_assignee_id_fkey(full_name)")
          .eq("org_id", me.org_id).eq("assigned_by", me.id).neq("assignee_id", me.id).order("created_at", { ascending: false }),
        managedUnitIds.length ? supabase.from("work_items")
          .select("id,ref,title,kind,status,origin,project_id,due_at,created_at,assigned_by,assignee_id,projects(name),profiles!work_items_assignee_id_fkey(full_name)")
          .eq("org_id", me.org_id).in("unit_id", managedUnitIds).neq("assignee_id", me.id).order("created_at", { ascending: false })
          : Promise.resolve({ data: [], error: null }),
        supabase.rpc("my_work_attention_queue"),
        // A recurring routine is reviewed per recorded date, not by closing
        // the parent work item. The RPC checks the real per-item reviewer route.
        supabase.rpc("my_routine_review_queue"),
      ]);
      const failed = [
        ["Your work", mineResult], ["Assigned work", givenResult], ["Team work", teamResult],
        ["Work reviews", reviewResult],
      ].find(([, result]) => result.error);
      if (failed) {
        const [section, result] = failed;
        if (!workTimeout(result.error)) throw result.error;
        if (request === readGeneration.current) setError(section + " took too long to load. Try again.");
        return;
      }
      if (request !== readGeneration.current) return;
      setMine(mineResult.data || []);
      setGiven(givenResult.data || []);
      setTeam(teamResult.data || []);
      setReviews((reviewResult.data || [])
        .filter((row) => row.action_kind === "review_required")
        .sort((left, right) => new Date(left.action_at) - new Date(right.action_at)));
      if (routineReviewResult.error && !workTimeout(routineReviewResult.error)) throw routineReviewResult.error;
      setRoutineIssue(Boolean(routineReviewResult.error));
      setRoutineReviews(routineReviewResult.error ? [] : routineReviewResult.data || []);
    } catch (err) {
      if (request === readGeneration.current)
        setError(workTimeout(err) ? "Work took too long to load. Try again." : humanError(err, "Manager work could not be loaded."));
    } finally {
      if (request === readGeneration.current) {
        setLoadedScope(requestedScope);
        setLoading(false);
      }
    }
  }


  async function retryRoutineReviews() {
    const request = readGeneration.current;
    setRetrying(true);
    try {
      const { data, error: failure } = await supabase.rpc("my_routine_review_queue");
      if (request !== readGeneration.current) return;
      if (failure) throw failure;
      setRoutineReviews(data || []);
      setRoutineIssue(false);
    } catch (failure) {
      if (request === readGeneration.current && !workTimeout(failure))
        setError(humanError(failure, "Routine reviews could not be loaded."));
    } finally {
      if (request === readGeneration.current) setRetrying(false);
    }
  }

  const pendingReviews = useMemo(() => mergeWorkReviewQueues(reviews, routineReviews), [reviews, routineReviews]);

  const activeGiven = useMemo(() => given.filter((item) => !COMPLETE.has(item.status)), [given]);
  const activeTeam = useMemo(() => team.filter((item) => !COMPLETE.has(item.status)), [team]);
  const routines = useMemo(() => {
    const indexed = new Map();
    // These are real authorised Work records. Preserve one row per routine ID.
    for (const item of [...mine, ...given, ...team]) {
      if (item.kind === "routine" && !COMPLETE.has(item.status)) indexed.set(item.id, item);
    }
    return [...indexed.values()].sort((a,b) => new Date(b.created_at) - new Date(a.created_at));
  }, [mine, given, team]);
  const createdByMe = useMemo(() => mine.filter((item) => item.origin === "self_created"), [mine]);
  const completedByMe = useMemo(() => mine.filter((item) => item.status === "completed" || item.status === "self_certified"), [mine]);
  const views = [
    ["oversight", "Team oversight"],
    ["mine", "My work", mine.filter((item) => item.status !== "cancelled").length],
    ["created", "Created by me", createdByMe.length],
    ["given", "Given out", activeGiven.length],
    ["reviews", "For review", routineIssue ? null : pendingReviews.length],
    ["completed", "Completed", completedByMe.length],
    ["team", "Team work", activeTeam.length],
    ["routines", "Routines", routines.length],
  ];
  const rows = view === "given" ? activeGiven : view === "team" ? activeTeam
    : view === "routines" ? routines : view === "created" ? createdByMe
    : view === "completed" ? completedByMe
    : mine.filter((item) => item.status !== "cancelled");
  const selectedInView = selectedWorkId && selectedWorkId !== "none" && rows.some(item => item.id === selectedWorkId)
    ? selectedWorkId : null;
  const groupTitle = view === "given" ? "Work you gave out" : view === "team" ? "Active team work"
    : view === "routines" ? "Repeating responsibilities" : view === "completed" ? "Completed responsibilities"
    : view === "created" ? "Responsibilities created by me" : "My responsibilities";

  return <div className="body manager-work premium-manager-page ev2-work-page ev2-work-manager">
    <WorkPageHeader
      eyebrow={me.unit_name}
      title="Work"
      description="Your responsibilities, team progress and submissions awaiting review."
      actionLabel="Give out work"
      onAction={() => goAssign?.()}
      secondaryActionLabel="Add my work"
      onSecondaryAction={() => setAddingMyWork(true)}
      weeklyActionLabel="This Week"
      onWeeklyAction={openWeeklyPlan}
    />
    {addingMyWork && !scopedLoading && <SelfWorkComposer me={me}
      onClose={() => setAddingMyWork(false)}
      onCreated={(saved) => { setSelectedWorkId(saved.id); setView("mine"); void load(); }} />}

    {!scopedLoading && error && <ProductNotice tone="error" title="Could not load Manager Work">
      {error}
      <Button variant="secondary" size="compact" onClick={() => void load()}>Retry</Button>
    </ProductNotice>}
    {!scopedLoading && !error && routineIssue && <ProductNotice tone="attention" title="Routine reviews unavailable">
      Routine reviews took too long to load. Your other work is available. Review totals are incomplete.
      <Button variant="secondary" size="compact" disabled={retrying} onClick={retryRoutineReviews}>
        {retrying ? "Retrying…" : "Retry routine reviews"}
      </Button>
    </ProductNotice>}
    {scopedLoading && <LoadingState label="Loading manager work…" />}

    {!scopedLoading && !error && view === "oversight" && <><WorkTabs items={views} value={view} onChange={setView} ariaLabel="Manager work views" /><WorkOversightWorkspace me={me} openItem={openItem} /></>}
    {!scopedLoading && !error && view !== "oversight" && <WorkRegisterLayout me={me} rows={[...mine,...given,...team]} reviews={routineIssue ? null : pendingReviews} role="manager"
      selectedId={view === "reviews" ? null : selectedInView}
      onClose={() => setSelectedWorkId("none")} openItem={openItem}
      recordCount={view === "reviews" ? (routineIssue ? null : pendingReviews.length) : rows.length}
      tabs={<WorkTabs items={views} value={view} onChange={setView} ariaLabel="Manager work views" />}>
      {view === "reviews" ? (pendingReviews.length ? <WorkGroup title={routineIssue ? "Available reviews" : "Waiting for your review"} count={pendingReviews.length}>
        {pendingReviews.map(row=><WorkReviewRow key={`${row.action_kind}:${row.submission_id}`} title={row.routine_date ? `${row.work_title} · ${row.routine_date}` : row.work_title}
          person={row.assignee_name || "Team member"} context={row.project_name || row.unit_name}
          submitted={`submitted ${new Date(row.action_at).toLocaleString("en-GB")}`}
          note={row.routine_date ? "Review this completed routine date; its repeating schedule stays active." : "Review authority is assigned to you for this item."} onClick={() => openItem(row.work_item_id, row.routine_date || undefined)} />)}
      </WorkGroup> : routineIssue ? null : <WorkEmpty title="Nothing waiting for review" description="New submissions available to you will appear here." />)
      : <ResponsibilityRegister key={view} rows={rows} selectedId={selectedInView}
          onSelect={setSelectedWorkId} onAdd={() => setAddingMyWork(true)}
          emptyAction={view === "given" || view === "routines" ? {label:"Give out work",onClick:()=>goAssign?.()} : undefined} />}
    </WorkRegisterLayout>}

    {!scopedLoading && !error && view === "routines" && <ManagerRoutineOccurrences me={me} openItem={openItem} />}

    {view === "given" && <WorkFootnote>
      This view uses the recorded assigner on the current work item. A complete multi-step delegation chain requires explicit assignment-history records; CEAC OS does not invent that history.
    </WorkFootnote>}
  </div>;
}
