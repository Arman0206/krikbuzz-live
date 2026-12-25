# Architecture

```mermaid
flowchart LR
  Fan[Browser] -->|REST| API[Express API]
  Fan <-->|WebSocket /ws| Hub[WebSocket hub]
  Sim[Ball simulator, every 2.5s] --> Q[One serial queue]
  API -->|predictions| Q
  Q --> DB[(PostgreSQL)]
  Q -->|after insert| Hub
  API --> DB
  API --> LLM[Gemini, then Groq]
  Q -.->|commentary and summary, never awaited| LLM
```

One Node process runs the API, the WebSocket hub and the simulator.

## Data model
| Table | Key | Notes |
|---|---|---|
| `users` | `id` | `email` unique, bcrypt `hash`, `role` is `fan` or `admin` |
| `matches` | `id` | `demo` is seeded |
| `balls` | `(match_id, seq)` | `seq` increases forever; `innings`, `over_no`, `legal`, `runs`, `wicket`, `commentary` |
| `predictions` | `(user_id, match_id, innings, over_no)` | The key stops double predictions; `points` is filled when the over ends |
| `chat` | `id` | Message text, user and time |
| `summaries` | `(match_id, innings)` | Three highlight lines |

## How it works
**Sequenced balls.** Each ball is saved with the next `seq`, and only then broadcast. The database is the source of truth, so a client can always rebuild the match from it.

**Reconnect.** A client connects with `since=<last seq>`. The server holds live messages in a queue, sends every stored ball after `since` in order, then flushes the queue, skipping anything already sent. No ball is lost or duplicated, and replayed balls always come before live ones. Replay is capped at the newest 1000 balls (about 40 minutes of the demo match), so a client far behind gets that window, not the whole table.

**Predictions.** Bowling and prediction requests run on the same serial queue, so an over cannot start between the lock check and the insert. A prediction is only accepted for the over after the last bowled one. When an over finishes, points are written: 10 for the right bucket, 3 for the neighbouring bucket.

**Commentary.** Generated after the ball is saved and broadcast, and never awaited, so the AI cannot slow the live feed. Before showing it, code rejects any line with a number that is not in the ball data, a wicket word when no wicket fell, a boundary word under 4 runs, or a number word that does not match the runs. If every provider fails or is rate-limited, a template line is used.

**Ask the match.** The LLM only picks a question type from a fixed list. Player questions are matched in code without the model. Code then computes the answer from stored balls, so no number is invented. Anything else gets a refusal.

**Innings summary.** Code computes three highlights. The LLM may reword them, and a line that changes a number, name or team is replaced by the plain fact.

**Moderation.** A word list first, then an LLM check. If the LLM is unavailable only the word list applies.

## Trade-offs
- **One process.** Simple and consistent, but the hub, rate limiters and serial queue live in memory, and the simulator must run on exactly one instance. The `g1-redis` branch shares these through Redis; it is not deployed.
- **Free hosting.** The service sleeps when idle, so an uptime monitor keeps the demo match running. Free LLM tiers have daily and per-minute limits, which is why there are fallbacks.
- **Scorecards cover the current innings only.** The demo match loops forever, so new innings keep starting.
- **Retention.** The demo match never ends, so only the newest 20,000 balls are kept; older ones are deleted.
- **Fixed question types.** "Ask the match" is safe but cannot answer arbitrary questions.

## What breaks first at 100,000 fans
1. **A single WebSocket process.** Every ball is sent to every socket, and one process's memory, CPU and sockets run out. Next step: several instances sharing Redis pub/sub, with the simulator behind a lock.
2. **Database load on connect.** Live balls carry the scorecard, so the browser only calls `/api/matches` on load and once after a replay. At 100,000 fans, reconnect storms still hit that endpoint. Next step: cache its response for a second.
3. **Replay.** Clients reconnecting together all query the database. Next step: cache the latest balls in Redis.
4. **Chat.** Broadcasting to everyone does not scale. Next step: sharded rooms or a managed realtime service.
