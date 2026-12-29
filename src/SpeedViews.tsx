import { useEffect, useRef } from "react";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useQuietThreadProjection } from "../../state/entities";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { delivery } from "../../../../../packages/client-runtime/src/state/tokenWindows.ts";
import { useTiming } from "./localClock";
import { measure, refine } from "./tokenSpeed";
import { useSpeedLabels, SpeedReading } from "./Tokmeter";

export function SidebarSpeed({ scope }: { scope: ScopedThreadRef }) {
  const p = useQuietThreadProjection(scope)?.projection;
  const l = useSpeedLabels();
  const latest = p?.runs.findLast((r) => r.status === "completed");
  const load = useAtomCommand(threadEnvironment.loadEarlierHistory, { reportFailure: false });
  const attempted = useRef(new Set<string>());
  const anchor = latest && p?.turnItems.find((i) => i.runId === latest.id && i.deferredWork);
  const id = anchor?.id;
  const cursor = anchor?.deferredWork?.cursor;
  const { environmentId, threadId } = scope;
  useEffect(() => {
    if (!id || !cursor) return;
    const key = JSON.stringify([environmentId, threadId, id, cursor]);
    if (attempted.current.has(key)) return;
    attempted.current.add(key);
    void load({ environmentId, input: { threadId, workAnchorId: id } });
  }, [environmentId, threadId, id, cursor, load]);
  const value = p && latest
    ? measure(p, latest.id, (id) => delivery(scope.environmentId, scope.threadId, id))
    : null;
  const clock=useTiming(value?.ref?.identity);
  if (!p) return null;
  if (!value?.total)
    return (
      <div
        className="flex justify-between px-4 pb-2 text-xs text-muted-foreground"
        title={l.waiting}
      >
        {l.speed}
        <span>{p.runs.at(-1)?.status === "running" ? l.pending : l.empty}</span>
      </div>
    );
  return <SpeedReading value={refine(value,clock)} previous={latest !== p.runs.at(-1)} />;
}
export function TurnSpeed({ scope, runId }: { scope: ScopedThreadRef | null; runId: string }) {
  const p = useQuietThreadProjection(scope)?.projection;
  const value = p && scope ? measure(p,runId,(id)=>delivery(scope.environmentId,scope.threadId,id)) : null;
  const clock = useTiming(value?.ref?.identity);
  return <SpeedReading inline value={refine(value,clock)} />;
}
