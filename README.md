# KRIKBUZZ LIVE

Real-time Test cricket match centre built with React 19, Vite, Tailwind CSS v4, Zustand, Express, Mongoose (MongoDB + persistent local fallback), Socket.IO (`/ws`), Redis Pub/Sub adapter, Google Gemini API (`@google/genai`), and Progressive Web App (PWA) offline support.

---

## 1. Features

### Core Requirements (M1–M7 & G1)
- **M1 · Auth & RBAC:** JWT authentication, `bcryptjs` password hashing, public fan signup (`role: 'fan'` enforced server-side), admin bootstrap via env vars or one-time setup endpoint, and strict `requireAuth` / `requireAdmin` middleware.
- **M2 · Cricket Data & Deterministic Scoring:** Atomic monotonically increasing sequence allocator per match (`seq`), persist-before-broadcast writes, legal-ball over calculations (excluding wides & no-balls), extras breakdown (wides, no-balls, byes, leg-byes), strike rotation, wickets, fall of wickets, partnerships, and innings rollover.
- **M3 · Real-Time Delivery Engine (`/ws`):** Socket.IO WebSocket-compatible endpoint with room isolation (`match:<id>`), `matchId` & `since` cursor handshake, serialized batched replay (500/batch) with per-socket replay barriers, live event buffering/deduplication, heartbeats (`pingInterval: 10000`, `pingTimeout: 8000`, app `heartbeat`/`heartbeat:ack`), orphan barrier cleanup, and Redis Pub/Sub cross-instance fanout.
- **M4 · Continuous Simulator:** Automatic `demo` match simulator running continuously at `<= 3000ms` cadence (`SIMULATOR_INTERVAL_MS`, default `2600ms`), following real cricket laws.
- **M5 · Over Predictions & Leaderboard:** One prediction per fan per innings and over (`0-5`, `6-10`, `11+`), atomic lock when the over starts, duplicate rejection (`409`), deterministic `10 / 3 / 0` scoring with atomic settlement (`scorePredictionAtomically`), streaks, and live Socket.IO leaderboard updates.
- **M6 · Fan Chat & Moderation:** Persistent match-specific chat, server-side 5 messages / 10 seconds rate limiting (`429`), HTML sanitization, rule + Gemini-powered moderation blocking abusive content with HTTP `422` (with safe fallback when Gemini is unavailable), message reporting, personal mute/unmute, and admin mute/unmute.
- **M7 · Grounded Gemini AI Layer:** Server-side only (`@google/genai` `ai.interactions.create` with `store: false`):
  - Non-blocking single-line **Ball Commentary** (template fallback).
  - Grounded **Ask the Match** using DB aggregation (`$facet`) before answering, separating verified `facts` from `analysis`, and refusing out-of-scope queries.
  - **Chat Moderation** with deterministic Layer 1 rules + Gemini Layer 2 + safe fallback.
  - **AI Innings Summary** (3 factual highlights from stored innings data).
  - **AI Cricket Analyst** briefing separating facts from tactical analysis.
- **G1 · PWA Offline Scorecard & Wicket Notifications:** Installable Web App Manifest + icons, `virtual:pwa-register` auto-update service worker, Workbox `NetworkFirst` runtime caching for match snapshots/innings/players/analytics, `localStorage` offline scorecard cache, offline/reconnecting indicators, and opt-in browser/PWA **Wicket Alerts** via `ServiceWorkerRegistration.showNotification` (with `Notification` fallback + in-app toast banner).

