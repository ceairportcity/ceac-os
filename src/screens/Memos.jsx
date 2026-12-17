import { useEffect, useRef, useState } from "react";
import { useMessageMarks, inboxTime } from "./messageTools";
import { ArrowLeft, Search, Paperclip, ArrowUp, ChevronRight, MessageCircle, Reply, Ellipsis, Flag, Archive, Forward, Info, X } from "lucide-react";
import { supabase } from "../lib/supabase";
import { PendingFilePicker, OperationalMediaList } from "../components/OperationalFiles";
import { signedOperationalDownloadUrl, validateOperationalFile, listOperationalFiles, uploadOperationalFileWithRetry } from "../lib/operationalFiles";
import { humanError } from "../lib/productLanguage";
import { readLocalMemoDraft, saveLocalMemoDraft, clearLocalMemoDraft } from "../lib/memoLocalDrafts";
import { MEMO_STATUS_LABELS, eligibleMemoDecisionMakers, initials, memoInView, messageTimestamp, memoCurrentSubject, memoConversationGroups, memoCorrespondentIds, memoPersonIdentity } from "../lib/memos";

const fresh = () => ({id:crypto.randomUUID(),versionId:null,updatedAt:null,subject:"",body:"",to:[],cc:[],confidential:true,decisionRequired:false,scope:"department",unitId:"",decisionMakerId:""});

