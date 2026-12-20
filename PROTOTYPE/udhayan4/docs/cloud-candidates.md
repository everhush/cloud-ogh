# Assessment of All Cloud Feature Candidates (`AOSSIE-Org/Ogh#25`)

Uses the **exact canonical capability IDs** defined in `AOSSIE-Org/Ogh#25`.

| Capability ID | Decision | Placement | Platform Feasibility | Privacy / Consent | Cost Profile | Rationale |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| **`chat.unified`** | **IMPLEMENT (Core)** | Feature-Based | Twitch (WS+REST), YouTube (quota-limited), Kick/IG/FB (webhooks + secrets); TikTok unsupported | Message text transient buffer (configurable TTL, default 24h) | Very low | Proven necessary by `AOSSIE-Org/Ogh#26` & open PR `#48` (`ADR-019`). Client owns UI & explicit single-target reply routing. |
| **`chat.moderation`** | **IMPLEMENT (Core)** | Feature-Based | Works cleanly across supported platforms via normalized actions | Audit log minimized (rule ID + actor + timestamp); no raw archives | Very low | High streamer value, tiny compute footprint, persistent across reconnects. |
| **`analytics.history`** | **IMPLEMENT (Core)** | Feature-Based | Aggregates session counts, message velocity, top intervals *(metadata only)* | Aggregate metrics only; user-deletable; zero video/audio stored | Low | Useful historical view without violating the no-media-archive invariant. |
| **`provider.notifications`** | **IMPLEMENT (Core)** | Feature-Based | Provider-native (status, maintenance, quota warnings, capability changes) | **Transactional always allowed; promotional strictly opt-in** | Negligible | Required for safe capability negotiation, outage transparency, and consent compliance. |
| **`bot.automation`** | **DEFER (Phase 2+)** | Feature-Based | Feasible for commands/timers; giveaways/loyalty need abuse & ToS review | Stores command configs + minimal participant counters | Low–Medium | Good follow-up after `chat.unified` and `chat.moderation` are battle-tested. |
| **`ai.transcription`** | **DEFER (BYO-Worker)** | BYO-Resource | Needs live audio chunking; mobile on-device Whisper struggles on low-end phones | **Explicit media consent required; `0s` post-segment retention** | High (GPU/API) | Valuable, but must run via pluggable BYO-compute worker, never forced on free core. |
| **`ai.translation`** | **DEFER (BYO-Worker)** | BYO-Resource | Text-only (chat/captions); low latency requirement | Transient text only; opt-in per session | Medium | Easy plugin once `chat.unified` + `ai.transcription` exist. |
| **`ai.summary`** | **DEFER (BYO-Worker)** | BYO-Resource | Post-stream summary from transient transcript/chat | Explicit consent + configurable retention | Medium | Good showcase once `analytics.history` + `chat.unified` are live. |
| **`ai.clips`** | **DEFER (BYO-Worker)** | Local-first / Hybrid | Cloud can emit **timestamp markers only**; actual video clipping **must stay local** | No raw video uploads allowed | Low (markers) | Keeps Cloud-OGH strictly within the **no hosted recording archive / no transcoding** rule. |
| **`avatar.vtubing`** | **REJECT (for Core)** | Local-first | Tracking landmarks require high-FPS camera input; rendering **must stay local** | Biometric/camera data sensitivity is very high | High bandwidth | Violates privacy minimalism and mobile latency budgets; keep tracking local unless a future opt-in research track justifies otherwise. |

## Explicitly Forbidden (Hard Boundary)

- Cloud media relay / RTMP fan-out / transcoding -> **REJECTED**
- Hosted recording archives -> **REJECTED**
- Cloud avatar rendering -> **REJECTED**
