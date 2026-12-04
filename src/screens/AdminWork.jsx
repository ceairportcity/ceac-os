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

export default function AdminWork({ me, openItem, goAssign, openWeeklyPlan }) {
  const [view, setView] = useState("mine");
  const [addingMyWork, setAddingMyWork] = useEditorPosition(me, "admin-own-work", false);
  const [selectedWorkId, setSelectedWorkId] = useState(null);
  const [mine, setMine] = useState([]);
  const [given, setGiven] = useState([]);
  const [org, setOrg] = useState([]);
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
    setMine([]); setGiven([]); setOrg([]); setReviews([]);
    try {
      const fields = "id,ref,title,kind,status,origin,project_id,due_at,assigned_by,assignee_id,unit_id,projects(name),units(name),profiles!work_items_assignee_id_fkey(full_name)";
      const [mineR, givenR, orgR, reviewR, routineReviewR] = await Promise.all([
        supabase.from("work_items").select(fields).eq("org_id", me.org_id).eq("assignee_id", me.id).order("created_at", { ascending: false }),
        supabase.from("work_items").select(fields).eq("org_id", me.org_id).eq("assigned_by", me.id).neq("assignee_id", me.id).order("created_at", { ascending: false }),
        supabase.from("work_items").select(fields).eq("org_id", me.org_id).order("last_movement_at", { ascending: false }).limit(250),
        supabase.rpc("my_work_attention_queue"),
        supabase.rpc("my_routine_review_queue"),
      ]);
      const err = [mineR.error, givenR.error, orgR.error, reviewR.error, routineReviewR.error].find(Boolean);
      if (err) throw err;
      if (request !== readGeneration.current) return;
      setMine(mineR.data || []);
      setGiven(givenR.data || []);
      setOrg(orgR.data || []);
      setReviews(mergeWorkReviewQueues(reviewR.data || [], routineReviewR.data || []));
    } catch (err) {
      if (request === readGeneration.current)
        setError(humanError(err, "Administration work could not be loaded."));
    } finally {
      if (request === readGeneration.current) {
        setLoadedScope(requestedScope);
        setLoading(false);
      }
    }
  }

  const active = (rows) => rows.filter((item) => !CLOSED.has(item.status));

  const activeGiven = active(given);
  const activeOrg = active(org);
  const selfCreated = mine.filter((item) => item.origin === "self_created");
  const completedMine = mine.filter((item) => item.status === "completed" || item.status === "self_certified");
  const views = [
    ["oversight", "Coordination"],
    ["mine", "My work", mine.filter((item) => item.status !== "cancelled").length],
    ["created", "Created by me", selfCreated.length],
    ["given", "Given out", activeGiven.length],
    ["reviews", "For review", reviews.length],
    ["completed", "Completed", completedMine.length],
    ["organisation", "Organisation", activeOrg.length],
  ];
  const rows = view === "given" ? activeGiven : view === "organisation" ? activeOrg
    : view === "created" ? selfCreated : view === "completed" ? completedMine
    : mine.filter((item) => item.status !== "cancelled");
  const selectedInView = selectedWorkId && selectedWorkId !== "none" && rows.some(item => item.id === selectedWorkId)
    ? selectedWorkId : null;
  const groupTitle = view === "given" ? "Work Administration gave out" : view === "organisation" ? "Organisation work"
    : view === "created" ? "Responsibilities created by me" : view === "completed" ? "Completed responsibilities" : "My responsibilities";

  return <div className="body admin-work premium-admin-page ev2-work-page ev2-work-admin">
    <WorkPageHeader
      eyebrow="Organisation operations"
      title="Work"
      description="Organisation work, upcoming decisions and approvals in one place."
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
    {scopedLoading && <LoadingState label="Loading organisation work…" />}

    {!scopedLoading && !error && view === "oversight" && <><WorkTabs items={views} value={view} onChange={setView} ariaLabel="Admin work views" /><WorkOversightWorkspace me={me} openItem={openItem} /></>}
    {!scopedLoading && !error && view !== "oversight" && <WorkRegisterLayout me={me} rows={[...mine,...given,...org]} reviews={reviews} role="admin"
      selectedId={view === "reviews" ? null : selectedInView}
      onClose={() => setSelectedWorkId("none")} openItem={openItem}
      recordCount={view === "reviews" ? reviews.length : rows.length}
      tabs={<WorkTabs items={views} value={view} onChange={setView} ariaLabel="Admin work views" />}>
      {view === "reviews" ? (reviews.length ? <WorkGroup title="Waiting for your review" count={reviews.length}>
        {reviews.map(row=><WorkReviewRow key={`${row.action_kind}:${row.submission_id}`} title={row.routine_date ? `${row.work_title} · ${row.routine_date}` : row.work_title}
          person={row.assignee_name || "Team member"} context={row.project_name || row.unit_name}
          submitted={`submitted ${new Date(row.action_at).toLocaleString("en-GB")}`}
          note={row.routine_date ? "Review this completed routine date; its repeating schedule stays active." : row.responsible_reviewer_name && row.responsible_reviewer_id !== me.id ? `Responsible reviewer: ${row.responsible_reviewer_name}` : "Review authority is available to Administration."} onClick={() => openItem(row.work_item_id, row.routine_date || undefined)} />)}
      </WorkGroup> : <WorkEmpty title="Nothing waiting for review" description="New submissions available to you will appear here." />)
      : <ResponsibilityRegister key={view} rows={rows} selectedId={selectedInView}
          onSelect={setSelectedWorkId} onAdd={() => setAddingMyWork(true)}
          emptyAction={view === "given" || view === "routines" ? {label:"Give out work",onClick:()=>goAssign?.()} : undefined} />}
    </WorkRegisterLayout>}

    {view === "given" && <WorkFootnote>
      “Given out” uses the current recorded assigner. CEAC OS does not invent delegation history that is not stored.
    </WorkFootnote>}
  </div>;
}