### Real-World Live Cricket Platform & Isolated Demo Arena
- **SportScore Primary + CricketData Fallback (`server/services/cricket/`):** Uses **SportScore** (`https://sportscore.com/api/v1`, `User-Agent: KrikbuzzLive/1.0`, **no API key required**) as the primary real-world cricket data provider, retaining **CricketData.org** (`CRICKET_API_KEY`) strictly as a quota-guarded fallback. Modular services: `sportScoreProvider.ts`, `cricketDataProvider.ts`, `cricketProviderManager.ts`, `matchNormalizer.ts`, `cricketCacheService.ts` (Redis + memory tiered TTL cache & singleflight coalescing), and `cricketQuotaManager.ts` (shared daily budget counters, adaptive polling, HTTP 429 `Retry-After` handling, and circuit breaker). Every SportScore view includes clickable **Powered by SportScore** attribution.
- **Endpoints Added:** `GET /api/matches/search?q=...`, `GET /api/teams/:slug?limit=5`, `GET /api/admin/providers`, `PATCH /api/admin/providers/config`, and `POST /api/admin/providers/sync` (admin RBAC enforced).
- **SportScore Env Vars:** `SPORTSCORE_BASE_URL`, `SPORTSCORE_USER_AGENT`, `SPORTSCORE_POLL_LIVE_MS` (60000), `SPORTSCORE_POLL_MATCH_MS` (30000), `SPORTSCORE_POLL_IDLE_MS` (900000), `SPORTSCORE_DAILY_BUDGET` (8000), `CRICKET_PRIMARY_PROVIDER` (`sportscore`), `CRICKET_FALLBACK_PROVIDER` (`cricketdata`).
- **Strict Real vs Simulation Isolation:** The main homepage (`/`) and real-world views (`/live`, `/upcoming`, `/results`, `/series`, `/analytics`, `/match/:id`) display **only verified provider records**. When healthy with zero live fixtures, the UI displays `"No Live Matches Right Now"`. When ball-by-ball deliveries are unavailable, real matches display verified innings scores/scorecards plus `"Ball-by-ball data is unavailable for this match."` and never synthesize fake balls, commentary, or predictions.
- **Isolated Demo Arena (`/demo`):** Keeps the mandatory continuous `demo` cricket simulator accessible with a permanent simulation disclaimer and distinct `SIMULATION` badge (never `LIVE`), completely separated from real-world match views. Still discoverable via `GET /api/matches` with `source: "simulation"` for automated evaluation.
- **Accurate 10-Status Classification:** `LIVE`, `UPCOMING`, `COMPLETED`, `DELAYED`, `ABANDONED`, `CANCELLED`, `INNINGS BREAK`, `STUMPS`, `LUNCH BREAK`, `TEA BREAK` (never marks a match live merely because start time passed).
- **Native WebSocket `/ws` + Socket.IO Coexistence:** Serves standard RFC 6455 WebSocket connections at `/ws?matchId=<id>&since=<seq>` emitting `{ type: "ball", seq: <int>, ... }` with replay-before-live barriers and heartbeats, coexisting cleanly alongside Socket.IO on the same `/ws` upgrade handler.
- **Real-World Safeguards:** Predictions return HTTP `409 PREDICTIONS_DISABLED` server-side when provider feeds lack low-latency ball-by-ball timing; real-world analytics omit artificial `winProbBatting` and synthetic shot/pitch coordinates; Ask the Match returns exact grounded refusals with `dataTimestamp`.

### Routes
- `/` — Real-World Homepage (Live Now, Upcoming Matches, Recent Results, Series & Tournaments, verified Cricket Analytics)
- `/live`, `/upcoming`, `/results` — Format-filterable real-world match listings (`ALL`, `TEST`, `ODI`, `T20I`, `T20`, `WOMEN`)
- `/series` — Official series & tournament directory
- `/analytics` — Verified real-world analytics hub
- `/match/:id` — Dedicated 8-tab Match Centre (`Overview`, `Live Commentary`, `Scorecard`, `Playing XI`, `Analytics`, `Predictions`, `Fan Chat`, `Ask the Match`)
- `/demo` — Isolated **Demo Arena — Interactive Cricket Simulation** (Live Feed, Scorecard, Commentary, Predictions, Leaderboard, Fan Chat, Ask the Match, Match DNA, Players)
- `/profile` — Fan Profile, Prediction History, Bookmarks & Wicket Alerts
- `/admin` — Admin-only dashboard (simulator controls, Cricket API status, moderation queue, audit logs)

---

## 2. Architecture Diagram

