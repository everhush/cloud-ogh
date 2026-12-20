# Cloud Services Interface (CSI) Specification — `v1.0.0-draft`

**Design Goal:** *"Zero-Media, Proof-First, Local-First Graceful Degradation."*

---

## 1. Core Invariants

1. **Zero Media Plane:** CSI never carries raw video, encoded RTMP/RTMPS streams, or recording archives.
2. **Native Public Client Safety:** Mobile/desktop clients (`org.aossie.ogh`) use **OAuth 2.0 Authorization Code + PKCE (S256)** only. No client secrets are ever distributed to native clients.
3. **Version Negotiation:** Every request carries `CSI-Version: 1`. Unsupported versions fail closed with `426 Upgrade Required` and a supported-versions array.
4. **Local Continuity Guarantee:** Clients **must** wrap CSI calls in a circuit breaker. Any `5xx`, timeout, or token revocation transitions the UI to `provider_degraded` / `disconnected` **without interrupting local capture, encoding, or RTMP/RTMPS outputs**.
5. **Explicit Single-Destination Reply:** `POST /v1/chat/replies` requires an explicit `target_connection_id`. Broadcast / reply-to-all is rejected with `400 Bad Request`.
6. **Promotional Opt-In:** Provider status, security, and maintenance notices are transactional; promotional messages default to `false` and require explicit user opt-in.

---

## 2. Trusted Provider Discovery (`GET /.well-known/csi.json`)

Every compliant provider publishes a **Signed Capability Envelope** at `https://<provider-host>/.well-known/csi.json`:

- `csi_version` (e.g. `"1.0"`)
- `supported_versions` (e.g. `["1.0"]`)
- `issuer` (exact HTTPS origin — client rejects mismatches)
- `authorization_endpoint`, `token_endpoint`, `revocation_endpoint`, `jwks_uri`
- `data_residency` (region label)
- `media_retention_seconds` (`0` for compliant Zero-Media providers)
- `capabilities[]`: each item declares:
  - `id` (canonical ID from `AOSSIE-Org/Ogh#25`)
  - `model` (`"feature"` | `"byo_resource"`)
  - `status` (`"available"` | `"degraded"` | `"unsupported"` | `"coming_soon"`)
  - `required_scopes[]`
  - `transient_ttl_seconds`
  - `fallback_mode` (`"local_continue"` | `"read_only"`)
- `signature` (detached JWS verified against `jwks_uri`)

---

## 3. Authentication & Consent Lifecycle

1. Client fetches `/.well-known/csi.json`, validates `issuer` (HTTPS, exact match) and `supported_versions`.
2. Client opens system browser to `authorization_endpoint` with `code_challenge`, `code_challenge_method=S256`, `state`, `redirect_uri` (native callback for `org.aossie.ogh`), and requested `scope`.
3. User signs up / logs in on the **provider website**, reviews **explicit per-capability consent** (purpose + TTL + promotional opt-in toggle defaulting to `false`), and approves.
4. Client exchanges `code` + `code_verifier` at `token_endpoint` for short-lived `access_token` (`<= 15m`) + rotating `refresh_token`.
5. On disconnect/revoke (`POST /v1/auth/revoke`), the provider invalidates tokens **and** returns a **`purge_receipt`** (timestamp, subject hash, cleared transient buffer counts, receipt ID).

---

## 4. `CSI-Sync`: Idempotent Events & Gap Recovery

Streaming networks drop packets frequently. CSI events guarantee **at-least-once delivery with idempotent processing**:

- Every event stored by the provider has a **per-session monotonic integer `seq`** (`1, 2, 3, ...`) and a unique `event_id`.
- Clients poll/stream with `GET /v1/events?session_id=...&after_seq=<last_seen>&limit=100`.
- Responses include `next_seq` and `gap_detected: boolean` (true if oldest retained event > `after_seq + 1`).
- Mutating requests (`POST /v1/chat/replies`, `POST /v1/moderation/actions`, `POST /v1/sessions`) **require** an `Idempotency-Key` header. Duplicate keys return the original recorded result without double-posting to Twitch/YouTube/Kick.

---

## 5. Error Envelope (Uniform Across All Endpoints)

```json
{
  "error": {
    "code": "CAPABILITY_DENIED",
    "message": "This account does not have chat.moderation enabled.",
    "retryable": false,
    "csi_version": "1.0",
    "request_id": "req_01J..."
  }
}
```

Standard error codes: `INVALID_IDENTITY`, `VERSION_MISMATCH`, `CONSENT_REQUIRED`, `CAPABILITY_DENIED`, `TOKEN_EXPIRED`, `TOKEN_REVOKED`, `QUOTA_EXCEEDED`, `DUPLICATE_IDEMPOTENCY_KEY`, `PROVIDER_DEGRADED`, `TARGET_UNSUPPORTED`.
