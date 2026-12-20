# Threat Model & Failure-Mode Matrix (CSI v1)

Maps every security threat and operational failure mode from the Cloud-OGH pre-evaluation rubric directly to its concrete mitigation and automated test ID (`tests/csi.test.ts`).

| ID | Category | Threat / Failure Mode | Impact | CSI v1 Mitigation | Test |
| :--- | :--- | :--- | :--- | :--- | :---: |
| **TM-01** | Spoofing | Malicious/MITM server impersonates a CSI provider | Token theft | HTTPS-only `issuer` exact match + **Ed25519-signed `/.well-known/csi.json`** verified against `/.well-known/jwks.json` | `T1` |
| **TM-02** | Tampering | OAuth code interception on mobile (`org.aossie.ogh`) | Account takeover | **OAuth 2.0 + PKCE (`S256`) only**; auth codes are single-use with 5-minute TTL | `T2`, `T3` |
| **TM-03** | Tampering | Incompatible client/server CSI schema version | Silent data corruption | Mandatory `CSI-Version: 1` header; unsupported versions fail closed with `426 Upgrade Required` | `T4` |
| **TM-04** | Info Disclosure | Cross-account read/write (User B accesses User A's chat/analytics) | Severe privacy breach | Every session, connection, event, and reply enforces strict `subject === auth.subject` checks | `T5` |
| **TM-05** | Consent Abuse | Provider runs unapproved feature or sends promo spam | Privacy/policy violation | Per-capability consent scopes (`403 CAPABILITY_DENIED`); `promotional_opt_in` defaults strictly to **`false`** | `T6`, `T12` |
| **TM-06** | Repudiation / Double-Send | Network retry double-posts a chat reply or moderation action | Spam / duplicate bans | Mandatory `Idempotency-Key` header returns cached result for retries | `T7` |
| **TM-07** | Broadcast Accident | Client accidentally sends reply to all platforms | Reputation/ToS risk | `target_connection_id` required (single destination only); missing/multi-target rejected with `400` | `T7` |
| **TM-08** | DoS / Dropped Packets | Mobile stream drops packets and silently misses moderation events | Missed abuse/events | **`CSI-Sync`** monotonic `seq` cursor + `?after_seq=` replay + `gap_detected: true` flag when purged | `T8` |
| **TM-09** | Credential Theft | Stolen refresh token replayed after rotation | Persistent hijack | Refresh tokens are **single-use rotating** and stored only as SHA-256 hashes | `T10` |
| **TM-10** | Residual Data | Disconnected account leaves transient chat buffers behind | Privacy violation | `POST /v1/auth/revoke` invalidates tokens, deletes transient user buffers, and returns an **Ed25519-signed `PurgeReceipt`** | `T11` |
| **TM-11** | Availability | Provider crashes (`503`) or loses internet mid-stream | Dropped live broadcast | Client `CsiCircuitBreaker` catches failures and returns **`local_continue`** so RTMP/RTMPS keeps running | `T13` |
| **TM-12** | Auth Bypass | Missing/forged/malformed bearer token | Unauthorized access | Strict signature + expiry + revocation check; fails closed with `401 INVALID_IDENTITY` | `T14` |