```
                         ┌───────────────────────────────────┐
                         │         Nginx Load Balancer        │
                         │  (HTTP + WebSocket /ws sticky IPs) │
                         └─────────────────┬─────────────────┘
                                           │
                      ┌────────────────────┴────────────────────┐
                      ▼                                         ▼
        ┌──────────────────────────┐              ┌──────────────────────────┐
        │   Node/Express (app-1)   │              │   Node/Express (app-2)   │
        │  REST /api + Socket /ws  │              │  REST /api + Socket /ws  │
        │   Simulator (enabled)    │              │   Simulator (disabled)   │
        └──────┬───────┬───────────┘              └──────┬───────┬───────────┘
               │       │                                 │       │
               │       └──────────────┬──────────────────┘       │
               │                      ▼                          │
               │        ┌──────────────────────────┐             │
               │        │   Redis 7 (Pub/Sub +     │             │
               │        │ @socket.io/redis-adapter)│             │
               │        │ ch: krikbuzz:delivery:   │             │
               │        │     ball                 │             │
               │        └──────────────────────────┘             │
               ▼                                                 ▼
     ┌──────────────────┐                              ┌──────────────────┐
     │    MongoDB 7     │                              │  Gemini AI API   │
     │ (or local JSON   │                              │ (server-side     │
     │ fallback in dev) │                              │  non-blocking)   │
     └──────────────────┘                              └──────────────────┘
```

**Frontend PWA Layer:** React 19 + Zustand (`useMatchStore`) + Socket.IO client (`/ws`) + Workbox Service Worker caching `/api/matches/*` and static assets for offline scorecard viewing.

---

## 3. Folder Structure

```
.
├── server.ts                          # Express + Vite/dist + Socket.IO server entry point
├── server/
│   ├── config/env.ts                  # Typed environment loader
│   ├── controllers/                   # HTTP request handlers (auth, match, prediction, chat, ai, analytics, admin, health)
│   ├── db/database.ts                 # Dual-mode repository (MongoDB/Mongoose + persistent local JSON store fallback)
│   ├── middleware/                    # auth (JWT/RBAC), validate (Zod), errorHandler
│   ├── models/                        # Mongoose schemas (User, Match, Innings, Ball, Prediction, ChatMessage,
│   │                                  #   ChatModeration, Player, Commentary, FanReaction, Notification, Counter, Support)
│   ├── routes/                        # index, authRoutes, matchRoutes, adminRoutes, healthRoutes
│   ├── services/
│   │   ├── ai/                        # Modular Gemini layer (client, matchAggregation, ballCommentaryService,
│   │   │                              #   askTheMatchService, chatModerationService, inningsSummaryService,
│   │   │                              #   cricketAnalystService, index)
│   │   ├── geminiService.ts           # Re-export facade
│   │   ├── matchService.ts            # Persist-before-broadcast delivery pipeline & predictions/analytics
│   │   ├── moderation.ts              # Rate limiter (5/10s), HTML sanitizer, Layer 1 moderation rules
│   │   ├── scoringEngine.ts           # Deterministic cricket scoring, Match DNA, Momentum, Sessions, What-If
│   │   ├── seedData.ts                # Initial realistic Test match fixtures & players
│   │   ├── simulator.ts               # Continuous <=3000ms cricket simulator
│   │   └── socket.ts                  # Socket.IO /ws engine, replay barriers, Redis adapter & fanout
│   ├── types/cricket.ts               # Shared backend domain types
│   └── validators/schemas.ts          # Zod request validation schemas
├── src/
│   ├── main.tsx                       # App entry + virtual:pwa-register service worker setup
│   ├── App.tsx                        # Router shell, live Socket.IO binding, wicket alert toast & push trigger
│   ├── index.css                      # Tailwind CSS v4 + design system tokens
│   ├── types.ts                       # Shared frontend types
│   ├── store/useMatchStore.ts         # Zustand store + localStorage offline scorecard cache
│   ├── hooks/
│   │   ├── useMatchSocket.ts          # Reconnecting Socket.IO client with cursor tracking & dedup
│   │   └── usePWA.ts                  # Install prompt, online status, and opt-in wicket notifications
│   ├── lib/api.ts                     # Fetch wrapper with JWT header handling
│   ├── components/                    # ShellLayout, AuthModal, AnalystPanel, PredictAndLeaderboard, ui/StateViews
│   └── pages/                         # All 12 match centre pages:
│       ├── HomePage.tsx
│       ├── LiveMatchPage.tsx
│       ├── ScorecardPage.tsx
│       ├── CommentaryPage.tsx
│       ├── PredictionsPage.tsx
│       ├── LeaderboardPage.tsx
│       ├── FanChatPage.tsx
│       ├── AskAIPage.tsx
│       ├── MatchDNAPage.tsx
│       ├── PlayerComparisonPage.tsx
│       ├── ProfilePage.tsx
│       └── AdminPage.tsx
├── public/                            # PWA icons (192, 512, maskable, apple-touch-icon, icon.svg)
├── tests/
│   ├── krikbuzz.test.ts               # Unit + end-to-end API, RBAC, scoring, predictions, chat, WS replay
│   ├── realtime.test.ts               # 50 concurrent WS clients, reconnect ordering, cricket laws
│   ├── ai.test.ts                     # Secret hygiene, commentary fallback, aggregation, refusal, AI endpoints
│   └── audit.test.ts                  # Login/JWT validation, legal-ball overs, simulator continuity, non-blocking AI, Redis test
├── Dockerfile
├── docker-compose.yml                 # mongo + redis + app1 + app2 + nginx
├── nginx.conf
├── vite.config.ts                     # Vite + Tailwind v4 + VitePWA Workbox configuration
└── .env.example
```

