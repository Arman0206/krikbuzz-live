# Krikbuzz Live

A live cricket match centre. An always-on demo match (`demo`) bowls a ball every 2.5 seconds, and fans see the score, ball-by-ball commentary, predictions, chat and "Ask the match" update in real time.

**Live:** https://krikbuzz-live-pwm7.onrender.com
**Stack:** Node.js 20+, Express 5, `ws`, PostgreSQL (Supabase), vanilla JS front end, Gemini and Groq for AI.

## Test logins
| Role | Email | Password |
|---|---|---|
| Fan | fan2@krikbuzz.test | KrikFan2026 |
| Admin | admin@example.com | zxcvbnm@456 |

Anyone can also sign up as a fan from the Predict, Chat or Ask tab. Admin accounts cannot be created through sign-up.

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
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Creates the admin account on start |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Primary LLM (optional) |
| `GROQ_API_KEY`, `GROQ_MODEL`, `GROQ_MODEL_2` | Backup LLMs (optional) |
| `REPLAY_MAX`, `KEEP_BALLS` | Replay window (default 1000 balls) and how many demo balls to keep (default 20000) |

Without any LLM keys the app still works, using plain template commentary and keyword matching.

## Tests
```bash
npm test                                   # unit tests
npm run smoke -- <url>                     # contract checks and 50 WebSocket clients
npm run e2e -- <url>                       # reconnect replay, roles, predictions
```
Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in the shell to include the admin check in `e2e`.

## Load test
`npm run load -- <url> [fans] [seconds]` connects many WebSocket fans and measures, for every ball, how much later each fan received it than the first fan did (fan-out spread).

Run from a laptop against the live free-tier Render instance, 30 seconds each:

| Fans | Balls timed | Fans with every ball, in order | Deliveries over 1 s | p50 | p95 | max |
|---|---|---|---|---|---|---|
| 200 | 12 | 200 / 200 | 0 of 2,400 | 16 ms | 30 ms | 63 ms |
| 500 | 12 | 500 / 500 | 0 of 6,000 | 27 ms | 79 ms | 698 ms |

This measures the spread between fans, not full server-to-fan latency. It is a small test, so it says nothing about 100,000 fans.
## Feature status
| Item | Status |
|---|---|
| M1 Auth and roles | Done: bcrypt, JWT, `fan` and `admin` enforced on the server |
| M2 Live feed | Done: every ball stored with a sequence number; scorecard counts legal balls only |
| M3 Realtime | Done: WebSocket fan-out; reconnect replays missed balls in order. Replay is capped at the newest 1000 balls. Load-tested with 500 fans, see Load test |
| M4 Predictions | Done: one per over, locked when the over starts, 10/3 points, leaderboard |
| M5 Fan chat | Done: realtime, 5 messages per 10 seconds, moderation returns 422 |
| M6 AI | Done: commentary on every ball while fans are connected, using Gemini or Groq. When providers are rate-limited, or nobody is watching, a template line is used. "Ask the match" is answered from stored data |
| M7 Product quality | Basic: responsive tabs, loading and error states, keyboard support. No screen-reader audit yet |
| G1 Redis, 2 instances | Not built |
| G2 Innings summary | Three highlights computed in code when an innings ends; the LLM only rewords them, and a changed number or name is rejected |
| Bonus | Voice "Ask the match" using the browser's speech recognition. The mic button appears only where it is supported. Installable PWA that shows the last saved scorecard when offline |

## Ask the match
It answers: score, run rate, top scorer, most wickets, fours, sixes, wides, wickets fallen, current bowler, the last over, and a named player's runs, overs bowled or wickets. Other questions are refused. Limit: 10 per minute per user.

Player names are invented. Strike changes on odd runs and at the end of each over.

## AI usage log
- Claude generated the initial code and docs, and helped with later changes (AI fallback, UI, tests).
- I set up the database and hosting, deployed, tested and reviewed the code.

AI inside the app: Gemini or Groq words commentary, picks the question type and checks chat messages. They never produce statistics: all numbers come from the database.
