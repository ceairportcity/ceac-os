import { useState } from "react";

// Keep only opaque item IDs, scoped by organisation and viewer.
export function useMessageMarks(me, kind) {
  const key = ["ceac.messages",me.org_id,me.id,kind].join(":");
  const [marks,setMarks] = useState(()=>{
    try {
      const list=JSON.parse(localStorage.getItem(key));
      if(Array.isArray(list))return list;
    } catch { /* Storage may be disabled. */ }
    return [];
  });
  function toggle(id) {
    const next=marks.includes(id)?marks.filter(value=>value!==id):[...marks,id];
    setMarks(next);
    try {localStorage.setItem(key,JSON.stringify(next));} catch { /* Session only. */ }
  }
  return [id=>marks.includes(id),toggle];
}

export function inboxTime(value){
  if(!value)return "";
  const date=new Date(value), now=new Date();
  const opts={timeZone:"Africa/Accra"};
  const days=Math.floor(+now/86400000)-Math.floor(+date/86400000);
  if(days===0)return date.toLocaleTimeString("en-US",{...opts,hour:"numeric",minute:"2-digit"});
  if(days===1)return "Yesterday";
  return date.toLocaleDateString("en-GB",{...opts,...(days>1&&days<7?{weekday:"short"}:{day:"numeric",month:"short"})});
}