---

## 4. Environment Variables

Copy `.env.example` to `.env` and configure values:

| Variable | Default | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | *(empty)* | Server-side Gemini API key. If unset, safe deterministic fallbacks activate. |
| `APP_URL` | `http://localhost:3000` | Hosted application URL. |
| `PORT` | `3000` | HTTP & Socket.IO server port. |
| `MONGODB_URI` | *(empty)* | MongoDB connection string. When unset, persists to `data/krikbuzz-store.json`. |
| `REQUIRE_MONGODB` | `false` | Set to `true` in production to fail fast if `MONGODB_URI` is missing/unreachable. |
| `REDIS_URL` | *(empty)* | Redis URL for `@socket.io/redis-adapter` + Pub/Sub cross-instance ball fanout. |
| `JWT_SECRET` | *(random runtime)* | Secret for signing/verifying JWT tokens (required stable value in multi-instance prod). |
| `ADMIN_EMAIL` | *(empty)* | Optional pre-seeded admin email. |
| `ADMIN_PASSWORD` | *(empty)* | Optional pre-seeded admin password. |
| `ALLOWED_ORIGINS` | `http://localhost:3000` | Comma-separated CORS origins. |
| `SIMULATOR_ENABLED` | `true` | Enables automatic continuous `demo` match simulator. Set `false` on secondary replicas. |
| `SIMULATOR_INTERVAL_MS` | `2600` | Simulator cadence in ms (clamped between `800` and `3000`). |
| `CRICKET_API_KEY` | *(empty)* | Server-side CricketData.org (CricAPI v1) API key. Required for real-world live/upcoming/completed feeds; never exposed to the frontend. |
| `CRICKET_API_BASE_URL` | `https://api.cricapi.com/v1` | Base URL for CricketData.org API v1. |
| `CRICKET_POLL_LIVE_MS` | `30000` | Adaptive polling interval when live real matches are active. |
| `CRICKET_POLL_IDLE_MS` | `300000` | Adaptive polling interval when no real matches are live. |
| `CRICKET_SERIES_POLL_MS` | `600000` | Polling interval for series & tournament directories. |
| `INSTANCE_ID` | `instance-<pid>` | Logical instance identifier surfaced in `/api/health` and Socket.IO telemetry. |

---

## 5. Local Setup

```bash
npm install
cp .env.example .env
npm run dev
```

Open `http://localhost:3000`. Without `MONGODB_URI`, the server automatically runs the persistent local JSON fallback store (`data/krikbuzz-store.json`) and seeds the `demo` Test match.

