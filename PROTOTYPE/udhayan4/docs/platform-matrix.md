# Streaming Platform API & Hosting Feasibility Matrix

**Last verified:** December 20, 2026  
**Upstream reference:** Reuses on-device feasibility analysis from `AOSSIE-Org/Ogh` issue [#26](https://github.com/AOSSIE-Org/Ogh/issues/26) and open PR [#48 (`ADR-019`)](https://github.com/AOSSIE-Org/Ogh/pull/48) *(note: PR #48 is currently open/unmerged)*.

---

## 1. Platform Comparison Table

| Platform | Real-Time Chat Read | Chat Send | Auth / Client Model | Critical Limits & Review Gates | APK-Only Feasible? | Why Hosted Infra Is Needed |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Twitch** | **EventSub WebSocket** (`channel.chat.message`) — *receive-only* | **Helix REST** `POST /helix/chat/messages` *(cannot send over WS)* | OAuth 2.0 + PKCE; scopes: `user:read:chat` + `user:write:chat` (or `user:bot` + `channel:bot` for multi-channel bots) | Token refresh & EventSub reconnect management; bot scopes require separate broadcaster authorization | **Yes** (single user) | Optional for always-on moderation, historical analytics, and unified event fan-in |
| **YouTube Live** | Data API v3 `liveChatMessages.list` (polling) | Data API v3 `liveChatMessages.insert` | OAuth 2.0 + PKCE | **5 quota units/call**; default project quota = **10,000 units/day** (= max **2,000 calls/day**, ~33 min at 1s polling). Must honor `pollingIntervalMillis` | **Quota-constrained** | Centralized adaptive polling, caching, shared quota pooling, and quota audit approval |
| **Kick** | **Webhook** `chat.message.sent` (payload includes `created_at`, `replies_to`, `identity`) | Kick REST API (OAuth `chat:write`) | Confidential `Client ID` + `Client Secret` via Kick Developer Portal | Public **HTTPS webhook URL** required; must verify signature headers, timestamp freshness, and `Kick-Event-Message-Id` idempotency | **No** | Confidential client secret **cannot** live in an APK; requires public HTTPS webhook receiver |
| **TikTok LIVE** | **No official public real-time chat API** | **No official public API** | Restricted partner ecosystem | Unofficial scraping violates ToS and breaks frequently; must **not** be shipped as official support | **No** | Cannot safely solve with cloud infra either — mark as **unsupported / blocked on official API** |
| **Instagram Live** | Meta Graph API Webhook field: **`live_comments`** *(NOT `comments`)* | Graph API comment reply (restricted) | Meta Login; scopes: `instagram_manage_comments`, `instagram_basic` | Requires **Advanced Access + App Review**, Business/Creator account linked to a Facebook Page, `POST /{page-id}/subscribed_apps`, fires only while actively live | **No** | Requires confidential App Secret, public HTTPS challenge/webhook endpoint (`hub.verify_token`), and App Review |
| **Facebook Live** | Meta Page Webhook (`feed` / live video comment events) | Graph API comment endpoints | Meta Login; scopes: `pages_show_list`, `pages_read_engagement`, `pages_manage_metadata` | Requires **Advanced Access + App Review + Business Verification** and Page admin/editor role | **No** | Requires confidential App Secret, Page token lifecycle, Business Verification, and public HTTPS webhook |

---

## 2. Key Architectural Conclusions

1. **Unified multi-platform chat (`chat.unified`) genuinely requires a hosted provider.** Even though Twitch works on-device and YouTube is technically callable via PKCE, **Kick, Instagram Live, and Facebook Live all require confidential secrets and public HTTPS webhook endpoints** that violate OGH's native/public client invariant (`SPECIFICATION.md` §2: *zero client secrets in APK*).
2. **YouTube quota math justifies server-side adaptive polling.** At `5 units/call`, a naive 1s poll burns the entire `10,000 units/day` default quota in **33 minutes** (`2,000 × 1s = 2,000s`). A CSI provider should:
   - Strictly respect server-returned `pollingIntervalMillis`.
   - Deduplicate polling across viewers/sessions for the same broadcast.
   - Surface `quota_degraded` capability status honestly instead of failing silently.
3. **No fake platform claims.** TikTok LIVE has no official public real-time chat API. A compliant CSI provider **must** report TikTok LIVE as `unsupported` in `capabilities` rather than using brittle scraping.
