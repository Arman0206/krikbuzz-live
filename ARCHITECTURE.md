# Architecture
```mermaid
flowchart LR
  Web -->|REST| API --> Postgres
  Sim --> Postgres
  Sim -->|ball| Hub[WebSocket hub] --> Web
  API --> Gemini
```
**Data:** users, matches, balls (key match_id+seq), predictions (one per user+over), chat.
**Trade-offs**
- One process: simple and fast, but the hub, rate limiter and simulator queue are in memory.
- The LLM only picks a question type; code computes every number. Fewer question types are supported.
- Scorecards cover the current innings.
**At 100,000 fans:** the single hub and the per-client `/api/matches` refresh on each ball break first. Next: put the score only in the socket message, add Redis pub/sub and more instances.