Production local build:
```bash
npm run build
npm start
```

---

## 6. MongoDB Setup

1. Install MongoDB 7 locally or create a MongoDB Atlas cluster.
2. Set in `.env`:
   ```env
   MONGODB_URI=mongodb://127.0.0.1:27017/krikbuzz
   REQUIRE_MONGODB=true
   ```
3. On startup, `server/db/database.ts` connects via Mongoose, ensures indexes on frequently queried fields (`matchId`, `seq`, `innings`, `overNumber`, `userId`, `createdAt`, etc.), and seeds the initial fixture if empty.
4. For atomic sequence generation, the `Counter` collection uses `findOneAndUpdate(..., { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' })` with unique `{ matchId, seq }` indexing and `E11000` retry handling.

---

## 7. Redis Setup

1. Run Redis 7 locally (`redis-server` or `docker run -p 6379:6379 redis:7-alpine`).
2. Set in `.env`:
   ```env
   REDIS_URL=redis://127.0.0.1:6379
   ```
3. When `REDIS_URL` is configured, `server/services/socket.ts` attaches `@socket.io/redis-adapter` and subscribes to `krikbuzz:delivery:ball` so every Node instance delivers persisted balls through its own per-socket replay barriers.
4. When unset, Socket.IO runs in standalone mode and `/api/health` reports `redisAdapter: "standalone"`.

---

## 8. Gemini API Setup

1. Obtain an API key from Google AI Studio and set `GEMINI_API_KEY` on the **backend only** (never prefix with `VITE_`).
2. All AI calls execute inside `/server/services/ai/*` via `@google/genai` (`ai.interactions.create`, `store: false`, bounded timeouts, token caps, retries where safe).
3. If `GEMINI_API_KEY` is missing or Gemini times out:
   - **Ball Commentary:** uses deterministic factual template commentary without blocking ball persistence or broadcast.
   - **Ask the Match / Analyst / Summary:** returns verified database facts from aggregation with `source: "verified_db_fallback"`.
   - **Chat Moderation:** enforces Layer 1 rule-based policy safely.

---

## 9. Admin Account Setup

Two supported methods:
1. **Environment bootstrap (recommended for prod):** Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env` before starting the server.
2. **One-time setup endpoint:** When no admin account exists yet, open the **Admin** page or send:
   ```bash
   curl -X POST http://localhost:3000/api/auth/setup-admin \
     -H "Content-Type: application/json" \
     -d '{"name":"Match Admin","email":"admin@krikbuzz.live","password":"StrongPassword!123"}'
   ```
Public `/api/auth/signup` always assigns `role: "fan"` regardless of any `role` field in the request body.

---

## 10. Simulator Startup

- Enabled automatically when `SIMULATOR_ENABLED=true` (default in single-node dev; enabled only on `app1` in `docker-compose.yml`).
- Interval is clamped to `800–3000ms` via `SIMULATOR_INTERVAL_MS`.
- Admins can control the simulator at runtime via `POST /api/matches/:id/simulate`:
  - `{"action":"start"}`
  - `{"action":"stop"}`
  - `{"action":"step"}` (or pass custom delivery fields: `runsOffBat`, `extraType`, `extras`, `isWicket`, `wicketType`, etc.)
  - `{"action":"interval","intervalMs":1500}`
  - `{"action":"reset"}`

---

## 11. API Documentation

Base path: `/api`. Authenticated routes expect `Authorization: Bearer <jwt>`.

### Health & System
| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Storage mode, Redis adapter status, Socket.IO metrics, simulator status, and AI telemetry (no secrets exposed). |
| `GET` | `/api/players` | Public | List players across matches (supports query filters). |

### Authentication
| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/auth/setup-status` | Public | Check whether initial admin setup is available. |
| `POST` | `/api/auth/setup-admin` | One-time | Create the first admin account (rejected once an admin exists). |
| `POST` | `/api/auth/signup` | Public | Register fan account (`role: "fan"` forced). Returns `201` + JWT. |
| `POST` | `/api/auth/login` | Public | Authenticate user. Returns `200` + JWT, or `401` on invalid credentials. |
| `GET` | `/api/auth/me` | JWT | Current authenticated user profile & stats. |

