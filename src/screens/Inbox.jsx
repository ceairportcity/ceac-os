import { useEffect, useRef, useState } from "react";
import { useMessageMarks, inboxTime } from "./messageTools";
import { House, ListChecks, Users, Folder, CalendarDays, Pin, Search, MessageSquare, MessagesSquare, Mail, PenSquare, Bell, MessageCircle } from "lucide-react";
import { supabase } from "../lib/supabase";
import Room from "./Room";
import Memos from "./Memos";
import Notifications from "./Notifications";
import { initials, messageTimestamp, roomContext } from "../lib/memos";
import "./MessagesWorkspace.css";

export default function Inbox({ me, navigation, go, openRoom, openItem,openWeeklyPlan, openProject, scheduleMeeting, startWorkFromMessage, openAnnouncements, initialView, onInitialViewHandled, notificationCounts, memoWorkContext, onMemoWorkContextHandled }) {
  const linkedMemo = new URLSearchParams(window.location.search).get("memo");
  const [section,setSection] = useState(memoWorkContext ? "memos" : new URLSearchParams(window.location.search).get("updates")==="1" ? "updates" : new URLSearchParams(window.location.search).get("room") ? "rooms" : "memos");
  const [rooms,setRooms] = useState([]), [selected,setSelected] = useState(null);
  const [actions,setActions] = useState([]), [actionsOpen,setActionsOpen] = useState(false);
  const [query,setQuery] = useState(""), [error,setError] = useState(""), [loading,setLoading] = useState(true);
  const [reload,setReload] = useState(0), [composeMemo,setComposeMemo] = useState(0);
  const [pinned,togglePin]=useMessageMarks(me,"pins");
  const [roomTotal,setRoomTotal]=useState(null);
  const [roomFilter,setRoomFilter]=useState("All");
  const [forward,setForward]=useState(null);
  const notifications=notificationCounts;
  const [loadedScope,setLoadedScope] = useState("");
  const scope = `${me.org_id}:${me.id}`;
  const request = useRef(0);
  const lastBackgroundLoad = useRef(0);
  const workspaceRef = useRef(null);
  const memoLeaveGuard = useRef(null);
  function switchSection(next) {
    if(section === "memos" && next !== section && memoLeaveGuard.current && !memoLeaveGuard.current())return;
    setActionsOpen(false);setSection(next);
  }
  const verified = loadedScope === scope;
  useEffect(() => { if(initialView) {setSection(["memos","rooms","updates"].includes(initialView)?initialView:"memos");onInitialViewHandled?.();} },[initialView]);
  useEffect(() => {
    // The Memo and Updates workspaces do not need the legacy Rooms directory.
    // Load Rooms only while viewing them (or explicitly inspecting work actions).
    if(section!=="rooms"&&!actionsOpen)return;
    let active = true; const serial = ++request.current;
    const controller=new AbortController();
    lastBackgroundLoad.current=Date.now();
    setLoading(true);setError("");
    (async () => {
      try {
        const [result,attention] = await Promise.all([section==="rooms" ? supabase.rpc("my_room_directory").abortSignal(controller.signal) : Promise.resolve({data:[],error:null}), supabase.rpc("my_work_attention_queue").abortSignal(controller.signal)]);
        if(result.error) throw result.error;
        if(attention.error && actionsOpen) throw attention.error;
        if(!active || serial !== request.current) return;
        if(section==="rooms") setRooms(result.data || []);
        const linkedRoom=new URLSearchParams(window.location.search).get("room");
        if(linkedRoom)setSelected((result.data||[]).find(room=>room.id===linkedRoom)||null);
        setActions(attention.error ? [] : (attention.data || []));setLoadedScope(scope);
        if(section==="rooms") setSelected(current => (result.data || []).find(room => room.id === current?.id) || null);
      } catch(failure) {
        if(active && serial === request.current) {setRooms([]);setLoadedScope(scope);setError(failure.message || "Rooms could not be loaded.");}
      } finally {if(active && serial === request.current)setLoading(false);}
    })();
    return () => {active=false;controller.abort();};
  },[scope,reload,section,actionsOpen]);
  useEffect(() => {
    const refresh=()=>{
      if(document.visibilityState!=="visible"||(section!=="rooms"&&!actionsOpen))return;
      if(Date.now()-lastBackgroundLoad.current<120000)return;
      lastBackgroundLoad.current=Date.now();
      setReload(n=>n+1);
    };
    window.addEventListener("focus",refresh);
    document.addEventListener("visibilitychange",refresh);
    const timer=window.setInterval(refresh,180000);
    return ()=>{
      window.removeEventListener("focus",refresh);
      document.removeEventListener("visibilitychange",refresh);
      window.clearInterval(timer);
    };
  },[section,actionsOpen]);
  useEffect(() => {
    const viewport=window.visualViewport;
    if(!viewport)return;
    const fit=()=>{
      const node=workspaceRef.current;if(!node)return;
      if(viewport.height < window.innerHeight-120){
        const top=Math.max(0,node.getBoundingClientRect().top-viewport.offsetTop);
        node.style.height=Math.max(160,viewport.height-top-8)+"px";node.style.minHeight="0";
      }else{node.style.removeProperty("height");node.style.removeProperty("min-height");}
    };
    viewport.addEventListener("resize",fit);viewport.addEventListener("scroll",fit);fit();
    return()=>{viewport.removeEventListener("resize",fit);viewport.removeEventListener("scroll",fit);};
  },[]);
  const visibleRooms = verified ? rooms.filter(room => `${room.name || ""} ${room.last_body || ""}`.toLowerCase().includes(query.toLowerCase()))
    .filter(room=>roomFilter==="All"||(roomFilter==="Pinned"?pinned(room.id):Number(room.unread_count)>0))
    .sort((a,b)=>Number(pinned(b.id))-Number(pinned(a.id))) : [];
  const shortcuts=[["home",House],["work",ListChecks],["team",Users],["projects",Folder],["calendar",CalendarDays],["announcements",Mail],["messages",MessageSquare]];
  return <div ref={workspaceRef} className="msg-workspace mx" style={{"--exec-purple":"#1678c9"}}>
    <nav className="mx-rail" aria-label="Primary navigation">
      <button className="mx-brand" aria-label="CEAC navigation" onClick={()=>setActionsOpen(!actionsOpen)}>C.</button>
      {shortcuts.map(([key,Icon])=>{
        const item=navigation?.find(n=>n.key===key||n.key.endsWith("-"+key));
        if(navigation&&!item&&key!=="announcements")return null;
        const label=item?.label||key;
        return <button type="button" key={key} aria-label={label} title={label} aria-current={key==="messages"?"page":undefined}
          onClick={()=>key==="messages"?switchSection("memos"):key==="announcements"?openAnnouncements?.():go?.(item?.key)}><Icon size={21}/></button>
      })}
      <button className="mx-self" aria-label="Workspace menu" onClick={()=>setActionsOpen(!actionsOpen)}>{initials(me.full_name)}</button>
    </nav>
    <header className="msg-head">
      <h1 aria-label="Messages"><button type="button" title="Work actions, announcements and navigation" aria-label="Messages · Work actions" aria-expanded={actionsOpen} onClick={()=>setActionsOpen(open=>!open)}>Messages</button></h1>
    <nav className="msg-sections" aria-label="Messages sections">
      <button type="button" aria-label="Memos" aria-current={section === "memos" ? "page" : undefined} onClick={()=>switchSection("memos")}><Mail size={18}/> Memos {notifications?.memo>0 && <span aria-hidden="true" className="ceac-notification-badge mx-count">{notifications.memo>99?"99+":notifications.memo}</span>}</button>
      <button type="button" aria-label="Rooms" aria-current={section === "rooms" ? "page" : undefined} onClick={()=>switchSection("rooms")}><MessagesSquare size={18}/> Rooms {notifications?.room>0 && <span aria-hidden="true" className="ceac-notification-badge mx-count">{notifications.room>99?"99+":notifications.room}</span>}</button>
    </nav>
      <div>
        <button type="button" aria-label={notifications?.count?`Updates, ${notifications.count} unread`:"Updates"} className={notifications?.count?"mx-dot":""} aria-pressed={section==="updates"} onClick={()=>switchSection("updates")}><Bell size={18}/></button>
        <button type="button" aria-label="New Memo" className="mx-primary" onClick={()=>{setActionsOpen(false);setSection("memos");setComposeMemo(1);}}><PenSquare size={18}/>New memo</button>
      </div>
    </header>
    {actionsOpen && <div className="room-picker-panel" aria-label="Work actions">
      <button type="button" onClick={()=>setActionsOpen(false)}>Close</button>
      <button type="button" onClick={openAnnouncements}>Announcements</button>
      {navigation?.map(item=><button key={item.key} type="button" onClick={()=>go(item.key)}>{item.label}</button>)}
      <strong>Work actions</strong>
      {!verified && <span>Loading…</span>}
      {verified && <>
      {actions.map(action=><button type="button" key={`${action.action_kind}:${action.work_item_id}:${action.action_at}`} onClick={()=>openItem?.(action.work_item_id)}>
        <strong>{action.work_ref} · {action.work_title}</strong><span>{{new_assignment:"New assignment",returned_work:"Correction required",review_required:"Review required",routine_due:"Routine due"}[action.action_kind] || action.action_kind.replaceAll("_"," ")}</span>
      </button>)}{!actions.length && <p>No work action is waiting.</p>}</>}
    </div>}

    {section === "updates" ? <Notifications key={scope} me={me} notificationCounts={notificationCounts} /> : section === "memos" ? <Memos key={scope} me={me} composeRequest={composeMemo} onComposed={()=>setComposeMemo(0)} forward={forward?.scope===scope?forward:null} clearForward={()=>setForward(null)} initialMemoId={linkedMemo} openProject={openProject} openWork={openItem} openWeeklyPlan={openWeeklyPlan} startWorkFromMemo={startWorkFromMessage} leaveGuard={memoLeaveGuard} relatedWork={memoWorkContext} onRelatedWorkHandled={onMemoWorkContextHandled}/>
      : <div className={`msg-layout ${selected && verified ? "has-selection" : ""}`}>
        <aside className="msg-directory" aria-label="Rooms">
          <label className="msg-search"><Search size={18}/><input type="search" aria-label="Search Rooms" placeholder="Search rooms" value={query} onChange={e=>setQuery(e.target.value)}/></label>
          <nav className="memo-filters" aria-label="Room views">{["All","Unread","Pinned"].map(label=><button type="button" key={label} aria-current={roomFilter===label?"page":undefined} onClick={()=>setRoomFilter(label)}>{label}</button>)}</nav>
          {error && verified && <p role="alert">{error}<button type="button" onClick={()=>setReload(n=>n+1)}>Retry Rooms</button></p>}
          {loading && !verified && <p role="status">Loading Rooms…</p>}
          {visibleRooms.map(room=><button type="button" className={`msg-row ${selected?.id === room.id ? "selected" : ""}`} key={room.id}
            aria-current={selected?.id===room.id ? "true" : undefined} onClick={()=>setSelected(room)}>
            <i aria-hidden="true">{initials(room.name?.replace(/\band\b/gi," "))}</i>
            <span>{Number(room.unread_count)>0&&<em aria-label={room.unread_count+" unread messages"}/>}<b>{room.name||"Room"}</b><time>{inboxTime(room.last_at)}</time></span>
            <small className="memo-preview">{room.last_body ? room.last_author && !/^CEAC member$/i.test(room.last_author) ? `${room.last_author}: ${room.last_body}` : room.last_body : "No messages yet"}</small>
            {(pinned(room.id)||roomTotal?.id===room.id&&roomTotal.count>0)&&<span className="mx-info">{pinned(room.id)&&<Pin size={14}/>}{roomTotal?.id===room.id&&roomTotal.count>0&&<><MessageCircle size={14}/>{roomTotal.count}{roomTotal.more?"+":""}</>}</span>}
          </button>)}
          {!loading && !error && !visibleRooms.length && <p>No Rooms match this view.</p>}
        </aside>
        <section className="msg-conversation" aria-label="Selected Room">
          {selected && verified ? <Room key={`${scope}:${selected.id}`} me={me} embedded onCount={setRoomTotal} pinned={pinned(selected.id)} togglePin={()=>togglePin(selected.id)}
            onForward={item=>{setForward({...item,scope});setSelected(null);setSection("memos");}} context={roomContext(selected)}
            back={()=>{setSelected(null);setReload(n=>n+1);}} openItem={openItem} openProject={openProject} scheduleMeeting={scheduleMeeting}
            openAnnouncements={openAnnouncements} startWorkFromMessage={startWorkFromMessage}
            onRoomChange={openRoom} onMessagesChanged={()=>setReload(n=>n+1)}/>
            : <div className="msg-empty"><MessageSquare size={26}/><h2>Your Rooms</h2><p>Select a Room to read or join its conversation.</p></div>}
        </section>
      </div>}
  </div>;
}
