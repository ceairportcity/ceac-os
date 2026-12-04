import { useEditorPosition } from "../lib/useEditorPosition";
import WorkOversightWorkspace from "../components/WorkOversight";
import { useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { mergeWorkReviewQueues } from "../lib/workReviewQueues";
import SelfWorkComposer from "../components/SelfWorkComposer";
import WorkRegisterLayout from "../components/WorkRegisterInspector";
import ResponsibilityRegister from "../components/ResponsibilityRegister";
import { LoadingState, ProductNotice } from "../components/bits";
import { humanError } from "../lib/productLanguage";
import {
  WorkEmpty,
  WorkFootnote,
  WorkGroup,
  WorkPageHeader,
  WorkReviewRow,
  WorkTabs,
} from "../experience-v2/work-family/WorkFamilyV2";

const CLOSED = new Set(["completed", "self_certified", "cancelled"]);

export default function ExecutiveWork({ me, openItem, goAssign, openWeeklyPlan }) {
  const [view, setView] = useState("mine");
  const [addingMyWork, setAddingMyWork] = useEditorPosition(me, "executive-own-work", false);
  const [selectedWorkId, setSelectedWorkId] = useState(null);
  const [mine, setMine] = useState([]);
  const [given, setGiven] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const readGeneration = useRef(0);
  const [loadedScope, setLoadedScope] = useState("");
  const actorScope = [me.org_id, me.id, me.unit_id].join(":");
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
    setError(null);
    setMine([]); setGiven([]); setReviews([]);
    try {
      const fields = "id,ref,title,status,origin,project_id,due_at,assignee_id,assigned_by,units(name),profiles!work_items_assignee_id_fkey(full_name),projects(name)";
      const [mineResult, givenResult, reviewResult, routineReviewResult] = await Promise.all([
        supabase.from("work_items").select(fields).eq("org_id", me.org_id).eq("assignee_id", me.id).order("due_at", { ascending: true, nullsFirst: false }),
        supabase.from("work_items").select(fields).eq("org_id", me.org_id).eq("assigned_by", me.id).neq("assignee_id", me.id).order("due_at", { ascending: true, nullsFirst: false }),
        supabase.rpc("my_work_attention_queue"),
        supabase.rpc("my_routine_review_queue"),
      ]);
      const first = [mineResult.error, givenResult.error, reviewResult.error, routineReviewResult.error].find(Boolean);
      if (first) throw first;
      if (request !== readGeneration.current) return;
      setMine(mineResult.data || []);
      setGiven(givenResult.data || []);
      setReviews(mergeWorkReviewQueues(reviewResult.data || [], routineReviewResult.data || []));
    } catch (err) {
      if (request === readGeneration.current)
        setError(humanError(err, "Executive work could not be loaded."));
    } finally {
      if (request === readGeneration.current) {
        setLoadedScope(requestedScope);
        setLoading(false);
      }
    }
  }

  const active = (rows) => rows.filter((item) => !CLOSED.has(item.status));

  const activeGiven = active(given);
  const selfCreated = mine.filter((item) => item.origin === "self_created");
  const completedMine = mine.filter((item) => item.status === "completed" || item.status === "self_certified");
  const tabs = [
    ["oversight", "Oversight"],
    ["mine", "My work", mine.filter((item) => item.status !== "cancelled").length],
    ["created", "Created by me", selfCreated.length],
    ["given", "Given out", activeGiven.length],
    ["reviews", "For review", reviews.length],
    ["completed", "Completed", completedMine.length],
  ];
  const rows = view === "given" ? activeGiven : view === "created" ? selfCreated
    : view === "completed" ? completedMine : mine.filter((item) => item.status !== "cancelled");
  const selectedInView = selectedWorkId && selectedWorkId !== "none" && rows.some(item => item.id === selectedWorkId)
    ? selectedWorkId : null;

  return <div className="body executive-work ev2-work-page ev2-work-executive">
    <WorkPageHeader
      eyebrow="Executive workspace"
      title="Work"
      description="See your responsibilities and the decisions waiting for your review."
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

    {!scopedLoading && error && <ProductNotice tone="error" title="Could not load Work">{error}</ProductNotice>}
    {scopedLoading && <LoadingState label="Loading leadership work…" />}

    {!scopedLoading && !error && view === "oversight" && <><WorkTabs items={tabs} value={view} onChange={setView} ariaLabel="Executive work views" /><WorkOversightWorkspace me={me} openItem={openItem} /></>}
    {!scopedLoading && !error && view !== "oversight" && <WorkRegisterLayout me={me} rows={[...mine,...given]} reviews={reviews} role="executive"
      selectedId={view === "reviews" ? null : selectedInView}
      onClose={() => setSelectedWorkId("none")} openItem={openItem}
      recordCount={view === "reviews" ? reviews.length : rows.length}
      tabs={<WorkTabs items={tabs} value={view} onChange={setView} ariaLabel="Executive work views" />}>
      {view === "reviews" ? (reviews.length ? <WorkGroup title="Waiting for your review" count={reviews.length}>
        {reviews.map(row=><WorkReviewRow key={`${row.action_kind}:${row.submission_id}`} title={row.routine_date ? `${row.work_title} · ${row.routine_date}` : row.work_title}
          person={row.assignee_name || "Team member"} context={row.project_name || row.unit_name}
          submitted={`submitted ${new Date(row.action_at).toLocaleString("en-GB")}`}
          note={row.routine_date ? "Review this completed routine date; its repeating schedule stays active." : "Review the recorded evidence before making a decision."} onClick={() => openItem(row.work_item_id, row.routine_date || undefined)} />)}
      </WorkGroup> : <WorkEmpty title="Nothing waiting for review" description="New submissions available to you will appear here." />)
      : <ResponsibilityRegister key={view} rows={rows} selectedId={selectedInView}
          onSelect={setSelectedWorkId} onAdd={() => setAddingMyWork(true)}
          emptyAction={view === "given" || view === "routines" ? {label:"Give out work",onClick:()=>goAssign?.()} : undefined} />}
    </WorkRegisterLayout>}

    {view === "given" && <WorkFootnote>
      Work you assigned, with its current owner and status.
    </WorkFootnote>}
  </div>;
}