### Matches, Scorecard & Ball Data
| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/matches` | Public | List all matches. |
| `GET` | `/api/matches/:id` | Public | Full match snapshot (score, current/previous innings, sessions, momentum, fan pulse, simulator status). |
| `GET` | `/api/matches/:id/innings` | Public | All innings scorecards for the match. |
| `GET` | `/api/matches/:id/players` | Public | Player roster and live stats for the match. |
| `GET` | `/api/matches/:id/balls?since=seq&limit=N` | Public | Paginated balls in ascending sequence order. |
| `GET` | `/api/matches/:id/over/:overNumber` | Public | Detailed replay payload for a specific over. |
| `GET` | `/api/matches/:id/commentary` | Public | Paginated ball-by-ball commentary stream. |
| `GET` | `/api/matches/:id/notifications` | Public | Match notification feed (wickets, milestones, system alerts). |
| `POST` | `/api/matches/:id/notifications/:notificationId/read` | JWT | Mark notification as read. |

### Predictions & Leaderboard
| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/matches/:id/predictions` | JWT | Submit over prediction (`{ innings, overNumber, bucket: "0-5" \| "6-10" \| "11+" }`). Returns `409` if locked or duplicate. |
| `GET` | `/api/matches/:id/predictions/me` | JWT | Authenticated fan's prediction history and streak stats. |
| `GET` | `/api/matches/:id/leaderboard` | Public | Ranked match leaderboard. |

### Fan Chat & Moderation
| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/matches/:id/chat` | Public | Paginated chat history. |
| `POST` | `/api/matches/:id/chat` | JWT | Send chat message. Enforces 5 msg / 10s (`429`) and moderation (`422` if blocked). |
| `POST` | `/api/matches/:id/chat/:messageId/report` | JWT | Report abusive chat message. |
| `GET` | `/api/matches/:id/chat/mutes` | JWT | List active mutes. |
| `POST` | `/api/matches/:id/chat/mute` | JWT | Personal mute (or global mute for admins). |
| `DELETE` | `/api/matches/:id/chat/mute/:targetUserId` | JWT | Unmute user (`?scope=personal\|global`). |

### AI Services
| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/matches/:id/ask` | Public | Grounded "Ask the Match" Q&A returning `facts`, `analysis`, `grounded`, `refused`, and `source`. |
| `GET` | `/api/matches/:id/innings/:inningsNumber/summary` | Public | 3-highlight AI innings summary from stored data. |
| `POST` | `/api/matches/:id/analyst` | Public | Tactical AI Cricket Analyst briefing. |

### Analytics, What-If, Pulse & Moments
| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/matches/:id/analytics` | Public | Match DNA, momentum series, session tracker, shot zones, pitch map. |
| `POST` | `/api/matches/:id/whatif` | Public | Non-mutating What-If match scenario projection. |
| `GET` | `/api/matches/:id/pulse` | Public | Current Fan Pulse sentiment vote counts. |
| `POST` | `/api/matches/:id/pulse` | Optional JWT | Cast Fan Pulse vote. |
| `GET` | `/api/matches/:id/moments` | Public | Shareable key match moments. |
| `POST` | `/api/matches/:id/moments/:momentId/share` | Public | Increment moment share count. |

### Admin
| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/matches/:id/simulate` | Admin | Control simulator (`start`, `stop`, `step`, `interval`, `reset`). |
| `GET` | `/api/admin/audit` | Admin | Admin audit log. |
| `GET` | `/api/admin/reports` | Admin | Submitted fan chat moderation reports. |

---

## 12. WebSocket Contract

- **Endpoint:** Socket.IO at path `/ws`
- **Handshake query:** `?matchId=<id>&since=<seq>` (e.g. `/ws?matchId=demo&since=42`)

