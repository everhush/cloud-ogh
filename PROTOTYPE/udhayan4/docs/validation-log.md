# Real Hosted Usage & Production Validation Log

> **Integrity notice:** This log is a structured template for **real, repeated streaming sessions** performed during Phase 4. **No mock or fabricated session results are recorded here.** Replace each `PENDING` row with real dates, observations, and evidence after running the deployed service with native OGH.

## 1. Repeated Live Session Log

| Session # | Date (UTC) | Client Build (OGH) | Host / URL | Workflows Tested | Blockers / Bugs Found | Retest Status |
| :---: | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `PENDING` | `org.aossie.ogh` | `PENDING` | Signup, PKCE connect, live multistream + `chat.unified` | `PENDING` | `PENDING` |
| 2 | `PENDING` | `org.aossie.ogh` | `PENDING` | Disconnect/revoke (`PurgeReceipt`), reconnect, `CSI-Sync` replay | `PENDING` | `PENDING` |
| 3 | `PENDING` | `org.aossie.ogh` | `PENDING` | Simulated `503` provider outage — verify local RTMP stays live | `PENDING` | `PENDING` |

## 2. Comparison vs. Alternatives

| Criterion | Local-Only (OGH) | Full-Cloud SaaS (e.g. Restream/StreamElements) | Cloud-OGH (Adaptive Hybrid CSI) |
| :--- | :--- | :--- | :--- |
| **Setup effort** | Low | Low (single vendor lock-in) | Medium (connect provider once via PKCE) |
| **Privacy** | Highest (zero server) | Low (media + data on vendor) | High (zero media, TTL buffers, `PurgeReceipt`) |
| **Multi-platform chat** | Limited (Kick/IG/FB blocked) | Good | Good (behind secret-bearing core) |
| **Low-end device heat/CPU** | Best for RTMP | Offloaded | Best balance (local RTMP, cloud webhooks) |
| **Provider outage impact** | N/A | Stream can fail | **Local stream continues (`local_continue`)** |

## 3. Honest Critique: Why Would a Streamer or Provider NOT Use This?

1. **Meta & Kick App Review friction:** A self-hoster running their own Cloud-OGH instance still cannot easily receive Instagram/Facebook Live webhooks without completing Meta App Review and Business Verification.
2. **YouTube quota ceiling:** A shared public Cloud-OGH instance hits YouTube's default `10,000 units/day` ceiling quickly unless Google approves a quota extension.
3. **No TikTok LIVE official API:** Streamers who depend on TikTok LIVE chat will find an honest `unsupported` status rather than a working feed.
4. **Trust & operational responsibility:** Running a multi-tenant HTTPS service requires ongoing security patching, TLS renewal, and incident response — heavier than a purely local APK.
5. **No one-click hosted AI out of the box:** BYO-Resource workers keep costs sustainable, but non-technical streamers may prefer a bundled paid AI toggle over bringing their own API key.
