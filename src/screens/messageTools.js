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
