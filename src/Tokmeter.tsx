import { lazy, Suspense } from "react";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Schema from "effect/Schema";
import { useLocalStorage } from "../../hooks/useLocalStorage";

import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

import type { Reading } from "./tokenSpeed";
import { TriangleAlertIcon } from "lucide-react";
import { useLocale } from "gt-react";
import { labels } from "./labels.ts";
export function useSpeedLabels() {
  return labels(useLocale());
}

export function useLocalClock(){
  return useLocalStorage("tokmeter.requestClock.v1",true,Schema.Boolean);
}
export function useTokenSpeed() {
  return useLocalStorage("tokmeter.showSpeed.v1", true, Schema.Boolean);
}
export function SpeedReading({
  value,
  inline = false,
  previous = false,
}: {
  value: Reading | null;
  inline?: boolean;
  previous?: boolean;
}) {
  const l = useSpeedLabels();
  if (!value?.total) return null;
  const { seconds, tps } = value;
  const speed = value.combined
    ? "≈ " + (tps < 0.05 ? "<0.1" : tps.toFixed(1)) + " tok/s"
    : value.total.toLocaleString(l.locale) + " tok";
  const label = previous ? l.previous : value.local ? l.requests : value.providerAverage ? l.average : value.combined ? l.speed : l.output;
  const warning = !value.combined
    ? null
    : value.estimate?.concurrent
      ? l.concurrent
      : value.buffered && !value.estimate && !value.local
        ? l.burst
        : null;
  const rows = [
    [l.model, value.model],
    [l.calls, value.local?.count],
    [l.bodyTokens, value.local?.textRate ? "≈ "+value.local.textRate.toFixed(1)+" tok/s" : null],
    [l.streamTokens, value.local?.streamRate ? "≈ "+value.local.streamRate.toFixed(1)+" tok/s" : null],
    [l.textRate, value.visible ? "≈ " + value.visible.cps.toFixed(1) + l.chars : null],
    [l.output, value.total.toLocaleString(l.locale) + l.unit],
    [
      l.reasoning,
      value.reasoning == null ? null : value.reasoning.toLocaleString(l.locale) + l.unit,
    ],
    [l.time, value.combined ? seconds.toFixed(2) + l.second : null],
    [l.excluded, value.estimate ? (value.estimate.excluded / 1000).toFixed(2) + l.second : null],
    [l.first, value.firstText != null ? value.firstText.toFixed(2) + l.second : null],
  ] as const;
  return (
    <div
      className={
        inline
          ? "flex items-center gap-1 text-sm leading-relaxed text-muted-foreground"
          : "flex items-center justify-between px-4 pb-2 text-xs text-muted-foreground"
      }
    >
      <span aria-hidden="true">{inline ? "·" : label}</span>
      <Tooltip>
        <TooltipTrigger
          render={
            <button
              type="button"
              aria-label={label + " " + speed + (warning ? " · " + warning : "")}
              className="inline-flex cursor-help items-center gap-1 whitespace-nowrap rounded px-1 tabular-nums hover:bg-accent hover:text-foreground focus-visible:ring-2"
            />
          }
        >
          {value.providerAverage && (inline || previous) ? l.average + " " : ""}{speed}
        </TooltipTrigger>
        <TooltipPopup>
          <div
            lang={l.locale}
            className="grid w-64 max-w-full gap-2 py-1 text-xs leading-relaxed tabular-nums"
          >
            <strong>
              {label} · {speed}
            </strong>
            {value.combined && (
              <div className="tabular-nums" data-tokmeter-formula="">
                {value.total.toLocaleString(l.locale)} tok ÷ {seconds.toFixed(2)} s {speed}
              </div>
            )}
            {warning && (
              <div className="flex items-start gap-1.5">
                <TriangleAlertIcon
                  aria-hidden="true"
                  className="mt-0.5 size-3.5 shrink-0 text-amber-500"
                />
                <span>{warning}</span>
              </div>
            )}
            <dl className="grid gap-1 border-t border-border/60 pt-2">
              {rows.map(
                ([name, data]) =>
                  data != null && (
                    <div key={name} className="flex items-baseline justify-between gap-3">
                      <dt className="shrink-0 text-muted-foreground">{name}</dt>
                      <dd className="min-w-0 wrap-anywhere text-right">{data}</dd>
                    </div>
                  ),
              )}
            </dl>
            <div className="text-muted-foreground">
              {value.local ? (value.ref?.driver==="codex" ? l.codexClock : l.claudeClock) : value.deferred
                ? l.expand
                : !value.combined
                  ? l.missing
                  : value.estimate
                    ? (value.providerAverage ? l.averageNote : l.estimate)
                    : value.overlap
                      ? l.overlap
                      : l.native}
            </div>
          </div>
        </TooltipPopup>
      </Tooltip>
    </div>
  );
}
const Side = lazy(() => import("./SpeedViews").then((m) => ({ default: m.SidebarSpeed })));
const Inline = lazy(() => import("./SpeedViews").then((m) => ({ default: m.TurnSpeed })));
export function SidebarSpeed(props: { scope: ScopedThreadRef }) {
  const [enabled] = useTokenSpeed();
  return enabled ? (
    <Suspense fallback={null}>
      <Side {...props} />
    </Suspense>
  ) : null;
}
export function TurnSpeed(props: { scope: ScopedThreadRef | null; runId: string }) {
  const [enabled] = useTokenSpeed();
  return enabled ? (
    <Suspense fallback={null}>
      <Inline {...props} />
    </Suspense>
  ) : null;
}
