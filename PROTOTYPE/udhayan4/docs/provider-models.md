# Provider Architecture Models: Feature-Based vs. Resource-Based vs. Hybrid

## 1. The Three Models

1. **Feature-Based Provider:** The hosted service implements each feature behind CSI endpoints (e.g., `/v1/chat/messages`, `/v1/moderation/actions`). The client talks to standardized semantic APIs.
2. **Resource-Based Provider:** The provider supplies raw user-funded compute/storage (VPS, container slot, GPU API quota), and OGH-managed workloads run inside those resources.
3. **Adaptive Hybrid Model *(Recommended)*:**
   - **Core Control & Secret-Bearing Plane (Feature-Based):** `chat.unified`, `chat.moderation`, `analytics.history` (metadata only), `provider.notifications`.
   - **Compute-Heavy Optional Plane (BYO-Resource / Pluggable Worker):** `ai.transcription`, `ai.translation`, `ai.summary`, `ai.clips`, optional future `avatar.vtubing` tracking assist.

---

## 2. Weighted Evaluation Matrix (1 = Poor, 5 = Excellent)

| Criterion | Feature-Based | Resource-Based | **Adaptive Hybrid** | Notes |
| :--- | :---: | :---: | :---: | :--- |
| **Low-end device impact** | **5** | 3 | **5** | Offloads webhook/polling/AI without heating mobile CPUs |
| **Cost sustainability (OSS)** | 2 | **5** | **5** | Prevents small free providers from going bankrupt on AI/GPU bills |
| **Privacy & consent control** | 3 | **5** | **4** | Core keeps minimal metadata + TTL purge; heavy AI runs on user's own key/host |
| **Webhook / secret handling** | **5** | 2 | **5** | Meta/Kick App Secrets & App Review require a trusted centralized callback |
| **Interoperability (CSI)** | **5** | 2 | **5** | Stable semantic APIs for clients; pluggable worker interface for AI |
| **Deployability (free-tier)** | **4** | 2 | **4** | Core runs comfortably on 1 free-tier OCI ARM VM / small K3s node + Postgres |
| **Maintenance burden** | 3 | **2** | **4** | Clear separation between lightweight API plane and optional GPU plane |
| **Total (out of 35)** | **27** | **21** | **32** | **Best fit for local-first OSS streaming** |

---

## 3. Why Adaptive Hybrid Wins for Cloud-OGH

- **Solves the Meta/Kick App Review reality:** Individual streamers cannot each pass Meta Business Verification or register Kick webhook servers. A feature-based core solves this once behind OAuth 2.0 + PKCE.
- **Zero-bankruptcy scaling:** Running real-time Whisper transcription or LLM summarization for free on a community server doesn't scale. With a **BYO-Resource worker slot**, users can plug in their own free-tier API key, self-hosted server, or paid provider without changing the OGH client.
- **Graceful degradation:** If a user only enables the free core (or disables all cloud providers), local RTMP/RTMPS multistreaming still works 100%.
