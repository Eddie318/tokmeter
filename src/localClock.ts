import { useEffect, useState, useSyncExternalStore } from "react";
import { useLocalClock } from "./Tokmeter";

type Clock = { ms:number; count:number; total:number; driver:string; end:number;
  textMs?:number; textTokens?:number; stream?: number };
type Index = Record<string,Clock>;
const empty: Index = {};
let index = empty;
let previous = "";
let timer: ReturnType<typeof setInterval> | undefined;
const listeners = new Set<()=>void>();
let pending = false;
async function refresh(){
  if (pending || document.hidden) return;
  pending = true;
  try {
    const res = await fetch("/tokmeter-local.json",{cache:"no-store",credentials:"omit"});
    const data = res.ok ? await res.text() : "{}";
    if(data.length > 250000 || data === previous) return;
    const parsed = JSON.parse(data);
    if(!parsed || typeof parsed !== "object" || Array.isArray(parsed))return;
    index = parsed;
    previous = data;
    listeners.forEach(fn=>fn());
  } catch { /* Optional desktop data is absent. */ }
  finally { pending=false; }
}
function subscribe(fn:()=>void){
  listeners.add(fn);
  if(!timer){
    void refresh();
    timer=setInterval(refresh,10000);
    document.addEventListener("visibilitychange",refresh);
  }
  return ()=>{
    listeners.delete(fn);
    if(!listeners.size){
      clearInterval(timer);timer=undefined;
      document.removeEventListener("visibilitychange",refresh);
    }
  };
}
const noop = ()=>()=>{};
const current = ()=>index;
export function useTiming(identity?:string){
  const [enabled]=useLocalClock();
  const active = enabled && !!identity && location.protocol==="t3code:" && location.hostname==="app";
  const all = useSyncExternalStore(active ? subscribe : noop,current);
  const [hash,setHash]=useState<{identity:string;key:string}>();
  useEffect(()=>{
    if(!active||!identity||!crypto.subtle)return;
    let live=true;
    void crypto.subtle.digest("SHA-256",new TextEncoder().encode(identity)).then(buf=>{
      const key=Array.from(new Uint8Array(buf),b=>b.toString(16).padStart(2,"0")).join("");
      if(live)setHash({identity,key});
    });
    return ()=>{live=false};
  },[active,identity]);
  return active && hash && hash.identity===identity ? all[hash.key] : undefined;
}
