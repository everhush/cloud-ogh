# Cloud-OGH — GSoC 2027 Prototype (`@udhayan4`)

> **Zero-Media, Proof-First Cloud Services Interface (CSI v1) & Reference Provider**
> Independently deployable cloud companion for local-first streaming applications such as [OGH](https://github.com/AOSSIE-Org/Ogh).

## Architecture Boundary (Non-Negotiable)

| Stays Local on Device (OGH) | Provided by Cloud-OGH (CSI v1) |
| :--- | :--- |
| Camera / screen capture & encoding | Provider discovery & signed capability envelope |
| Direct RTMP / RTMPS multistreaming | Native OAuth 2.0 + PKCE (`org.aossie.ogh`) |
| Local recordings & archives | Multi-platform unified chat ingestion & reply relay (`chat.unified`) |
| Avatar rendering (VTubing) | Moderation rules, metadata analytics, opt-in notifications |
| Native unified chat UI & single-target reply routing | Optional pluggable BYO-Resource AI hooks (transcription/summary/clips) |

**Explicitly excluded:** Cloud media relay, transcoding, fan-out, hosted recording archives, and cloud avatar rendering.

## What Makes This Design Unique

1. **Signed Capability Envelope (`/.well-known/csi.json`):** Clients verify provider identity, supported CSI version, data residency, transient retention TTL (`0s` for raw media), and fallback mode *before* sending any user token or event.
2. **`CSI-Sync` Monotonic Cursor + Gap Replay:** Every event carries a per-session monotonic `seq` + `Idempotency-Key`, allowing `?after_seq=<n>` recovery after mobile network drops without silent data loss.
3. **Circuit-Breaker Local Continuity Guarantee:** Any provider `5xx`, timeout, or revocation transitions the client cleanly to `provider_degraded` while **zero frames drop and zero RTMP/RTMPS outputs disconnect**.
4. **Adaptive Hybrid Model (Core-Feature + BYO-Resource):** Lightweight secret-bearing coordination (`chat.unified`, `chat.moderation`, `analytics.history` metadata, `provider.notifications`) runs on a free-tier-friendly Feature-Based core; heavy optional AI workloads (`ai.transcription`, `ai.translation`, `ai.summary`, `ai.clips`) plug in as BYO-Resource workers.
5. **Cryptographic Purge Receipt:** Token revocation invalidates access *and* returns a verifiable receipt confirming transient buffers are cleared.

## Phase 1 Contents (Verified Research + Contract)

- [`docs/platform-matrix.md`](docs/platform-matrix.md) — Live-verified API, auth, quota, webhook, and policy matrix for YouTube, Twitch, Kick, TikTok LIVE, Instagram Live, and Facebook Live.
- [`docs/provider-models.md`](docs/provider-models.md) — Feature-based vs. Resource-based vs. Hybrid comparison and weighted justification for the Adaptive Hybrid model.
- [`docs/cloud-candidates.md`](docs/cloud-candidates.md) — Assessment of all 10 canonical capability IDs from `AOSSIE-Org/Ogh#25` with explicit `IMPLEMENT` / `DEFER` / `REJECT` decisions.
- [`docs/csi-spec.md`](docs/csi-spec.md) — Versioned, provider-neutral **CSI v1** specification (Signed Capability Envelope, OAuth 2.0 + PKCE, `CSI-Sync` gap replay, circuit-breaker outage guarantee, purge receipts).
- [`docs/openapi.yaml`](docs/openapi.yaml) — Machine-readable OpenAPI 3.1 contract for CSI v1.

## Upstream Alignment (No Duplicate Research)

- Reuses on-device chat feasibility findings from [`AOSSIE-Org/Ogh` issue #26](https://github.com/AOSSIE-Org/Ogh/issues/26) and open [PR #48 (`ADR-019`)](https://github.com/AOSSIE-Org/Ogh/pull/48) *(cited honestly as open/unmerged as of December 2026)*.
- Uses exact canonical capability IDs defined in [`AOSSIE-Org/Ogh` issue #25](https://github.com/AOSSIE-Org/Ogh/issues/25).
- Respects `AOSSIE-Org/Ogh` `SPECIFICATION.md` invariants (`org.aossie.ogh` public native client, PKCE only, zero client secrets in APK).

## Roadmap

- [x] **Phase 1:** Platform matrix, provider model analysis, capability assessment, CSI v1 spec, OpenAPI 3.1 contract.
- [ ] **Phase 2:** TypeScript + Vinext + PostgreSQL reference provider (signup/login, OAuth 2.0 + PKCE, `chat.unified`, `chat.moderation`, `analytics.history`, `provider.notifications`, purge receipts).
- [ ] **Phase 3:** Automated security/failure test suite + Kubernetes manifests + free-tier HTTPS deployment (OCI/VPS).
- [ ] **Phase 4:** Live OGH integration, repeated multistream sessions, outage testing, showcase video, and streamer outreach validation.

## Setup & Tests

*Phase 1 contains specification and research documentation only (no runnable server yet). Executable setup, test commands, live HTTPS URL, and showcase video link will be added in Phases 2–4.*

## License

Apache License 2.0 — aligned with `everhush/cloud-ogh`.