// Basic formatting is parsed into React text nodes. Never render authored HTML.
function MemoBody({body="",openWork,openWeeklyPlan}) {
  return <div className="memo-body">{body.split("\n").map((line,index)=><p key={index}>{line.split(/(\/\?tab=work&(?:item|weeklyPlan)=[0-9a-f-]{36}|\*\*[^*]+\*\*|_[^_]+_)/gi).map((part,i)=>{
    const match = part.match(/^\/\?tab=work&(item|weeklyPlan)=([0-9a-f-]{36})$/i);
    if (match) {
      const weekly = match[1].toLowerCase() === "weeklyplan";
      const open = weekly ? openWeeklyPlan : openWork;
      return <a key={i} href={part} onClick={event=>{
        if (!open || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button!==0) return;
        event.preventDefault(); open(match[2]);
      }}>{weekly ? "Open weekly plan" : "Open linked Work"}</a>;
    }
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={i}>{part.slice(2,-2)}</strong>;
    if (part.startsWith("_") && part.endsWith("_")) return <em key={i}>{part.slice(1,-1)}</em>;
    return part;
  })}{!line && <br/>}</p>)}</div>;
}
function RecipientPicker({label,people,value,onChange,excluded,disabled,invalid=false}) {
  const [query,setQuery]=useState("");
  const matches=people.filter(p=>!excluded.includes(p.id) && !value.includes(p.id) && `${p.full_name} ${p.job_title||""}`.toLowerCase().includes(query.toLowerCase()));
  return <div className="memo-recipient"><label>{label}<input type="search" value={query} disabled={disabled} aria-invalid={invalid} placeholder="Search colleagues or roles…" onChange={e=>setQuery(e.target.value)}/></label>
    <div className="memo-people">{value.map(id=><span key={id}>{people.find(p=>p.id===id)?.full_name || "Selected recipient"}<button disabled={disabled} type="button" aria-label={`Remove ${people.find(p=>p.id===id)?.full_name || "recipient"}`} onClick={()=>onChange(value.filter(x=>x!==id))}><X size={12}/></button></span>)}</div>
    {query && !disabled && <div className="memo-matches">{matches.slice(0,12).map(p=><button type="button" key={p.id} onClick={()=>{onChange([...value,p.id]);setQuery("");}}><strong>{p.full_name}</strong><small>{p.job_title || "CEAC colleague"}</small></button>)}{!matches.length && <p>No matching colleagues.</p>}</div>}
  </div>;
}
export default function Memos({me,composeRequest,onComposed,forward,clearForward,initialMemoId,openProject,openWork,openWeeklyPlan,startWorkFromMemo,leaveGuard,relatedWork,onRelatedWorkHandled}) {
  const [rows,setRows]=useState([]),[people,setPeople]=useState([]),[units,setUnits]=useState([]),[fileVersions,setFileVersions]=useState(new Set());
  const [markedUnread,toggleUnread]=useMessageMarks(me,"unread");
  const [flagged,toggleFlag]=useMessageMarks(me,"flagged");
  const [archived,toggleArchive]=useMessageMarks(me,"archived");
  const [expanded,setExpanded]=useState(false);
  const inspector=useRef(null),responseBox=useRef(null);
  useEffect(()=>{
    if(expanded)inspector.current?.showModal();
    else inspector.current?.close();
  },[expanded]);
  const [reason,setReason]=useState("");
  const [sourceFiles,setSourceFiles]=useState([]);
  const [copying,setCopying]=useState(false);
  const [canCreateProject,setCanCreateProject]=useState(Boolean(me.is_admin));
  const [view,setView]=useState("all"),[query,setQuery]=useState(""),[selected,setSelected]=useState(initialMemoId || null);
  const [grouping,setGrouping]=useState("person"),[expandedGroups,setExpandedGroups]=useState({}),[pageSize,setPageSize]=useState(50);
  const [form,setForm]=useState(null),[dirty,setDirty]=useState(false),[pendingFiles,setPendingFiles]=useState([]),[draftFiles,setDraftFiles]=useState([]);
  const [detail,setDetail]=useState(null),[detailKey,setDetailKey]=useState(""),[reply,setReply]=useState("");
  const [busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const [sendStage,setSendStage]=useState(""),[formIssues,setFormIssues]=useState([]),[attachmentError,setAttachmentError]=useState("");
  const [attachmentFilesReady,setAttachmentFilesReady]=useState(false);
  const [recoveredDraft,setRecoveredDraft]=useState(null),[missingUploads,setMissingUploads]=useState([]);
  const [draftReady,setDraftReady]=useState(false);
  const uploadRetries=useRef(new Map());
  const localDraftGeneration=useRef(0);
  const [reload,setReload]=useState(0),[projectUnit,setProjectUnit]=useState(""),[projectName,setProjectName]=useState(""),[projectSummary,setProjectSummary]=useState("");
  const writing=useRef(false),textarea=useRef(null),request=useRef(0),responseIntent=useRef(null),editorVersion=useRef(null),projectVersion=useRef(null);
  const identity=id=>memoPersonIdentity(people.find(person=>person.id===id) || (id===me.id?me:null),units);
  const name=id=>identity(id).name;
  useEffect(()=>{
    let active=true;
    setRecoveredDraft(null);
    setDraftReady(false);
    readLocalMemoDraft(me.org_id,me.id).then(saved=>{if(active&&saved?.form)setRecoveredDraft(saved);}).catch(()=>{}).finally(()=>{if(active)setDraftReady(true);});
    return()=>{active=false;};
  },[me.org_id,me.id]);
  useEffect(()=>{
    if(!form)return;
    const pending=[...new Set([...missingUploads,...pendingFiles.map(file=>file.name)])];
    const payload={form,missingUploads:pending};
    const generation=++localDraftGeneration.current;
    const timer=setTimeout(()=>{
      void saveLocalMemoDraft(me.org_id,me.id,payload)
        .then(()=>{if(localDraftGeneration.current===generation)setRecoveredDraft(payload);})
        .catch(()=>{});
    },350);
    return()=>{clearTimeout(timer);localDraftGeneration.current++;};
  },[me.org_id,me.id,form,pendingFiles,missingUploads]);
  useEffect(()=>{
    const {data}=supabase.auth.onAuthStateChange(event=>{
      if(event==="SIGNED_OUT")void clearLocalMemoDraft(me.org_id,me.id).catch(()=>{});
    });
    return()=>data.subscription.unsubscribe();
  },[me.org_id,me.id]);
  useEffect(()=>{
    if(!draftReady)return;
    if(forward){beginForward(forward);clearForward();}
    else if(composeRequest){if(!form)startNew();else textarea.current?.focus();onComposed?.();}
  },[composeRequest,forward,draftReady]);
  useEffect(()=>{
    if(!relatedWork || !draftReady)return;
    // Do not discard an existing saved Memo merely because the person navigated
    // from Work. Recipients and all sending authority remain explicit.
    if(recoveredDraft?.form){
      setNotice("You already have an unfinished Memo. Finish or discard that draft before starting another one about this work.");
      onRelatedWorkHandled?.();return;
    }
    const workId=String(relatedWork.id||"");
    if(!/^[0-9a-f-]{36}$/i.test(workId)){onRelatedWorkHandled?.();return;}
    const ref=String(relatedWork.ref||"Work").slice(0,45);
    const title=String(relatedWork.title||"").slice(0,140);
    setSelected(null);
    setForm({...fresh(),subject:(`Regarding ${ref}: ${title}`).slice(0,200),
      body:`Work reference: ${ref} — ${title}\n/?tab=work&item=${workId}\n\n`});
    setDirty(false);setFormIssues([]);setError("");
    setNotice("Choose your Memo recipients. The linked Work record remains subject to its original access permissions.");
    onRelatedWorkHandled?.();
  },[relatedWork,draftReady,recoveredDraft]);
  useEffect(()=>{
    let current=true;setLoading(true);setError("");
    (async()=>{
      try {
        const [memoResult,directoryResult,unitResult,creationResult]=await Promise.all([
          supabase.from("memos").select("*,memo_versions!memo_versions_memo_id_fkey(id,version_no,subject,sent_at,body),memo_recipients(*),memo_exchanges(body,created_at,author_id),replies:memo_exchanges(count)").order("created_at",{referencedTable:"memo_exchanges",ascending:false}).limit(1,{referencedTable:"memo_exchanges"}).order("updated_at",{ascending:false}).limit(pageSize),
          supabase.rpc("memo_recipient_directory"),supabase.from("units").select("id,name").eq("org_id",me.org_id).eq("active",true).order("name"),
          supabase.from("capabilities").select("id").eq("org_id",me.org_id).eq("profile_id",me.id).eq("capability","create_project").maybeSingle(),
        ]);
        const failure=[memoResult.error,directoryResult.error,unitResult.error].find(Boolean);if(failure)throw failure;
        const versionIds=(memoResult.data || []).flatMap(m=>m.memo_versions.map(v=>v.id));
        const attached=new Set();
        for(let offset=0;offset<versionIds.length;offset+=100){
          const files=await supabase.from("operational_file_links").select("context_id").eq("context_type","memo_version").in("context_id",versionIds.slice(offset,offset+100));
          if(files.error)throw files.error;for(const file of files.data || [])attached.add(file.context_id);
        }
        const actorUnits=(me.memberships || []).map(m=>m.unit_id);
        const relevance=p=>p.managed_units?.some(id=>actorUnits.includes(id))?2:p.member_units?.some(id=>actorUnits.includes(id))?1:0;
        if(current){setCanCreateProject(Boolean(me.is_admin || !creationResult.error && creationResult.data));
          setNotice(previous=>creationResult.error && !me.is_admin ? "Project creation permissions could not be verified. Refresh Memos to retry." : previous.startsWith("Project creation permissions could not be verified.") ? "" : previous);
          setRows(memoResult.data || []);setFileVersions(attached);setPeople((directoryResult.data || []).sort((a,b)=>relevance(b)-relevance(a)||a.full_name.localeCompare(b.full_name)));setUnits(unitResult.data || []);}
      }catch(failure){if(current){setRows([]);setError(failure.message || "Memos could not be loaded.");}}
      finally{if(current)setLoading(false);}
    })();return()=>{current=false;};
  },[me.id,me.org_id,me.is_admin,reload,pageSize]);
  useEffect(()=>{
    const refresh=()=>{if(!writing.current && document.visibilityState=== "visible")setReload(n=>n+1);};window.addEventListener("focus",refresh);window.addEventListener("ceac:push-received",refresh);
    const timer=window.setInterval(refresh,180000);
    return()=>{window.removeEventListener("focus",refresh);window.removeEventListener("ceac:push-received",refresh);window.clearInterval(timer);};
  },[]);
  useEffect(()=>{
    const warn=event=>{if(dirty || pendingFiles.length || reply.trim()){event.preventDefault();event.returnValue="";}};
    window.addEventListener("beforeunload",warn);return()=>window.removeEventListener("beforeunload",warn);
  },[dirty,pendingFiles.length,reply]);
  useEffect(()=>{
    if(!selected)return;const serial=++request.current;let current=true;
    setAttachmentFilesReady(false);if(detailKey!==selected)setDetailKey("");
    (async()=>{
      try{
        const [m,e]=await Promise.all([
          supabase.from("memos").select("*,memo_versions!memo_versions_memo_id_fkey(*),memo_recipients(*)").eq("id",selected).single(),
          supabase.from("memo_exchanges").select("*").eq("memo_id",selected).order("created_at").order("id"),
        ]);if(m.error)throw m.error;if(e.error)throw e.error;
        const versions=[...(m.data.memo_versions || [])].sort((a,b)=>a.version_no-b.version_no);
        // Show authorised conversation text immediately. The separate file
        // metadata reads must never delay opening a Memo or its replies.
        if(current && serial===request.current){
          setAttachmentError("");
          setDetail({...m.data,versions,exchanges:e.data || [],files:{}});setDetailKey(selected);
          if(projectVersion.current!==m.data.current_version_id){projectVersion.current=m.data.current_version_id;setProjectUnit(m.data.unit_id || "");setProjectName(versions.filter(v=>v.sent_at).at(-1)?.subject || "");setProjectSummary("");}}
        const results=await Promise.allSettled(versions.map(version=>listOperationalFiles("memo_version",version.id)));
        const files=versions.map((version,i)=>[version.id,results[i].status==="fulfilled"?results[i].value:[]]);
        if(current && serial===request.current){
          const allFilesVerified=results.every(row=>row.status==="fulfilled");
          setAttachmentError(allFilesVerified?"":"Some attachments could not be loaded. Try again to see all files.");
          setAttachmentFilesReady(allFilesVerified);
          setDetail(previous=>previous?.id===selected?{...previous,files:Object.fromEntries(files)}:previous);
        }
        const read=await supabase.rpc("mark_memo_read",{p_id:selected});
        if(!read.error){
          // Reading the Memo should clear its unread alert, but must not approve
          // or complete any pending decision attached to the same Memo.
          void supabase.rpc("my_ceac_notifications").then(async result=>{
            if(result.error || !Array.isArray(result.data))return;
            const ids=result.data.filter(row=>row.context_kind==="memo"&&row.context_id===selected&&!row.read_at).map(row=>row.id);
            await Promise.allSettled(ids.map(id=>supabase.rpc("mark_ceac_notification_read",{p_id:id})));
            window.dispatchEvent(new Event("ceac:notifications-changed"));
          }).catch(()=>{});
        }
        if(read.error && current)setNotice("Memo opened; its read indicator could not be updated.");
        else if(current)setRows(rows=>rows.map(row=>row.id!==selected?row:{...row,memo_recipients:row.memo_recipients.map(recipient=>recipient.profile_id===me.id?{...recipient,last_read_at:m.data.updated_at}:recipient)}));
      }catch(failure){if(current && serial===request.current){setAttachmentFilesReady(false);setDetail(null);setError(failure.message || "This memo could not be opened.");}}
    })();return()=>{current=false;};
  },[selected,reload]);
  useEffect(()=>{setExpanded(false);setReply("");setReason("");responseIntent.current=null;},[selected]);
  useEffect(()=>{if(leaveGuard)leaveGuard.current=canLeave;return()=>{if(leaveGuard)leaveGuard.current=null;};},[dirty,pendingFiles.length,reply,leaveGuard]);
  function canLeave(){return !writing.current && (!(dirty || pendingFiles.length || reply.trim()) || window.confirm("Leave this unsaved message? Save Draft or send your reply first to keep your changes."));}
  function beginForward(item){
    if(!canLeave())return;
    if(recoveredDraft?.form){
      setNotice("Finish or discard your saved draft before forwarding.");return;
    }
    const body=["","","Forwarded message",item.author||"CEAC colleague",new Date(item.at).toLocaleString(),"",item.body].join("\n");
    if(body.length>30000){setError("This message is too long to forward in one Memo.");return;}
    editorVersion.current=null;
    setSelected(null);setForm({...fresh(),subject:("Fwd: "+item.subject).slice(0,200),body,forwarded:true});
    setSourceFiles(item.files||[]);setPendingFiles([]);setDraftFiles([]);setMissingUploads([]);
    setDirty(true);setFormIssues([]);setError("");
    setNotice("Choose who may receive this copy. Only the quoted message and files you add will be shared. Decision rights stay with the original Memo.");
  }
  async function copyFile(file){
    if(writing.current)return;
    writing.current=true;setCopying(true);setBusy(true);setError("");
    try{
      const response=await fetch(await signedOperationalDownloadUrl(file),{credentials:"omit"});
      if(!response.ok)throw new Error();
      const blob=await response.blob();
      const copy=validateOperationalFile(new File([blob],file.filename,{type:file.mime_type||blob.type}));
      setPendingFiles(previous=>[...previous,copy]);setDirty(true);
      setSourceFiles(previous=>previous.filter(f=>f!==file));
    }catch{setError("Could not copy the file. Check your access and try again.");}
    finally{writing.current=false;setBusy(false);setCopying(false);}
  }
  function startNew(){
    if(!canLeave())return;
    const recovered=recoveredDraft?.form;
    setSelected(null);setForm(recovered || fresh());editorVersion.current=recovered?.versionId || null;
    setDraftFiles([]);setPendingFiles([]);setMissingUploads(recoveredDraft?.missingUploads || []);
    setDirty(Boolean(recovered));setFormIssues([]);setError("");
    setNotice(recovered?"Your unfinished Memo has been restored from this device. Reattach any files listed below.":"");
  }
  function continueSubject(memo){
    if(!canLeave())return;
    if(recoveredDraft?.form){
      setNotice("Finish or discard your recovered draft before starting a new Memo.");
      return;
    }
    const to=memo.sender_id===me.id
      ?memo.memo_recipients.filter(row=>row.kind==="to").map(row=>row.profile_id)
      :[memo.sender_id,...memo.memo_recipients.filter(row=>row.kind==="to"&&row.profile_id!==me.id).map(row=>row.profile_id)];
    // Keep the prior audience as a starting point, while allowing edits.
    const cc=memo.memo_recipients.filter(row=>row.kind==="cc"&&row.profile_id!==me.id).map(row=>row.profile_id);
    if(!to.length){setNotice("Choose a recipient before continuing this subject.");return;}
    setForm({...fresh(),subject:memoCurrentSubject(memo),to:[...new Set(to)],cc:[...new Set(cc)],followUp:true});
    setSelected(null);editorVersion.current=null;setPendingFiles([]);setDraftFiles([]);setMissingUploads([]);
    setDirty(true);setFormIssues([]);setError("");setNotice("");
  }
  function discardRecoveredDraft(){
    setRecoveredDraft(null);setMissingUploads([]);void clearLocalMemoDraft(me.org_id,me.id).catch(()=>{});
    setSelected(null);setForm(fresh());editorVersion.current=null;setPendingFiles([]);setDraftFiles([]);setDirty(false);setError("");setNotice("");
  }
  function change(key,value){setForm(f=>({...f,[key]:value}));setDirty(true);setFormIssues([]);}
  function validateForSend() {
    const issues=[];
    if(!form?.to?.length)issues.push({key:"to",message:"Choose at least one recipient."});
    if(!form?.subject?.trim())issues.push({key:"subject",message:"Enter a subject."});
    if(!form?.body?.trim())issues.push({key:"body",message:"Write your message."});
    if(form?.decisionRequired && form.scope==="department" && !form.unitId)issues.push({key:"unitId",message:"Choose a department."});
    if(form?.decisionRequired && !form.decisionMakerId)issues.push({key:"decisionMakerId",message:"Choose who will decide this proposal."});
    if(missingUploads.length)issues.push({key:"files",message:"Reattach your previously selected files before sending, or remove them from the draft."});
    setFormIssues(issues);
    if(issues.length)requestAnimationFrame(()=>{
      const nodes={to:".memo-recipient input",subject:".memo-subject input",body:".memo-writing textarea",unitId:".memo-route select",decisionMakerId:".memo-route select:last-of-type",files:".operational-files-picker input"};
      const field=document.querySelector(".memo-compose "+nodes[issues[0].key]);
      field?.scrollIntoView({behavior:"smooth",block:"center"});field?.focus({preventScroll:true});
    });
    return issues.length===0;
  }
  function sendWithValidation(){if(validateForSend())void persist(true);}
  function editMemo(m){
    if(!canLeave())return;const version=m.versions.find(v=>v.id===m.current_version_id);
    if(!version)return;
    setForm({id:m.id,versionId:version.id,updatedAt:m.updated_at,subject:version.subject,body:version.body,to:m.memo_recipients.filter(r=>r.kind==="to").map(r=>r.profile_id),cc:m.memo_recipients.filter(r=>r.kind==="cc").map(r=>r.profile_id),confidential:m.confidential!==false,decisionRequired:m.decision_required,scope:m.decision_scope,unitId:m.unit_id||"",decisionMakerId:m.decision_maker_id||"",revision:m.status==="changes_requested"});
    editorVersion.current=version.sent_at?null:version.id;
    setDraftFiles(version.sent_at ? [] : m.files[version.id] || []);setPendingFiles([]);setMissingUploads([]);setDirty(false);setSelected(null);setError("");
  }
  async function persist(send=false){
    if(!form || writing.current)return;writing.current=true;setBusy(true);setSendStage(send?"Preparing Memo…":"Saving draft…");setError("");setNotice("");
    const savedForm={...form};
    try{
      const result=await supabase.rpc("save_memo_draft",{p_id:savedForm.id,p_version_id:savedForm.versionId,p_subject:savedForm.subject,p_body:savedForm.body,p_to:savedForm.to,p_cc:savedForm.cc,p_decision_required:savedForm.decisionRequired,p_decision_scope:savedForm.scope,p_unit_id:savedForm.unitId||null,p_decision_maker_id:savedForm.decisionRequired?savedForm.decisionMakerId||null:null,p_expected_updated_at:savedForm.updatedAt||null});
      if(result.error)throw result.error;
      if(!result.data?.version_id || !result.data.updated_at)throw new Error("Draft save could not be confirmed. Open Drafts before retrying.");
      const versionId=result.data.version_id;editorVersion.current=versionId;
      setForm(f=>({...f,versionId,updatedAt:result.data.updated_at}));setDirty(false);
      const privacy=await supabase.rpc("set_memo_preview_privacy",{p_id:savedForm.id,p_confidential:savedForm.confidential!==false,p_expected_updated_at:result.data.updated_at});if(privacy.error)throw privacy.error;
      setForm(f=>({...f,updatedAt:privacy.data}));
      for(const file of pendingFiles){
        setSendStage("Uploading attachment…");
        const retryState=uploadRetries.current.get(file) || {};
        uploadRetries.current.set(file,retryState);
        await uploadOperationalFileWithRetry({file,contextType:"memo_version",contextId:versionId,relation:"memo_attachment",retryState});
        uploadRetries.current.delete(file);
        setPendingFiles(current=>current.filter(row=>row!==file));
      }
      setDraftFiles(await listOperationalFiles("memo_version",versionId));
      if(send){setSendStage("Sending Memo…");const delivery=await supabase.rpc("send_memo",{p_id:savedForm.id,p_version_id:versionId});if(delivery.error)throw delivery.error;
        setForm(null);setSelected(savedForm.id);setRecoveredDraft(null);setMissingUploads([]);
        localDraftGeneration.current++;
        void clearLocalMemoDraft(me.org_id,me.id).catch(()=>{});setNotice("Memo sent.");
        window.dispatchEvent(new Event("ceac:notifications-changed"));
      }else setNotice("Draft saved.");
      setReload(n=>n+1);
    }catch(failure){
      setError(humanError(failure,send?"The Memo was not sent. Your draft is still available. Check the attachments and try again.":"Your draft could not be saved. Your text is still here."));
      // Keep the original optimistic version after a save conflict. Never
      // adopt another editor's timestamp and silently overwrite their work.
      const versionId=editorVersion.current;
      if(versionId){try{setDraftFiles(await listOperationalFiles("memo_version",versionId));}catch{/* retain the original failure */}}
    }finally{writing.current=false;setBusy(false);setSendStage("");}
  }
  async function removeFile(file){
    if(writing.current)return;writing.current=true;setBusy(true);setError("");
    try{const result=await supabase.rpc("remove_memo_draft_attachment",{p_link_id:file.link_id});if(result.error)throw result.error;setDraftFiles(current=>current.filter(row=>row.link_id!==file.link_id));}
    catch(failure){setError(failure.message);}finally{writing.current=false;setBusy(false);}
  }
  function format(before,after=before){
    const input=textarea.current;if(!input || !form)return;const start=input.selectionStart,end=input.selectionEnd;
    change("body",form.body.slice(0,start)+before+form.body.slice(start,end)+after+form.body.slice(end));
    requestAnimationFrame(()=>{input.focus();input.setSelectionRange(start+before.length,end+before.length);});
  }
  async function respond(action){
    if(writing.current || !detail || detailKey!==selected)return;
    writing.current=true;setBusy(true);setError("");
    const response=action==="reply"?reply:reason;
    const intentKey=[detail.id,detail.current_version_id,action,response].join(":");
    if(responseIntent.current?.key!==intentKey)responseIntent.current={key:intentKey,id:crypto.randomUUID()};
    try{const result=await supabase.rpc("respond_to_memo",{p_id:detail.id,p_version_id:detail.current_version_id,p_exchange_id:responseIntent.current.id,p_action:action,p_body:response});if(result.error)throw result.error;setExpanded(false);setReason("");if(action==="reply")setReply("");setReload(n=>n+1);}
    catch(failure){setError(failure.message || "Your response could not be confirmed.");}finally{writing.current=false;setBusy(false);}
  }
  async function createProject(){
    if(writing.current || !detail || !projectUnit)return;
    writing.current=true;setBusy(true);setError("");
    try{const result=await supabase.rpc("create_project_from_memo",{p_id:detail.id,p_version_id:detail.current_version_id,p_lead_unit_id:projectUnit,p_participant_unit_ids:[],p_project_name:projectName,p_project_summary:projectSummary});if(result.error)throw result.error;setNotice("Project created. Budget and implementation authority remain separate.");setReload(n=>n+1);}
    catch(failure){setError(failure.message || "The project could not be confirmed. Retry uses the same memo.");}finally{writing.current=false;setBusy(false);}
  }
  const isUnread=row=>markedUnread(row.id)||row.memo_recipients.some(r=>r.profile_id===me.id&&(!r.last_read_at||new Date(r.last_read_at)<new Date(row.updated_at)));
  const visible=rows.filter(row=>{
    if(view==="archived")return archived(row.id);
    if(view==="flagged")return flagged(row.id);
    if(view==="unread")return isUnread(row)&&row.status!=="draft";
    return memoInView(row,view,me.id) && (view!=="all"||!archived(row.id)||isUnread(row)||row.status==="pending_decision");
  }).filter(row=>{
    const search=[memoCurrentSubject(row),identity(row.sender_id).name,identity(row.sender_id).detail,
      ...(row.memo_recipients||[]).map(recipient=>identity(recipient.profile_id).name)].join(" ").toLowerCase();
    return search.includes(query.trim().toLowerCase());
  });
  const groups=memoConversationGroups(visible,me.id,grouping);

  const renderMemoRow=memo=>{
    const version=memo.memo_versions.find(v=>v.id===memo.current_version_id)||memo.memo_versions.filter(v=>v.sent_at).sort((a,b)=>b.version_no-a.version_no)[0];
    const unseen=isUnread(memo);
    const sender=memo.sender_id===me.id?"To: "+memo.memo_recipients.filter(r=>r.kind==="to").map(r=>name(r.profile_id)).join(", "):identity(memo.sender_id).name;
    const recent=memo.memo_exchanges?.[0];
    const preview=recent&&Date.parse(recent.created_at)>=Date.parse(version?.sent_at)?recent:version;
    return <button className={`memo-row ${selected===memo.id?"selected":""}`} type="button" key={memo.id} onClick={()=>{if(selected!==memo.id&&canLeave()){if(markedUnread(memo.id))toggleUnread(memo.id);setSelected(memo.id);setError("");}}}>
      <i aria-hidden="true">{initials(sender.replace(/^To: /,""))}</i>
      <span>{unseen&&<em aria-label="Unread"/>}<b>{sender}</b><time>{inboxTime(memo.updated_at)}</time></span>
      <strong>{version?.subject || "Untitled draft"}</strong>
      <small className="memo-preview">{preview?.author_id===me.id?"You: ":""}{preview?.body?.slice(0,160).replace(/\*\*/g,"")}</small>
      {(memo.status==="pending_decision"||fileVersions.has(version?.id)||flagged(memo.id)||memo.replies?.[0]?.count>0)&&<span className="mx-info">
        {memo.status==="pending_decision"&&<small className="mx-decision">{memo.decision_maker_id===me.id?"Needs decision":"Awaiting decision"}</small>}
        {fileVersions.has(version?.id)&&<Paperclip size={14} aria-label="Has attachments"/>}
        {flagged(memo.id)&&<Flag size={14}/>}
        {memo.replies?.[0]?.count>0&&<><MessageCircle size={14}/>{memo.replies[0].count+1}</>}
      </span>}
    </button>;
  };
  const active=detailKey===selected?detail:null;
  const timeline=active ? [
    ...active.versions.filter(version=>version.sent_at || active.sender_id===me.id).map(version=>({id:version.id,at:version.sent_at || active.created_at,author:active.sender_id,title:version.sent_at ? (version.version_no===1?"Original Memo":"Revision "+version.version_no) : "Unsent draft",body:version.body,files:active.files[version.id] || [],type:"version"})),
    ...active.exchanges.map(exchange=>({id:exchange.id,at:exchange.created_at,author:exchange.author_id,title:exchange.kind==="reply"?"Reply":MEMO_STATUS_LABELS[exchange.kind] || exchange.kind,body:exchange.body,files:[],type:"exchange"})),
  ].sort((a,b)=>Date.parse(a.at)-Date.parse(b.at) || String(a.id).localeCompare(String(b.id))) : [];
  const visibleAttachments=active?active.versions.filter(v=>v.sent_at || active.sender_id===me.id).flatMap(v=>active.files[v.id] || []):[];
  const decisions=active ? eligibleMemoDecisionMakers(people,{scope:active.decision_scope,unitId:active.unit_id,to:active.memo_recipients.filter(r=>r.kind==="to").map(r=>r.profile_id),senderId:active.sender_id}):[];
  const canDecide=active?.status==="pending_decision" && active.decision_maker_id===me.id && decisions.some(p=>p.id===me.id);
  const canReply=active&&!["draft","closed","declined"].includes(active.status);
  const decisionPeople=form ? eligibleMemoDecisionMakers(people,{scope:form.scope,unitId:form.unitId,to:form.to,senderId:me.id}):[];
  const unread=rows.filter(row=>row.memo_recipients.some(r=>r.profile_id===me.id && (!r.last_read_at || new Date(r.last_read_at)<new Date(row.updated_at)))).length;
  return <section className={`memos-workspace ${form ? "is-composing" : ""}`} aria-label="Memos">
    {error && <p className="msg-error" role="alert">{error}<button type="button" disabled={busy} onClick={()=>setReload(n=>n+1)}>Try again</button> <a href="/?tab=technical-help&issue=memo">Report a problem</a></p>}
    {notice && <p className="msg-notice" role="status">{notice}</p>}
    {form ? <form noValidate className="memo-compose" onSubmit={e=>{e.preventDefault();sendWithValidation();}}>
      <header><button type="button" aria-label="Back to Memos" disabled={busy} onClick={()=>{if(canLeave()){setForm(null);setDirty(false);setPendingFiles([]);setReload(n=>n+1);}}}><ArrowLeft size={18}/></button><div><h2>{form.forwarded?"Forward message":form.revision?"Revise Memo":form.followUp?"Continue subject":"New Memo"}</h2><small>{form.followUp?"New dated record · review recipients before sending":"Formal communication · visible only to selected participants"}</small></div><button type="button" disabled={busy} onClick={()=>persist(false)}>Save Draft</button><button className="btn" type="submit" disabled={busy} aria-busy={busy}>{busy?sendStage:"Send Memo"}</button></header>
      {formIssues.length>0 && <div className="memo-validation-summary" role="alert">
        <strong>Complete these details before sending</strong>
        <ul>{formIssues.map(issue=><li key={issue.key}>{issue.message}</li>)}</ul>
      </div>}
      <fieldset disabled={busy}>
        <RecipientPicker label="To" invalid={formIssues.some(x=>x.key==="to")} people={people.filter(p=>p.id!==me.id)} value={form.to} excluded={form.cc} disabled={form.revision} onChange={to=>change("to",to)}/>
        <RecipientPicker label="Cc (optional)" people={people.filter(p=>p.id!==me.id)} value={form.cc} excluded={form.to} disabled={form.revision} onChange={cc=>change("cc",cc)}/>
        <label className="memo-subject">Subject<input aria-invalid={formIssues.some(x=>x.key==="subject")} required maxLength={240} value={form.subject} onChange={e=>change("subject",e.target.value)} placeholder="Enter a clear subject"/></label>
        <label className="memo-decision"><input type="checkbox" checked={form.confidential!==false} onChange={e=>change("confidential",e.target.checked)}/> Keep sender details private in phone notifications</label>
        <label className="memo-decision"><input type="checkbox" checked={form.decisionRequired} disabled={form.revision} onChange={e=>change("decisionRequired",e.target.checked)}/> Decision required</label>
        {form.decisionRequired && <div className="memo-route">
          <label>Proposal scope<select value={form.scope} disabled={form.revision} onChange={e=>change("scope",e.target.value)}><option value="department">Within one department</option><option value="cross_department">Cross-department</option></select></label>
          {form.scope==="department" && <label>Department<select value={form.unitId} disabled={form.revision} onChange={e=>change("unitId",e.target.value)} required={form.scope==="department"}><option value="">Choose department</option>{units.map(unit=><option key={unit.id} value={unit.id}>{unit.name}</option>)}</select></label>}
          <label>Decision-maker<select required value={form.decisionMakerId} disabled={form.revision} onChange={e=>change("decisionMakerId",e.target.value)}><option value="">Choose an authorised To recipient</option>{decisionPeople.map(person=><option key={person.id} value={person.id}>{person.full_name}</option>)}</select></label>
          {!decisionPeople.length && <p>Add the appropriate department head or Group Pastor to To. Cc cannot decide.</p>}
        </div>}
        <div className="memo-format" role="toolbar" aria-label="Message formatting"><button type="button" onClick={()=>format("**")}>Bold</button><button type="button" onClick={()=>format("_")}>Italic</button><button type="button" onClick={()=>format("\n• ","")}>List</button></div>
        <label className="memo-writing">Message<textarea ref={textarea} aria-invalid={formIssues.some(x=>x.key==="body")} required maxLength={30000} rows={12} value={form.body} onChange={e=>change("body",e.target.value)} placeholder="Write your memo…"/></label>
        {form.forwarded && sourceFiles.map((file,index)=><button type="button" key={index} disabled={busy} onClick={()=>copyFile(file)}>{copying?"Preparing file…":"Include attachment · "+file.filename}</button>)}
        <PendingFilePicker files={pendingFiles} onChange={files=>{
          setPendingFiles(files);
          setMissingUploads(previous=>previous.filter(name=>!files.some(file=>file.name===name)));
          setDirty(true);setFormIssues([]);
        }} label="Attach proposal or documents" disabled={busy}/>
        {missingUploads.length>0 && <div className="memo-missing-files" role="status">
          <strong>Previously selected files need to be reattached</strong>
          {missingUploads.map(filename=><div key={filename}>{filename}
            <button type="button" onClick={()=>setMissingUploads(current=>current.filter(x=>x!==filename))}>Remove from draft</button>
          </div>)}
        </div>}
        {draftFiles.map(file=><div className="memo-draft-file" key={file.link_id}><Paperclip size={14}/>{file.filename}{file.state!=="active" && <small>Upload incomplete</small>}<button type="button" onClick={()=>removeFile(file)}>Remove</button></div>)}
        <p className="memo-policy">Proposal approval does not authorise expenditure or project execution. Use the existing Finance, HR and Work processes for their respective approvals.</p>
      </fieldset>
    </form> : <div className={`memo-layout ${selected?"has-selection":""}`}>
      <aside className="memo-directory" aria-label={`Memos, ${unread} unread`}>
        {recoveredDraft?.form && <div className="memo-recovery-banner" role="status">
          <strong>Unfinished Memo saved on this device</strong>
          <button type="button" onClick={startNew}>Continue writing</button>
          <button type="button" onClick={discardRecoveredDraft}>Discard this copy</button>
        </div>}
        <label className="msg-search"><Search size={18}/><input type="search" aria-label="Search Memos" placeholder="Search memos" value={query} onChange={e=>setQuery(e.target.value)}/></label>
        <nav className="memo-filters" aria-label="Memo views">{[["all","All"],["unread","Unread"],["flagged","Flagged"]].map(([key,label])=><button type="button" key={key} aria-current={view===key?"page":undefined} onClick={()=>setView(key)}>{label}</button>)}
          <select aria-label="More memo views" value={["all","unread","flagged"].includes(view)?"":view} onChange={e=>setView(e.target.value)}><option value="" disabled>More</option>{[["archived","Archived"],["received","Received"],["sent","Sent"],["drafts","Drafts"],["awaiting","Awaiting Decision"],["completed","Completed / Closed"]].map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></nav>
        {loading && <p role="status">Loading Memos…</p>}
        {!loading && !error && !visible.length && <p>No Memos in this view.</p>}
        <div className="memo-conversation-list" aria-label="Memo conversations">{[...visible].sort((a,b)=>Date.parse(b.updated_at)-Date.parse(a.updated_at)).map(renderMemoRow)}</div>
        {rows.length===pageSize && <button type="button" className="memo-row" disabled={loading} onClick={()=>setPageSize(count=>count+50)}>Load earlier correspondence</button>}
      </aside>
      <article className="memo-reader" data-reading={active ? "" : undefined}>
        {selected && !active && !error && <p role="status">Opening Memo…</p>}
        {!selected && <div className="msg-empty"><h2>Your correspondence</h2><p>Read a Memo or create one to share a proposal, recommendation or document.</p></div>}
        {active && <>
          <header>
            <button className="mx-back" type="button" aria-label="Back to Memo list" onClick={()=>{if(canLeave())setSelected(null);}}><ArrowLeft size={18}/></button>
            <div className="mx-title"><h2>{memoCurrentSubject(active)}</h2>
              <button className={canDecide?"memo-status mx-decision":"memo-status"} onClick={()=>setExpanded(true)}>{canDecide?<>Needs your decision <ChevronRight size={14}/></>:MEMO_STATUS_LABELS[active.status]}</button>
            </div>
            <div className="thread-tools">
              <button type="button" aria-label="Flag memo on this device" aria-pressed={flagged(active.id)} onClick={()=>toggleFlag(active.id)}><Flag size={18}/></button>
              <button type="button" aria-label="Details" aria-expanded={expanded} onClick={()=>setExpanded(true)}><Info size={18}/></button>
              <button type="button" aria-label="More memo actions" onClick={()=>{setExpanded(true);requestAnimationFrame(()=>inspector.current?.querySelector(".memo-response button")?.focus());}}><Ellipsis size={18}/></button>
            </div>
          </header>
          <div className="memo-document" key={active.id}>
            {attachmentError && <p className="msg-error" role="alert">{attachmentError} <button type="button" onClick={()=>setReload(n=>n+1)}>Retry attachments</button></p>}

            <div className="memo-thread-timeline" aria-label="Memo conversation timeline">
              {timeline.map(entry=><section className="room-message memo-thread-entry" key={entry.type+":"+entry.id}>
                <div className="room-message-meta memo-thread-entry-heading">
                  <i aria-hidden="true">{entry.author===me.id?"Y":initials(name(entry.author))}</i>
                  <div><strong>{entry.author===me.id?"You":name(entry.author)}</strong>
                    <small>{["Original Memo","Reply"].includes(entry.title)?(entry.author===me.id?"To "+(active.sender_id===me.id?active.memo_recipients.filter(r=>r.kind==="to").map(r=>name(r.profile_id)).join(", "):name(active.sender_id)):"To you"):entry.title}</small>
                  </div>
                  <time title={messageTimestamp(entry.at)}>{inboxTime(entry.at)}</time>
                </div>
                <MemoBody body={entry.body || ""} openWork={openWork} openWeeklyPlan={openWeeklyPlan}/>
                {entry.files.length>0 && <div className="memo-thread-files"><OperationalMediaList compact files={entry.files}/></div>}
                <div className="mx-actions">
                  {canReply&&<button type="button" onClick={()=>responseBox.current?.focus()}><Reply size={16}/> Reply</button>}
                  {entry.body && entry.title!=="Unsent draft" && <button type="button" className="memo-forward" disabled={busy||!draftReady||!attachmentFilesReady&&!attachmentError} onClick={()=>beginForward({author:name(entry.author),at:entry.at,body:entry.body,subject:memoCurrentSubject(active),files:entry.files})}><Forward size={15}/> Forward</button>}
                </div>
              </section>)}
            </div>
          </div>
          <dialog ref={inspector} onClose={()=>setExpanded(false)} aria-label="Memo options" className="mx-dialog">
          <aside className="memo-attachments memo-thread-details" aria-label="Memo details">
            <button type="button" aria-label="Close memo details" onClick={()=>setExpanded(false)}><X size={18}/></button>
            <h3>Memo details</h3>
            <button type="button" onClick={()=>toggleFlag(active.id)}>{flagged(active.id)?"Remove flag":"Flag on this device"}</button>
            {active.status!=="draft"&&<button type="button" onClick={()=>{if(canLeave()){if(!markedUnread(active.id))toggleUnread(active.id);setExpanded(false);setSelected(null);}}}>Mark unread on this device</button>}{error&&<p role="alert">{error}</p>}
            {canDecide&&<label>Decision reason<textarea value={reason} maxLength={30000} onChange={e=>setReason(e.target.value)}/></label>}
            {active.status!=="draft"&&active.status!=="pending_decision"&&<button type="button" onClick={()=>toggleArchive(active.id)}><Archive size={16}/> {archived(active.id)?"Restore from archive":"Archive on this device"}</button>}
            {canReply&&<>{active.sender_id===me.id && !active.decision_required && <button type="button" disabled={busy} onClick={()=>respond("closed")}>Close correspondence</button>}</>}
            {active.status==="approved" && <div className="memo-project"><p>Approved in principle. Budget approval and implementation authority remain separate.</p>{active.project_id?<button type="button" onClick={()=>{setExpanded(false);openProject?.(active.project_id);}}>Open linked project</button>:canCreateProject && <><label>Project title<input value={projectName} maxLength={240} onChange={e=>setProjectName(e.target.value)}/></label><label>Shareable project summary<textarea rows={3} maxLength={4000} value={projectSummary} onChange={e=>setProjectSummary(e.target.value)}/></label><p>The project title and summary will be visible to authorised project participants. The original Memo and attachments remain restricted.</p><label>Project lead department<select value={projectUnit} onChange={e=>setProjectUnit(e.target.value)}><option value="">Choose department</option>{units.filter(u=>active.decision_scope!=="department"||u.id===active.unit_id).map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</select></label><button type="button" disabled={busy||!projectUnit||!projectName.trim()} onClick={createProject}>Create project from approved Memo</button></>}</div>}
            {startWorkFromMemo && !["draft","declined"].includes(active.status) && <div className="memo-response">
              <button type="button" disabled={busy} onClick={()=>startWorkFromMemo({
                title:(active.versions.filter(version=>version.sent_at).at(-1)?.subject||"Memo follow-up").slice(0,220),kind:"task",
              })}>Prepare a responsibility</button>
              <small>Review the details and choose the person responsible. Nothing is assigned yet.</small>
            </div>}
            <dl><dt>From</dt><dd>{name(active.sender_id)}</dd><dt>To</dt><dd>{active.memo_recipients.filter(r=>r.kind==="to").map(r=>name(r.profile_id)).join(", ") || "—"}</dd><dt>Cc</dt><dd>{active.memo_recipients.filter(r=>r.kind==="cc").map(r=>name(r.profile_id)).join(", ") || "—"}</dd><dt>Status</dt><dd>{MEMO_STATUS_LABELS[active.status]}</dd><dt>Attachments</dt><dd>{visibleAttachments.length}</dd></dl>
            <div className="memo-response">
            {active.sender_id===me.id && ["draft","changes_requested"].includes(active.status) && <button className="btn" type="button" disabled={busy||!attachmentFilesReady} onClick={()=>{setExpanded(false);editMemo(active);}}>{active.status==="draft"?"Continue draft":"Prepare revision"}</button>}
            {canDecide && <div className="memo-actions"><strong>Actions</strong><button type="button" className="btn" disabled={busy} onClick={()=>respond("approved")}>Approve proposal</button><button type="button" disabled={busy||!reason.trim()} onClick={()=>respond("changes_requested")}>Request changes</button><button type="button" disabled={busy||!reason.trim()} onClick={()=>respond("declined")}>Decline</button><small>Add a reason when requesting changes or declining.</small></div>}
            </div>
            <section className="memo-sidebar-attachments" aria-label="Memo attachments">
              <h4>Attachments ({visibleAttachments.length})</h4>
              <p>{visibleAttachments.length ? "Files are shown with their original message." : "No attachments"}</p>
            </section>
            <small>Only authorised participants can view this Memo. Decisions remain separately auditable.</small>
          </aside></dialog>
          {canReply && <section className="memo-reply-composer" aria-label="Reply to Memo">
            <textarea ref={responseBox} aria-label="Reply in this conversation" placeholder="Reply to thread…" rows={1} maxLength={30000} value={reply} disabled={busy} onChange={e=>setReply(e.target.value)}/>
            <button className="mx-send" aria-label="Send reply to thread" type="button" disabled={busy||!reply.trim()} onClick={()=>respond("reply")}><ArrowUp size={18}/></button>
          </section>}
        </>}
      </article>
    </div>}
  </section>;
}
