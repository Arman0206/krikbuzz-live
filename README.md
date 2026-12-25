# Krikbuzz Live

A real-time cricket match centre built for the phone. A simulated match bowls a ball every 2.5 seconds, forever, and every connected fan sees the score, guarded AI commentary, predictions, chat and an "Ask the match" assistant update live.

**Live demo:** https://krikbuzz-live-pwm7.onrender.com

## Highlights
- **Never miss a ball.** Every delivery is stored with a sequence number before it is broadcast. A fan who loses network reconnects with the last number it saw and receives exactly the missed balls, in order, before live ones.
- **Measured fan-out.** 500 WebSocket fans connected to the live free-tier deployment; all 500 received every ball in order, and none of 6,000 deliveries arrived more than 1 second after the first fan's copy (see [Load test](#load-test)).
- **Grounded AI.** Code computes every statistic. Questions are answered from stored balls, and AI-worded commentary and summaries are checked against the facts, with a plain line used if a check fails.
- **Race-free predictions.** Bowling and prediction requests share one serial queue, so a prediction cannot slip in after an over has started; a database key stops duplicates.
- **Works when the AI does not.** Gemini, then two Groq models, then a template line. Rate limits pause a provider; nothing waits on the LLM.
- **Installable, voice-enabled.** A PWA that shows the last saved scorecard offline, and voice questions using the browser's speech recognition.

## Features
| Area | What it does |
|---|---|
| Live scoreboard | Runs, wickets, overs (legal balls only) and run rate, correct to the ball |
| Ball-by-ball feed | Named players (invented), strike rotation (odd runs and end of over), wides and wickets |
| Commentary | One line per ball, generated from the ball data only, never blocking the feed |
| Predictions | Pick the runs bucket (0-5, 6-10, 11+) for the next over; locked when the over starts; 10 points for the right bucket, 3 for the next one; live leaderboard |
| Fan chat | Real-time, 5 messages per 10 seconds, abuse blocked by word list plus LLM check (HTTP 422) |
| Ask the match | Score, run rate, top scorer, wickets, boundaries, wides, current bowler, last over, and a named player's runs, overs or wickets; anything else is refused |
| Innings summary | Three highlights computed in code when an innings ends; the LLM may only reword them |
| Accounts | Sign up and log in, roles `fan` and `admin` enforced on the server |

## Architecture
```mermaid
flowchart LR
  Fan[Browser / PWA] -->|REST| API[Express API]
  Fan <-->|WebSocket /ws| Hub[WebSocket hub]
  Sim[Ball simulator, every 2.5 s] --> Q[One serial queue]
  API -->|predictions| Q
  Q --> DB[(PostgreSQL)]
  Q -->|after insert| Hub
  API --> DB
  API --> LLM[Gemini, then Groq]
  Q -.->|commentary and summary, never awaited| LLM
```
One Node process runs the API, the WebSocket hub and the simulator. See [ARCHITECTURE.md](ARCHITECTURE.md) for the design reasoning, trade-offs and what breaks first at 100,000 fans.

| Layer | Technology |
|---|---|
| Server | Node.js 20+, Express 5, `ws` |
| Database | PostgreSQL (Supabase); tables created on start |
| Auth | bcrypt password hashes, JWT (HS256, 7 days) |
| AI | Gemini and Groq through plain HTTP, with provider fallback |
| Client | Vanilla JavaScript, accessible tabs, service worker and web manifest |
| Hosting | Render (free web service), UptimeRobot to keep the demo match running |

## How it works
**Sequenced balls and replay.** A ball is inserted with `seq = max + 1`, then broadcast with the new scorecard. A reconnecting socket gets a queue *before its first `await`*, replays stored balls after `since` in order, then flushes the queued live messages, skipping any ball it already sent. Replay is capped to the newest 1,000 balls.

**One serial queue.** `bowl()` and the prediction check run through `chain = chain.catch(() => {}).then(fn)`. A prediction is accepted only for "last bowled over + 1" of the current innings, so the check and the insert see the same state. The primary key `(user, match, innings, over)` is a second line of defence.

**Scoring.** When an over ends, runs are totalled and each prediction gets 10, 3 or 0 points by its distance from the correct bucket.

**AI guardrails.** Commentary is generated after the ball is saved and is not awaited. `grounded()` rejects lines shorter than 15 characters, any number that is not the ball's runs (player names are removed first), wicket words without a wicket, boundary words under four runs, and mismatched number words. Rejected lines are replaced by a template. Moderation checks a word list first, then the model; if no model answers, the word list alone applies.

**Ask the match.** The model only picks a question type from a fixed list (and never overrides a conditional question). Code then computes the answer from the stored balls. Named-player questions are matched in code against the two squads and never reach the model.

**Free-tier realities.** The model is called only while someone is watching; a rate-limited provider is paused until its `retry-after`; the demo keeps about 20,000 balls and deletes older ones.

## API
| Method and path | Auth | Purpose |
|---|---|---|
| `GET /api/health` | none | `{ "status": "ok" }` |
| `POST /api/auth/signup`, `POST /api/auth/login` | none, 20 attempts per 10 min per IP | `{ token, user }` |
| `GET /api/matches` | none | Matches with innings, over, `lastSeq` and scorecard |
| `GET /api/matches/:id/balls?since=<seq>` | none | `{ balls }` after `seq` (newest 1,000 at most) |
| `POST /api/matches/:id/predictions` | fan | `{ innings, over, bucket }` |
| `GET /api/matches/:id/leaderboard` | none | Top 20 by points |
| `GET`, `POST /api/matches/:id/chat` | POST needs login | Last 30 messages; send one |
| `POST /api/matches/:id/ask` | login, 10 per minute | `{ question }` returns `{ answer }` |
| `GET /api/matches/:id/summary` | none | Highlights of the latest finished innings |
| `POST /api/matches/:id/simulate` | admin | Bowl one extra ball on `demo` |

