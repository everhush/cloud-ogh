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
2. **`CSI-Sync` Monotonic Cursor + Gap Replay:** Per-session `seq` + `after_seq` replay + `gap_detected` flag + mandatory `Idempotency-Key` + safe numeric query parsing.
3. **Circuit-Breaker Local Continuity Guarantee (`src/client-circuit-breaker.ts`):** Any `5xx` or outage returns `local_continue` so RTMP/RTMPS keeps running uninterrupted.
4. **Adaptive Hybrid Model:** Lightweight secret-bearing core (Feature-Based) + optional BYO-Resource AI worker slots.
5. **Signed `PurgeReceipt` on Revocation (`POST /v1/auth/revoke`):** Invalidates tokens, clears transient buffers, and returns a verifiable Ed25519 receipt.

## Quick Start (Zero External Dependencies)

**Requires:** Node.js `>= 22.18.0` (recommended: `24.x` LTS).

```bash
cd PROTOTYPE/udhayan4

# Run the reference provider website + CSI v1 API
npm start
# -> http://127.0.0.1:8787
# -> http://127.0.0.1:8787/.well-known/csi.json
# -> http://127.0.0.1:8787/.well-known/jwks.json

# Run all 24 automated tests (T1-T24)
npm test
```

*(For public HTTPS testing, pass `CSI_ISSUER=https://<your-https-domain>` before `npm start` so the signed discovery envelope matches the exact public origin.)*

## Test & Verification Evidence

### Automated Test Suite (Local)

![Automated CSI v1 tests T1-T14 passing](testing%20.png)

![Automated CSI v1 tests T1-T20 passing (0 failures)](testing%201%20.png)

*Latest commit adds regression tests `T21–T24` (`favicon.ico` 204, non-`/v1/` 404, 413 body size limit, safe `after_seq`/`limit` query parsing). Run `npm test` on the latest branch to verify all 24 tests.*

### Live Public HTTPS End-to-End Verification (20/20 Passed)

Verified live over Cloudflare Quick Tunnel (`trycloudflare.com`, temporary demo tunnel):
- `GET /health` → `200 OK` (`media_retention_seconds: 0`)
- `GET /` → `200 OK` (`text/html`)
- `GET /.well-known/jwks.json` → `200 OK` (active `Ed25519` / `EdDSA` key)
- `GET /.well-known/csi.json` → `200 OK` (exact HTTPS `issuer`, 10 capabilities, signed)
- Signup (`promotional_opt_in: false` default) → login → OAuth 2.0 + PKCE `S256` (bad verifier `400`, valid exchange `200`)
- `CSI-Version: 99` → `426 VERSION_MISMATCH`, invalid JWT → `401 INVALID_IDENTITY`
- TikTok LIVE → `400 TARGET_UNSUPPORTED` (no scraping), broadcast reply-to-all → `400`
- Single-target reply + idempotent replay (`idempotent_replay: true`), `CSI-Sync` cursor replay, moderation action, metadata-only analytics (`media_stored: false`)
- Rotating refresh token (reuse blocked `401`), revocation with signed `PurgeReceipt` (subsequent request blocked `401`)

## Documentation & Artifacts

- [`docs/platform-matrix.md`](docs/platform-matrix.md) — Verified API/auth/quota/webhook matrix (YouTube, Twitch, Kick, TikTok LIVE, Instagram Live, Facebook Live), reusing `AOSSIE-Org/Ogh#26` and open PR `#48` (`ADR-019`).
- [`docs/provider-models.md`](docs/provider-models.md) — Feature-based vs. Resource-based vs. Adaptive Hybrid comparison.
- [`docs/cloud-candidates.md`](docs/cloud-candidates.md) — Assessment of all 10 canonical `AOSSIE-Org/Ogh#25` capability IDs.
- [`docs/csi-spec.md`](docs/csi-spec.md) — CSI v1 specification.
- [`docs/openapi.yaml`](docs/openapi.yaml) — OpenAPI 3.1 contract.
- [`docs/threat-model.md`](docs/threat-model.md) — STRIDE & failure-mode matrix mapped to `T1–T14`.
- [`docs/hosting-and-cost.md`](docs/hosting-and-cost.md) — Free-tier hosting comparison & Kubernetes deploy steps.
- [`docs/validation-log.md`](docs/validation-log.md) — Real session log template & honest production critique *(pending live OGH sessions)*.
- [`docs/outreach-summary.md`](docs/outreach-summary.md) — Streamer & community outreach log *(pending real responses)*.
- [`db/schema.sql`](db/schema.sql) — PostgreSQL schema mirroring the in-memory store (zero media/recording tables).
- [`k8s/`](k8s/) — Hardened Kubernetes manifests (`deployment.yaml`, `postgres.yaml`).

## Honest Status & Next Steps (Phase 4)

- [x] **Phase 1:** Platform matrix, provider model analysis, all 10 capability decisions, CSI v1 spec, OpenAPI 3.1 contract.
- [x] **Phase 2:** Threat model, PostgreSQL schema, zero-dependency TypeScript reference provider, provider website, Ed25519 discovery/JWKS/PurgeReceipt, OAuth 2.0 + PKCE (`S256`), `CSI-Sync`, circuit breaker, `T1–T14` tests.
- [x] **Phase 3:** Hardened K8s manifests, free-tier hosting/cost guide, validation & outreach logs, `T15–T24` tests, favicon/404/413/query bug fixes, live public HTTPS verification.
- [ ] **Phase 4 (In Progress):** Permanent free-tier HTTPS deploy (OCI/K3s), live native OGH multistream + outage validation, streamer outreach responses, and final showcase video link.

*Note: Local/CI tests use an in-memory store mirroring `db/schema.sql` for zero-setup reproducibility.*

## License

Apache License 2.0 — aligned with `everhush/cloud-ogh`.