### Replay Barrier Protocol
1. Client connects with its last known `since` sequence cursor.
2. Server sets `barrier.replaying = true` for that socket and streams missed persisted balls (`seq > since`) in ascending batches of 500.
3. Any live ball emitted while replay is in progress is buffered inside `barrier.bufferedLive` instead of overtaking replay.
4. Once DB replay completes, buffered live balls with `seq > lastSentSeq` are sorted and drained in ascending order, duplicates suppressed, and `replay:complete` is emitted before switching the socket to direct live delivery.

### Client -> Server Events
- `replay:request` `{ since: number }` — request catch-up replay from cursor (coalesced safely if already replaying).
- `heartbeat` `clientTs?: number` — application-level liveness ping.

### Server -> Client Events
- `connected` `{ matchId, since, latestSeq, instanceId, redisAdapter }`
- `replay:start` `{ matchId, since }`
- `ball` `BallEvent & { source: 'replay' | 'live' }`
- `replay:complete` `{ matchId, lastReplayedSeq, count }`
- `replay:error` `{ message }`
- `heartbeat:ack` `{ clientTs, serverTs }`
- `score:update` — latest score/innings/overs summary
- `commentary:update` — async AI commentary enrichment patch for an existing ball `seq`
- `wicket:alert` — wicket dismissal details triggering toast & opt-in PWA push notification
- `chat:message` — accepted moderated chat message
- `prediction:locked` — over lock notification
- `prediction:scored` — settled prediction results + refreshed leaderboard
- `moment:created` — newly generated shareable match moment
- `fanpulse:update` — updated Fan Pulse tally
- `simulator:status` — simulator running/interval/tick metadata
- `match:reset` — broadcast after admin resets `demo` match

---

## 13. Testing Instructions

Run the complete test suite sequentially (uses `--test-concurrency=1` so the local JSON fallback store has no cross-file contention):

```bash
# Deterministic offline/fallback test run (fast, no external API dependency)
SIMULATOR_ENABLED=false GEMINI_API_KEY="" npm test

# Individual suites
node --import tsx --test tests/krikbuzz.test.ts
node --import tsx --test tests/realtime.test.ts
node --import tsx --test tests/audit.test.ts
node --import tsx --test tests/ai.test.ts

# Enable live 2-instance Redis Pub/Sub verification test
REDIS_URL=redis://127.0.0.1:6379 node --import tsx --test tests/audit.test.ts
```

Type-check and build verification:
```bash
npm run lint
npm run build
```

---

## 14. Deployment Instructions

### Single Container Build
```bash
npm run build
NODE_ENV=production REQUIRE_MONGODB=true npm start
```

### Multi-Instance Docker Compose (MongoDB + Redis + 2 App Replicas + Nginx)
1. Set `JWT_SECRET`, `GEMINI_API_KEY`, and `ADMIN_PASSWORD` in your environment or `.env`.
2. Launch the full stack:
   ```bash
   docker compose up --build
   ```
3. Architecture started:
   - `mongo` (MongoDB 7 with persistent volume `mongo_data`)
   - `redis` (Redis 7 Alpine)
   - `app1` (Node/Express replica, `SIMULATOR_ENABLED=true`)
   - `app2` (Node/Express replica, `SIMULATOR_ENABLED=false`)
   - `nginx` (reverse proxy exposing port `8080` with WebSocket upgrade support)
4. Verify cluster health: `curl http://localhost:8080/api/health`.

---

## 15. Scaling Strategy for 100,000 Concurrent Fans

1. **Horizontal WebSocket Tier:** Run ~10–20 stateless Node/Express Socket.IO pods behind L4/L7 load balancers (`ip_hash` / sticky sessions disabled only when forcing pure WebSocket transport, enabled when allowing HTTP polling fallback). Each pod holds 5k–10k idle WebSocket connections with tuned Linux `ulimit -n` and kernel TCP memory.
2. **Redis Pub/Sub Backplane:** Use managed Redis Cluster / Sentinel for `@socket.io/redis-adapter` and `krikbuzz:delivery:ball` fanout so one authoritative match writer broadcasts once to Redis, and all pods deliver locally through per-socket replay barriers.
3. **Single-Writer Delivery Engine:** Keep the simulator/scorer running on a single elected leader (e.g. Redis lease or dedicated ingestion worker) so ball sequence allocation has minimal contention.
4. **Database Read Offloading:**
   - MongoDB replica set with secondary reads for historical balls/analytics/scorecard snapshots.
   - Index `{ matchId: 1, seq: 1 }` uniquely for fast cursor replay (`seq > since`).
   - Cache hot match snapshots and replay windows (e.g. last 120 balls) in Redis so reconnecting waves after wickets/boundaries don't stampede MongoDB.