**WebSocket** `/ws?matchId=<id>&since=<seq>` sends JSON messages: `ball` (with an increasing integer `seq`), `commentary`, `chat`, `leaderboard`, `summary`.

## Data model
| Table | Key | Notes |
|---|---|---|
| `users` | `id` | unique `email`, bcrypt `hash`, `role` is `fan` or `admin` |
| `matches` | `id` | `demo` is seeded |
| `balls` | `(match_id, seq)` | innings, over, legal, runs, wicket, batter, bowler, commentary |
| `predictions` | `(user_id, match_id, innings, over_no)` | bucket and points; the key blocks duplicates |
| `chat` | `id` | text, user, time |
| `summaries` | match and innings | three highlight lines |

## Project structure
```
src/server.js     API, WebSocket hub, serial queue, simulator loop
src/rules.js      cricket rules: scorecard, buckets, points, next ball, strike rotation
src/ai.js         providers and fallback, commentary guard, moderation, question intents
src/answer.js     answers computed from stored balls
src/summary.js    innings highlights computed in code
src/schema.sql    tables, created on start
public/           client, service worker, manifest
scripts/          smoke.js, e2e.js, load.js
test/             unit tests
```

## Test logins
| Role | Email | Password |
|---|---|---|
| Fan | fan2@krikbuzz.test | KrikFan2026 |
| Admin | admin@example.com | zxcvbnm@456 |

Anyone can also sign up as a fan from the Predict, Chat or Ask tab. Admin accounts cannot be created through sign-up. These are throwaway demo accounts.

## Setup
```bash
npm install
cp .env.example .env      # then fill it in
node --env-file=.env src/server.js
```
Tables are created on start. Open http://localhost:3000.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string |
| `JWT_SECRET` | Signs login tokens |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Creates the admin account on start (an existing admin is not updated) |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Primary LLM (optional) |
| `GROQ_API_KEY`, `GROQ_MODEL`, `GROQ_MODEL_2` | Backup LLMs (optional) |
| `REPLAY_MAX`, `KEEP_BALLS` | Replay window (default 1000) and balls kept (default 20000) |

Without any LLM keys the app still works, using template commentary and keyword matching.

## Tests
```bash
npm test                                   # unit tests (15)
npm run smoke -- <url>                     # contract checks and 50 WebSocket clients
npm run e2e -- <url>                       # reconnect replay, roles, prediction lock and scoring
npm run load -- <url> [fans] [seconds]     # many-fan delivery test
```
Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in the shell to include the admin check in `e2e`. Not covered by automated tests: the browser UI, provider fallback and chat under load.

## Load test
`npm run load` connects many WebSocket fans and measures, for every ball, how much later each fan received it than the first fan did (fan-out spread). Run from a laptop against the live free-tier Render instance, 30 seconds each:

| Fans | Balls timed | Fans with every ball, in order | Deliveries over 1 s | p50 | p95 | max |
|---|---|---|---|---|---|---|
| 200 | 12 | 200 / 200 | 0 of 2,400 | 16 ms | 30 ms | 63 ms |
| 500 | 12 | 500 / 500 | 0 of 6,000 | 27 ms | 79 ms | 698 ms |

This measures the spread between fans, not full server-to-fan latency, and it is a small test, so it says nothing about 100,000 fans.

## Security
Passwords are bcrypt-hashed; tokens are HS256 with the algorithm pinned; roles are checked on the server; every database value is a query parameter; user text is written with `textContent`; login and signup, chat and Ask are rate limited; request bodies are capped at 10 KB; secrets live in environment variables and `.env` is git-ignored.

## Known limitations and next steps
- The live deployment is one process: hub, rate limiters and queue are in memory. A two-instance Redis version is on the [`g1-redis`](https://github.com/Arman0206/krikbuzz-live/tree/g1-redis) branch.
- No WebSocket heartbeat; reconnect waits a fixed 1 second.
- The first over of an innings is practically impossible to predict, as there is no innings break.
- The summary check covers numbers, names and teams, not every descriptive word.
- Reconnect replays balls only; commentary and chat sent while offline are not backfilled.
- Moderation fails open when no model answers; login for an unknown email skips bcrypt, so its timing differs.
- Players are invented and the simulated match has no target or second-innings chase.
- No screen-reader audit yet.

## Feature status
| Item | Status |
|---|---|
| M1 Auth and roles | Done |
| M2 Live feed | Done |
| M3 Realtime | Done: reconnect replay; load-tested with 500 fans |
| M4 Predictions | Done |
| M5 Fan chat | Done |
| M6 AI | Done: commentary on every ball while fans are connected; template line when providers are rate-limited or nobody is watching; grounded "Ask the match" |
| M7 Product quality | Basic: responsive tabs, loading, empty and error states, keyboard support; no screen-reader audit |
| G1 Redis, 2 instances | Built on the `g1-redis` branch and tested with two local instances; not deployed |
| G2 Innings summary | Done: three highlights computed in code, reworded by the LLM only if numbers and names are unchanged |
| Bonus | Voice "Ask the match"; installable PWA with an offline scorecard |

## AI usage log
- Claude generated the initial code and docs, and helped with later changes (AI fallback, UI, tests).
- I set up the database and hosting, deployed, tested and reviewed the code.

AI inside the app: Gemini or Groq words commentary, picks the question type and checks chat messages. They never produce statistics: all numbers come from the database.
