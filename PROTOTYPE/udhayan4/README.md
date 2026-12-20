# Cloud-OGH — GSoC 2027 Prototype (`@udhayan4`)

> **Zero-Media, Proof-First Cloud Services Interface (CSI v1) & Reference Provider**
> Independently deployable cloud companion for local-first streaming applications such as [OGH](https://github.com/AOSSIE-Org/Ogh).

## Architecture Boundary (Non-Negotiable)

| Stays Local on Device (OGH) | Provided by Cloud-OGH (CSI v1) |
| :--- | :--- |
| Camera / screen capture & encoding | Provider discovery & Ed25519-signed capability envelope |
| Direct RTMP / RTMPS multistreaming | Native OAuth 2.0 + PKCE (`org.aossie.ogh`) |
| Local recordings & archives | Multi-platform unified chat ingestion & single-target reply (`chat.unified`) |
| Avatar rendering (VTubing) | Moderation audit, metadata analytics, opt-in notifications |
| Native unified chat UI & reply routing | Optional pluggable BYO-Resource AI hooks (coming soon) |

**Explicitly excluded:** Cloud media relay, transcoding, fan-out, hosted recording archives, and cloud avatar rendering.

## What Makes This Prototype Unique

1. **Ed25519-Signed Capability Envelope (`/.well-known/csi.json` + `/.well-known/jwks.json`):** Clients cryptographically verify issuer, CSI version, `media_retention_seconds: 0`, TTLs, and fallback mode *before* sending tokens.
2. **`CSI-Sync` Monotonic Cursor + Gap Replay:** Per-session `seq` + `after_seq` replay + `gap_detected` flag + mandatory `Idempotency-Key`.
3. **Circuit-Breaker Local Continuity Guarantee (`src/client-circuit-breaker.ts`):** Any `5xx` or outage returns `local_continue` so RTMP/RTMPS keeps running uninterrupted.
4. **Adaptive Hybrid Model:** Lightweight secret-bearing core (Feature-Based) + optional BYO-Resource AI worker slots.
5. **Signed `PurgeReceipt` on Revocation (`POST /v1/auth/revoke`):** Invalidates tokens, clears transient buffers, and returns a verifiable Ed25519 receipt.

## Quick Start (Zero External Dependencies!)

**Requires:** Node.js `>= 22.18.0` (recommended: `24.x` LTS).

```bash
cd PROTOTYPE/udhayan4

# Run the reference provider website + CSI v1 API
npm start
# -> http://127.0.0.1:8787
# -> http://127.0.0.1:8787/.well-known/csi.json
# -> http://127.0.0.1:8787/.well-known/jwks.json

# Run the full automated test suite (T1-T14)
npm test
```

## Honest Implementation Status

- **Phase 1 (Complete):** Verified platform API matrix (`docs/platform-matrix.md`), Adaptive Hybrid evaluation (`docs/provider-models.md`), all 10 `AOSSIE-Org/Ogh#25` capability decisions (`docs/cloud-candidates.md`), CSI v1 spec (`docs/csi-spec.md`), OpenAPI 3.1 contract (`docs/openapi.yaml`).
- **Phase 2 (Complete):** Threat model (`docs/threat-model.md`), PostgreSQL schema (`db/schema.sql`), zero-dependency TypeScript reference provider (`src/`), provider website (`GET /`), Ed25519 discovery/JWKS/PurgeReceipt, OAuth 2.0 + PKCE (`S256`), rotating refresh tokens, `CSI-Sync`, circuit breaker, and automated test suite (`tests/csi.test.ts`).
  - *Note:* Uses an in-memory store mirroring `db/schema.sql` for zero-setup local/CI testing. PostgreSQL adapter + live HTTPS free-tier VPS/Kubernetes deployment come in Phase 3.
- **Phase 3 (Planned):** PostgreSQL persistence adapter, Kubernetes manifests, free-tier HTTPS deployment (OCI/VPS), measured resource/cost benchmarks.
- **Phase 4 (Planned):** Live OGH app integration during repeated multistream sessions, showcase video, outreach summary, and opening the single `[PROTOTYPE] udhayan4` PR.

## License

Apache License 2.0 — aligned with `everhush/cloud-ogh`.