5. **Thundering-Herd Protection:** Jittered client reconnect backoff (`useMatchSocket.ts`), bounded replay batches (500/batch), and CDN caching for static assets, PWA shell, and public scorecard snapshots.
6. **Non-Blocking AI & Moderation:** Run ball commentary asynchronously off the delivery critical path with strict token/timeout caps; apply rate limiting at the API gateway/Redis layer (`5 msg / 10s` per user) before hitting moderation.
7. **Observability:** Export `/api/health` counters (`connectedSockets`, `replayingSockets`, `totalDuplicatesSuppressed`, `aiTelemetry`, `redisAdapter`) to Prometheus/Grafana and alert on replay queue lag or elevated AI fallback rates.

---

## 16. Bonus Features (Voice Ask, Background Web Push, Offline PWA)

### Voice Ask the Match & Voice Output
- Uses the browser Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`) in `src/hooks/useVoiceAsk.ts` and `src/components/AnalystPanel.tsx` with English (`en-IN`, `en-US`) and Hindi (`hi-IN`).
- Recognized text populates the editable question input before submitting to the existing `POST /api/matches/:id/ask` endpoint.
- No raw microphone audio is recorded or persisted.
- Optional answer playback uses `window.speechSynthesis` (play, pause/resume, stop, replay, `0.75x–1.5x` speed, English/Hindi voice picker) and never auto-plays without explicit user action.

### Genuine Background Web Push (VAPID)
Generate a VAPID key pair once and store it in your server environment (never expose `VAPID_PRIVATE_KEY` to the frontend):
```bash
npx web-push generate-vapid-keys
```
Environment variables:
- `VAPID_PUBLIC_KEY` — served safely to the client via `GET /api/push/vapid-public-key`.
- `VAPID_PRIVATE_KEY` — server-only signing key.
- `VAPID_SUBJECT` — contact mailto/URL (default: `mailto:alerts@krikbuzz.live`).

Web Push endpoints:
| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/push/vapid-public-key` | Returns `{ configured, publicKey, subject }` (never private key). |
| `GET` | `/api/push/status?endpoint=...` | Returns current subscription state and notification preferences. |
| `POST` | `/api/push/subscribe` | Registers a browser `PushSubscription` (`isDemoEnabled` defaults to `false`). |
| `PATCH` | `/api/push/preferences` | Updates `followedMatches`, `isDemoEnabled`, and event toggles (`wickets`, `matchStart`, `inningsComplete`, `matchResult`). |
| `POST` | `/api/push/unsubscribe` | Deletes the push subscription record. |

Demo Arena push alerts are disabled by default and explicitly prefixed with `"Demo Arena — Simulated Wicket"`. Delivery is queued asynchronously, deduplicated by `(matchId, eventKey, endpoint)`, and automatically prunes expired `404`/`410` subscriptions.

### Offline PWA Scorecard
- Service Worker is generated via `vite-plugin-pwa` (Workbox) and imports `/push-sw.js` for background `push` and `notificationclick` handling.
- Runtime caching strictly matches same-origin public `GET` match/scorecard/metadata routes without an `Authorization` header (explicitly excluding `/api/auth`, `/api/admin`, `/api/push`, `/api/health`, `/chat`, `/predictions`, `/ask`, `/analyst`, `/summary`, `/notifications`, `/simulate`, and `/leaderboard`).
- Previously viewed scorecards and sync timestamps are saved via `src/lib/offlineCache.ts` for offline viewing with the banner: `"You are offline. Showing the last synchronized scorecard."`. Predictions, chat, and sync actions are disabled while offline and stale predictions are never auto-submitted on reconnect.
