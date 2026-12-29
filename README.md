# Tokmeter for T3 Code

[简体中文](README.zh-CN.md) · v0.1.0-beta.4

**Unofficial custom frontend patch for T3 Code desktop.** Independent of T3 Tools, Inc., which does not endorse or maintain this project.

See estimated output tokens per second beside each completed turn and in the Context section of the sidebar. Hover or focus the number for the model, counts, timing and any warnings. Chinese locales use Simplified Chinese. Other locales use English.

![Tokmeter in the T3 Code timeline and sidebar](docs/tokmeter.gif)

*Recorded with the T3 Code test app using sample conversation and timing data.*

## What if a tool takes seven seconds longer?

![A synthetic turn with a 3s then 10s tool call. The measured rate stays at 100 tok/s.](docs/turn-en.gif)

The diagram and the actual tooltip component share one synthetic fixture. The turn starts one second before the provider clock, so the work summary includes one extra second.

**700 output tokens ÷ (10 provider seconds − 3 tool seconds) ≈ 100 tok/s.** Reasoning takes 2s and text takes 5s. The 200 reasoning tokens are already in the 700. Extend the tool call to 10s and the denominator is still 17 − 10 = 7s. Using the whole provider clock would drop the rate from 70.0 to 41.2.

### How much can timing change the result?

| Change to the same turn | Estimate | Why |
| --- | ---: | --- |
| Tool takes 3, 10, 30 or 60 seconds | 100.0 tok/s | Known exclusive pauses are excluded |
| Add one unreported second | 87.5 tok/s | 700 ÷ 8 |
| Add three unreported seconds | 70.0 tok/s | 700 ÷ 10 |

Run `npm test` to reproduce all 4 × 3 synthetic cases. A client cannot reliably separate hidden queueing, input processing and network time. Removing all time before the first visible text can discard reasoning time and inflate the rate.

**Replay coverage.** During development we reconstructed inputs from 33 historical CLI traces (17 Codex, 8 Claude, 8 DeepSeek). Two had complete reasoning and text intervals. The other 31 used approximate CLI event boundaries. Recalculation checks the arithmetic only. We had no independent server decode clock. Private traces are excluded.

[Estimator](src/tokenSpeed.ts) · [Test cases](tests/speed.test.mjs) · [T3 usage contract](https://github.com/pingdotgg/t3code/blob/f639fc460d0caf1ef154575f172d4320dced6e48/packages/contracts/src/providerRuntime.ts#L56-L85) · [NVIDIA AIPerf streaming metrics](https://docs.nvidia.com/aiperf/reference/ai-perf-metrics-reference)

## Try it locally

Target: [0.1.19-nightly.20261228.6952](https://github.com/pingdotgg/t3code/tree/f639fc460d0caf1ef154575f172d4320dced6e48). Other desktop versions may be incompatible. A custom frontend can access your conversations and desktop actions. Review the patch and scripts before loading it.

Tested on macOS with Node 24.23.0 and npm. Upstream may warn that it prefers Node 26.15.1. Install Bash, Git, curl, tar and rsync. The first build downloads the pinned upstream archive and dependencies. Allow several GB of free space.

```sh
npm ci --ignore-scripts
npm test
npm run build
npm run smoke  # optional, needs Google Chrome
```

1. In the desktop app, choose **View → Use Custom Frontend…** and select the generated **dist** folder containing index.html. Keep the folder in place.
2. Under **Settings → Appearance**, toggle **Token speed (TPS)**. Enable Context for the sidebar reading.
3. To undo, choose **View → Restore Bundled Frontend** before removing the folder. Rebuilding a selected folder can reload the app. Desktop updates do not update this patch.

## Optional local request timing

After building, run `node scripts/clocks.mjs dist --watch` with Node 24.23+ on the same Mac. Use your selected frontend directory in place of `dist`. Toggle **Prefer local request timing** in Appearance. Ctrl+C stops collection. Remove `tokmeter-local.json` from that directory to clear the saved samples.

**Automatic collection on macOS** is optional. Stop any manual watcher first. Run `npm run autostart -- install dist` from the checkout, using the directory selected in T3 Code. Run `npm run autostart -- remove` to uninstall without deleting samples.

The per-user LaunchAgent checks every 15 seconds for T3 Code or Nightly and the selected directory. Collection stops within about 10 seconds of quitting the app. The Appearance toggle controls whether the UI uses these samples. To stop background collection, uninstall the agent. Rerun installation after changing the frontend path, Node executable or collector version.

Codex uses the client WebSocket request marker through the last output item. Claude adds each reported first-event latency to its message stream. Both include response latency and omit gaps between requests. Neither measures server decode time. Hover for Codex text-only speed or Claude stream-only speed when available. Missing logs or unmatched usage leave the original estimate in place.

The helper reads T3 provider logs (which can contain conversation data), thread IDs from T3 state and Codex diagnostic logs locally. It checks every 10 seconds and stores up to 512 samples from the last 48 hours with hashed identifiers, driver, timing and counts. No listener or upload. Keep the selected directory private.

## Reading the numbers

**Turn avg** means the full reported provider time was used without deducting pauses. Hidden tools and waiting can lower it. **Text only** in the tooltip counts Unicode code points in assistant messages (including Markdown) per second of their combined non-overlapping intervals. This excludes gaps between messages, not pauses inside them. It skips incomplete, known buffered or short samples (under 20 characters or one second). Compare similar tasks in the same language. Different tokenizers need not assign the same token count to the same text.

- **≈ tok/s** divides the main agent's reported output (including reported reasoning once and possibly tool arguments) by estimated generation seconds. No language multiplier. The sidebar may show the last completed turn during a new run.
- With complete OpenCode reasoning and text intervals and no tools, overlapping time counts once. Otherwise the estimator can use provider timing minus known tool and wait intervals, retaining observed overlapping output. Prompt processing, unreported stalls, buffering and concurrent tools can skew estimates. Time to first visible text is a separate measurement.
- **tok** alone means timing is insufficient. Expand the work summary to load missing events. Missing usage can leave a turn blank. Compare turns on the same provider and timing method.

## Development and privacy

After building, run `TOKMETER_DEMO=1 npm run smoke` with Chrome and FFmpeg installed to regenerate both GIFs.

Tokmeter adds no telemetry or external inference requests. It uses existing usage and event data, keeps live timing samples in memory and saves the display preference locally. Normal upstream networking still applies. Tests use synthetic turns. Never attach real conversations or private logs to reports.

To update the base, review scripts/upstream.env, verify the new source and checksum independently, refresh patches/integration.patch and rerun all checks. The build replaces .work/t3. A checksum mismatch stops the build. Inspect the archive before removing a stale cache. Run `npm run bundle` with zip and shasum to create a source-only ZIP and checksum in artifacts/. CI verifies and archives source only.

[MIT](LICENSE) · [Upstream MIT notice](NOTICE) · [Trademark policy](https://github.com/pingdotgg/t3code/blob/f639fc460d0caf1ef154575f172d4320dced6e48/TRADEMARK.md). Keep the branded local build private. The source archive excludes the upstream application, logos and compiled frontend.
