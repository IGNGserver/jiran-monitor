# Android home-screen widgets

Five widget receivers expose the Hub's headline numbers without making the
launcher a second copy of the app. The surface is deliberately **read-mostly**:
it answers "what is happening right now?" and sends the user to the page that can
change something.

## The family

| Widget | Sizes | Answers | Default tap target |
| --- | --- | --- | --- |
| Today | 2×2, 4×2 | How much did I use today, and how does it compare with yesterday? | Overview |
| Limits | 2×2, 4×2 | Which quota is closest to running out, and when does it reset? | Service status |
| Trend | 4×2 | What has the last seven days looked like? | Analytics › Trends |
| Dashboard | 4×4 | Everything above in one card. | Overview |
| Top Models | 4×2, 4×3 | Which models have the highest token usage today, and what did they cost when exact cost is available? | Analytics › Models |

The 2×2 variants answer exactly one question. The 4×2 variants add the second
layer (footer totals, three quota rows, a labelled chart). The launcher decides
the cell size; `WidgetSizing` maps the measured `minWidth/minHeight` to the
layout, and `onAppWidgetOptionsChanged` re-renders on a resize.

## Data path

```
Hub /api/stats/summary (+ /api/rates when the display currency is not USD)
        │  fallback: /api/stats on a Hub without statsSummary
        ▼
WidgetSnapshotMapper  (pure Kotlin, DTO → small document)
        ▼
WidgetSnapshotStore   (app-private JSON, atomic write)
        ▼
WidgetRenderer        (RemoteViews + Canvas bitmaps)
```

`/api/stats/summary` is the same aggregate the in-app first paint uses and
already contains `periods`, `limits` and `historyPreview`, so one request feeds
all five cards. Its `fleetTimeZone` also selects the snapshot's local day, falling
back to the device zone only when the Hub does not advertise one. The snapshot keeps:

- today / month / all-time tokens and USD cost, plus an aggregate estimate flag;
- today's five highest-token models and their exact USD cost when the snapshot
  provides it (`modelsCaptured` distinguishes an old document from an empty day);
- yesterday and the trailing seven dates with an explicit report flag and the reporting time zone;
- one row per quota account, reduced to the highest-used window, with status,
  reset instant, balance fallback and a stable id;
- fleet online/total, display currency/rate, capture time, last attempt, error.

A missing date gets a dash in the chart. A reported zero has no column and
counts toward the daily average. The seven-day summary states how many days
contributed when coverage is partial. Old snapshot rows with both values zero
have ambiguous provenance and stay unknown until a fresh report arrives.
The document is the only render source. A killed process, a launcher restart or
an unreachable Hub therefore still shows the last known numbers with an honest
"updated X ago" line.

## Refresh

- One `WorkManager` periodic request for all widget instances, default 30
  minutes, configurable 15/30/60/180. `updatePeriodMillis` is 0 in every
  appwidget info so the platform alarm and WorkManager cannot double-fire.
- A network-connected constraint and exponential backoff; the platform may defer
  the run under Doze, and the UI says so rather than pretending to be live.
- A one-shot at 00:05 in the reporting time zone. The renderer also compares the snapshot's
  captured date with today in the same zone. Only the previous date is labelled "昨日数据".
- Adding a card, tapping refresh, or a successful foreground refresh publishes
  immediately. The foreground `HubViewModel` debounces SSE-driven publishes so a
  burst of frames writes one snapshot.
- No SSE in a widget: the stream belongs to a foreground screen.

## Rendering

RemoteViews renders native text for font scaling and accessibility. Canvas bitmaps
supply the surface, seven-day chart, quota ring and progress bars. The render path
resolves the installed presentation and uses its colour scheme and semantic status colours.
The [Mochi default](android-mochi.md) takes its system accent from the wallpaper on Android 12
and later and uses indigo on older devices. Classic Material retains its dynamic colour scheme. ColorOS uses its own accent and surface roles. The launcher
picker uses platform placeholders. Run `npm run verify:android` for static colour
checks and verify wallpaper combinations on a device.

## States

Every card distinguishes:

- **Fresh** — snapshot within two refresh intervals and captured today.
- **Stale** — older than two intervals, or captured on a previous day.
- **Offline** — the latest attempt failed but a previous document exists.
- **Empty** — configured, no document yet.
- **Unconfigured** — no Hub URL/secret.

Status is always text plus colour. A quota status word (expired credential,
provider rate-limit, fetch failure) replaces the useless percentage and removes
the progress fill instead of rendering a stale gauge.

## Privacy and security

- The snapshot contains aggregate numbers and display labels (provider, account,
  plan) only; no credential, token or secret ever leaves `ConnectionStore`.
- The refresh/metric receiver is non-exported. Its `PendingIntent`s are explicit
  and immutable. Whole-card taps carry a route name, not a URL or credential.
- "Hide cost" is global: all cards and configuration previews mask amounts
  with `••••`, including quota balances. Trend and Dashboard use token counts
  for plots and spoken summaries while this setting is active. The stored
  metric is preserved. Token and cost taps select the named metric explicitly.

## Verification

- JVM tests pin the mapper (periods, yesterday, reporting gaps, window choice,
  quota ordering, failure retention), copy/status decisions, and size
  breakpoints. Compose is not loadable in this suite, which is why the mapper and
  `WidgetCopy` are free of Compose types.
- `:app:assembleDebug` proves the manifest, five `appwidget-provider` XML files
  and all RemoteViews layouts link.
- Visual checks still need a launcher: light/dark, 2×2 vs 4×2 vs 4×4, resize,
  font scale, offline state, long-press reconfigure and the pinned-widget flow
  from 更多 → 小组件.
