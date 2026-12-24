import type { IncomingMessage, ServerResponse } from "node:http";
import {
  createProviderKeyPair,
  hashPassword,
  randomToken,
  sha256Hex,
  signJwtEdDsa,
  signPayloadEd25519,
  verifyJwtEdDsa,
  verifyPassword,
  verifyPkceS256,
  type AccessTokenClaims,
  type ProviderKeyPair,
} from "./crypto.ts";
import {
  CANONICAL_CAPABILITIES,
  InMemoryCsiStore,
  type PlatformConnection,
  type StreamSession,
  type UserRecord,
} from "./store.ts";
import { renderHomePage } from "./ui.ts";

export interface CsiAppConfig {
  issuer: string;
  dataResidency?: string;
  keys?: ProviderKeyPair;
  store?: InMemoryCsiStore;
  accessTokenTtlSeconds?: number;
}

export interface CsiApp {
  keys: ProviderKeyPair;
  store: InMemoryCsiStore;
  handler: (req: IncomingMessage, res: ServerResponse) => void;
}

const DEFAULT_ENABLED_CAPS = [
  "chat.unified",
  "chat.moderation",
  "analytics.history",
  "provider.notifications",
];

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body, null, 2);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(payload);
}

function sendError(
  res: ServerResponse,
  status: number,
  code: string,
  message: string,
  retryable = false,
): void {
  sendJson(res, status, {
    error: {
      code,
      message,
      retryable,
      csi_version: "1.0",
      request_id: `req_${randomToken(8)}`,
    },
  });
}

async function readBody(req: IncomingMessage, maxBytes = 64 * 1024): Promise<string> {
  return await new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let tooLarge = false;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) { tooLarge = true; chunks.length = 0; return; }
      if (!tooLarge) chunks.push(chunk);
    });
    req.on('end', () => tooLarge ? reject(new Error('BODY_TOO_LARGE')) : resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function parseJsonBody<T>(raw: string): T | null {
  if (!raw.trim()) return {} as T;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function createCsiApp(config: CsiAppConfig): CsiApp {
  const issuer = config.issuer.replace(/\/+$/, "");
  const dataResidency = config.dataResidency ?? "local-dev";
  const accessTokenTtlSeconds = config.accessTokenTtlSeconds ?? 900; // 15 minutes
  const keys = config.keys ?? createProviderKeyPair();
  const store = config.store ?? new InMemoryCsiStore();

  function issueTokens(user: UserRecord, clientId: string, scope: string) {
    const nowSec = Math.floor(Date.now() / 1000);
    const claims: AccessTokenClaims = {
      sub: user.id,
      iss: issuer,
      jti: `jti_${randomToken(12)}`,
      scope,
      iat: nowSec,
      exp: nowSec + accessTokenTtlSeconds,
      client_id: clientId,
    };
    const accessToken = signJwtEdDsa(claims, keys);
    const refreshToken = `rt_${randomToken(24)}`;
    store.refreshTokens.set(sha256Hex(refreshToken), {
      tokenHash: sha256Hex(refreshToken),
      userId: user.id,
      clientId,
      scope,
      expiresAtMs: Date.now() + 7 * 24 * 60 * 60 * 1000,
      revoked: false,
    });
    return {
      access_token: accessToken,
      token_type: "Bearer",
      expires_in: accessTokenTtlSeconds,
      refresh_token: refreshToken,
      scope,
    };
  }

  function authenticate(req: IncomingMessage, res: ServerResponse): {
    user: UserRecord;
    claims: AccessTokenClaims;
  } | null {
    const auth = req.headers.authorization;
    if (!auth || !auth.startsWith("Bearer ")) {
      sendError(res, 401, "INVALID_IDENTITY", "Missing or malformed Bearer token.");
      return null;
    }
    const token = auth.slice("Bearer ".length).trim();
    const claims = verifyJwtEdDsa(token, keys.publicKey);
    if (!claims || claims.iss !== issuer) {
      sendError(res, 401, "INVALID_IDENTITY", "Token signature or issuer is invalid.");
      return null;
    }
    if (store.revokedJtis.has(claims.jti)) {
      sendError(res, 401, "TOKEN_REVOKED", "This access token has been revoked.");
      return null;
    }
    const nowSec = Math.floor(Date.now() / 1000);
    if (claims.exp <= nowSec) {
      sendError(res, 401, "TOKEN_EXPIRED", "Access token has expired.", true);
      return null;
    }
    const user = store.usersById.get(claims.sub);
    if (!user) {
      sendError(res, 401, "INVALID_IDENTITY", "Account no longer exists.");
      return null;
    }
    return { user, claims };
  }

  function checkCsiVersion(req: IncomingMessage, res: ServerResponse): boolean {
    const version = req.headers["csi-version"];
    if (version !== "1") {
      sendJson(res, 426, {
        error: {
          code: "VERSION_MISMATCH",
          message: "Unsupported or missing CSI-Version header. Supported versions: ['1'].",
          retryable: false,
          csi_version: "1.0",
          supported_versions: ["1"],
          request_id: `req_${randomToken(8)}`,
        },
      });
      return false;
    }
    return true;
  }

  function checkIdempotencyKey(
    req: IncomingMessage,
    res: ServerResponse,
    userId: string,
  ): { key: string; replayed: boolean } | null {
    const rawKey = req.headers["idempotency-key"];
    if (typeof rawKey !== "string" || rawKey.length < 8 || rawKey.length > 128) {
      sendError(
        res,
        400,
        "MISSING_IDEMPOTENCY_KEY",
        "Idempotency-Key header (8-128 chars) is required for mutating requests.",
      );
      return null;
    }
    const cacheKey = `${userId}:${rawKey}`;
    const cached = store.idempotency.get(cacheKey);
    if (cached) {
      sendJson(res, cached.statusCode, {
        ...cached.body,
        idempotent_replay: true,
      });
      return { key: cacheKey, replayed: true };
    }
    return { key: cacheKey, replayed: false };
  }

  function saveIdempotentResponse(
    res: ServerResponse,
    cacheKey: string,
    statusCode: number,
    body: Record<string, unknown>,
  ): void {
    store.idempotency.set(cacheKey, { statusCode, body });
    sendJson(res, statusCode, body);
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const method = req.method ?? "GET";
    const url = new URL(req.url ?? "/", issuer);
    const path = url.pathname;

    // 0. Silence browser favicon requests cleanly (avoids console 426 error)
    if ((method === "GET" || method === "HEAD") && path === "/favicon.ico") {
      res.writeHead(204, { "cache-control": "public, max-age=86400" });
      res.end();
      return;
    }

    // 1. Public Provider Website
    if ((method === "GET" || method === "HEAD") && path === "/") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(method === "HEAD" ? undefined : renderHomePage(issuer));
      return;
    }

    // 2. Health check
    if ((method === "GET" || method === "HEAD") && path === "/health") {
      if (store.simulatedOutage) {
        sendError(res, 503, "PROVIDER_DEGRADED", "Provider is currently unavailable.", true);
        return;
      }
      if (method === "HEAD") {
        res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
        res.end();
        return;
      }
      sendJson(res, 200, { status: "ok", csi_version: "1.0", media_retention_seconds: 0 });
      return;
    }

    // 3. Public JWKS endpoint (for verifying discovery & purge receipts)
    if (method === "GET" && path === "/.well-known/jwks.json") {
      sendJson(res, 200, { keys: [keys.publicJwk] });
      return;
    }

    // 4. Signed Capability Envelope (CSI Discovery)
    if (method === "GET" && path === "/.well-known/csi.json") {
      const envelope = {
        csi_version: "1.0",
        supported_versions: ["1"],
        issuer,
        authorization_endpoint: `${issuer}/v1/oauth/authorize`,
        token_endpoint: `${issuer}/v1/oauth/token`,
        revocation_endpoint: `${issuer}/v1/auth/revoke`,
        jwks_uri: `${issuer}/.well-known/jwks.json`,
        data_residency: dataResidency,
        media_retention_seconds: 0,
        capabilities: CANONICAL_CAPABILITIES,
      };
      const signature = signPayloadEd25519(envelope, keys);
      sendJson(res, 200, { ...envelope, signature });
      return;
    }

    // Non-/v1/ unknown paths return 404 (not 426 VERSION_MISMATCH)
    if (!path.startsWith("/v1/")) {
      sendError(res, 404, "NOT_FOUND", `Route not found: ${method} ${path}`);
      return;
    }

    // Simulate outage for all /v1/* endpoints when enabled
    if (store.simulatedOutage) {
      sendError(
        res,
        503,
        "PROVIDER_DEGRADED",
        "Provider temporarily unavailable. Continue local streaming.",
        true,
      );
      return;
    }

    // 5. Account Signup (Provider Website)
    if (method === "POST" && path === "/v1/accounts/signup") {
      const raw = await readBody(req);
      const body = parseJsonBody<{
        email?: string;
        password?: string;
        display_name?: string;
        promotional_opt_in?: boolean;
      }>(raw);
      if (!body || !body.email || !body.password || body.password.length < 8) {
        sendError(
          res,
          400,
          "INVALID_INPUT",
          "Valid email and password (min 8 chars) are required.",
        );
        return;
      }
      const normalizedEmail = body.email.trim().toLowerCase();
      if (store.usersByEmail.has(normalizedEmail)) {
        sendError(res, 409, "ACCOUNT_EXISTS", "An account with this email already exists.");
        return;
      }
      const user: UserRecord = {
        id: `usr_${randomToken(8)}`,
        email: normalizedEmail,
        displayName: (body.display_name ?? normalizedEmail.split("@")[0]).trim(),
        passwordHash: hashPassword(body.password),
        // Promotional notifications MUST default to false (strict opt-in).
        promotionalOptIn: body.promotional_opt_in === true,
        maintenanceAlerts: true,
        capabilityChanges: true,
        enabledCapabilities: new Set(DEFAULT_ENABLED_CAPS),
      };
      store.usersById.set(user.id, user);
      store.usersByEmail.set(user.email, user);
      sendJson(res, 201, {
        user_id: user.id,
        email: user.email,
        display_name: user.displayName,
        promotional_opt_in: user.promotionalOptIn,
      });
      return;
    }

    // 6. Account Login (returns web session token for authorize consent step)
    if (method === "POST" && path === "/v1/accounts/login") {
      const raw = await readBody(req);
      const body = parseJsonBody<{ email?: string; password?: string }>(raw);
      if (!body?.email || !body.password) {
        sendError(res, 400, "INVALID_INPUT", "Email and password are required.");
        return;
      }
      const user = store.usersByEmail.get(body.email.trim().toLowerCase());
      if (!user || !verifyPassword(body.password, user.passwordHash)) {
        sendError(res, 401, "INVALID_IDENTITY", "Invalid email or password.");
        return;
      }
      const webToken = `ws_${randomToken(18)}`;
      store.webSessions.set(webToken, user.id);
      sendJson(res, 200, { web_session: webToken, user_id: user.id });
      return;
    }

    // 7. OAuth 2.0 Authorization Code issuance with PKCE S256
    if (method === "POST" && path === "/v1/oauth/authorize") {
      const raw = await readBody(req);
      const body = parseJsonBody<{
        web_session?: string;
        client_id?: string;
        redirect_uri?: string;
        scope?: string;
        code_challenge?: string;
        code_challenge_method?: string;
        state?: string;
        approved?: boolean;
      }>(raw);
      if (!body?.web_session || !store.webSessions.has(body.web_session)) {
        sendError(res, 401, "INVALID_IDENTITY", "Valid web_session required to authorize.");
        return;
      }
      if (body.approved === false) {
        sendError(res, 403, "CONSENT_REQUIRED", "User denied authorization consent.");
        return;
      }
      if (
        !body.client_id ||
        !body.redirect_uri ||
        !body.code_challenge ||
        body.code_challenge_method !== "S256"
      ) {
        sendError(
          res,
          400,
          "INVALID_INPUT",
          "client_id, redirect_uri, code_challenge, and code_challenge_method='S256' are required.",
        );
        return;
      }
      const userId = store.webSessions.get(body.web_session)!;
      const code = `ac_${randomToken(18)}`;
      const codeHash = sha256Hex(code);
      store.authCodes.set(codeHash, {
        codeHash,
        userId,
        clientId: body.client_id,
        redirectUri: body.redirect_uri,
        scope: body.scope ?? "chat.read chat.write moderation.write analytics.read notifications.write",
        codeChallenge: body.code_challenge,
        expiresAtMs: Date.now() + 5 * 60 * 1000,
        consumed: false,
      });
      sendJson(res, 200, { code, state: body.state ?? null, redirect_uri: body.redirect_uri });
      return;
    }

    // 8. OAuth 2.0 Token Exchange (PKCE authorization_code & rotating refresh_token)
    if (method === "POST" && path === "/v1/oauth/token") {
      const raw = await readBody(req);
      const params =
        (req.headers["content-type"] ?? "").includes("application/json")
          ? (parseJsonBody<Record<string, string>>(raw) ?? {})
          : Object.fromEntries(new URLSearchParams(raw).entries());

      if (params.grant_type === "authorization_code") {
        const { code, code_verifier, client_id, redirect_uri } = params;
        if (!code || !code_verifier || !client_id || !redirect_uri) {
          sendError(res, 400, "INVALID_INPUT", "Missing required PKCE token parameters.");
          return;
        }
        const record = store.authCodes.get(sha256Hex(code));
        if (!record || record.consumed || record.expiresAtMs <= Date.now()) {
          sendError(res, 400, "INVALID_GRANT", "Authorization code is invalid, expired, or already used.");
          return;
        }
        if (record.clientId !== client_id || record.redirectUri !== redirect_uri) {
          sendError(res, 400, "INVALID_GRANT", "client_id or redirect_uri mismatch.");
          return;
        }
        if (!verifyPkceS256(code_verifier, record.codeChallenge)) {
          sendError(res, 400, "INVALID_GRANT", "PKCE S256 verification failed.");
          return;
        }
        record.consumed = true;
        const user = store.usersById.get(record.userId);
        if (!user) {
          sendError(res, 401, "INVALID_IDENTITY", "User not found.");
          return;
        }
        sendJson(res, 200, issueTokens(user, record.clientId, record.scope));
        return;
      }

      if (params.grant_type === "refresh_token") {
        const { refresh_token, client_id } = params;
        if (!refresh_token || !client_id) {
          sendError(res, 400, "INVALID_INPUT", "refresh_token and client_id are required.");
          return;
        }
        const rt = store.refreshTokens.get(sha256Hex(refresh_token));
        if (!rt || rt.revoked || rt.expiresAtMs <= Date.now() || rt.clientId !== client_id) {
          sendError(res, 401, "TOKEN_REVOKED", "Refresh token is invalid, expired, or already rotated.");
          return;
        }
        rt.revoked = true; // Rotate: old token cannot be reused.
        const user = store.usersById.get(rt.userId);
        if (!user) {
          sendError(res, 401, "INVALID_IDENTITY", "User not found.");
          return;
        }
        sendJson(res, 200, issueTokens(user, rt.clientId, rt.scope));
        return;
      }

      sendError(res, 400, "UNSUPPORTED_GRANT", "Supported grants: authorization_code, refresh_token.");
      return;
    }

    // 9. Revoke & Signed PurgeReceipt (intentionally version-tolerant so clients can always disconnect safely)
    if (method === "POST" && path === "/v1/auth/revoke") {
      const auth = authenticate(req, res);
      if (!auth) return;
      store.revokedJtis.add(auth.claims.jti);
      const purged = store.purgeUserTransientData(auth.user.id);
      const receiptBody = {
        receipt_id: `rcpt_${randomToken(10)}`,
        revoked_at: new Date().toISOString(),
        subject_hash: sha256Hex(auth.user.id),
        transient_buffers_purged: purged,
        media_retention_seconds: 0,
      };
      const signature = signPayloadEd25519(receiptBody, keys);
      sendJson(res, 200, { ...receiptBody, signature });
      return;
    }

    // All remaining /v1/* endpoints require valid CSI-Version + Bearer auth
    if (!checkCsiVersion(req, res)) return;
    const auth = authenticate(req, res);
    if (!auth) return;
    const { user } = auth;

    // 10. Account-scoped Capabilities
    if (method === "GET" && path === "/v1/capabilities") {
      const caps = CANONICAL_CAPABILITIES.map((cap) => ({
        ...cap,
        status:
          cap.status === "available" && !user.enabledCapabilities.has(cap.id)
            ? "unsupported"
            : cap.status,
      }));
      sendJson(res, 200, {
        csi_version: "1.0",
        subject: user.id,
        capabilities: caps,
      });
      return;
    }

    // 11. Toggle account capability (for testing capability changes)
    if (method === "PUT" && path === "/v1/capabilities") {
      const raw = await readBody(req);
      const body = parseJsonBody<{ capability_id?: string; enabled?: boolean }>(raw);
      if (!body?.capability_id || typeof body.enabled !== "boolean") {
        sendError(res, 400, "INVALID_INPUT", "capability_id and boolean enabled are required.");
        return;
      }
      if (body.enabled) user.enabledCapabilities.add(body.capability_id);
      else user.enabledCapabilities.delete(body.capability_id);
      sendJson(res, 200, {
        capability_id: body.capability_id,
        enabled: body.enabled,
      });
      return;
    }

    // 12. Create Stream Session
    if (method === "POST" && path === "/v1/sessions") {
      const idem = checkIdempotencyKey(req, res, user.id);
      if (!idem || idem.replayed) return;
      const raw = await readBody(req);
      const body = parseJsonBody<{ title?: string }>(raw);
      const session: StreamSession = {
        id: `ses_${randomToken(8)}`,
        userId: user.id,
        title: (body?.title ?? "Untitled Stream").trim(),
        nextSeq: 1,
        startedAt: new Date().toISOString(),
        events: [],
        purgedBeforeSeq: 0,
      };
      store.sessions.set(session.id, session);
      saveIdempotentResponse(res, idem.key, 201, {
        session_id: session.id,
        title: session.title,
        started_at: session.startedAt,
      });
      return;
    }

    // 13. Register Platform Connection (Twitch / YouTube / Kick / IG / FB)
    if (method === "POST" && path === "/v1/connections") {
      const raw = await readBody(req);
      const body = parseJsonBody<{
        platform?: PlatformConnection["platform"];
        channel_label?: string;
        can_send_reply?: boolean;
      }>(raw);
      const allowed = new Set(["twitch", "youtube", "kick", "instagram", "facebook"]);
      if (!body?.platform || !allowed.has(body.platform) || !body.channel_label) {
        sendError(
          res,
          400,
          "TARGET_UNSUPPORTED",
          "Supported platforms: twitch, youtube, kick, instagram, facebook (TikTok LIVE has no official chat API).",
        );
        return;
      }
      const conn: PlatformConnection = {
        id: `conn_${randomToken(8)}`,
        userId: user.id,
        platform: body.platform,
        channelLabel: body.channel_label,
        canSendReply: body.can_send_reply !== false,
        status: "connected",
      };
      store.connections.set(conn.id, conn);
      sendJson(res, 201, conn);
      return;
    }

    // 14. Ingest chat message (webhook adapter entrypoint)
    if (method === "POST" && path === "/v1/chat/ingest") {
      if (!user.enabledCapabilities.has("chat.unified")) {
        sendError(res, 403, "CAPABILITY_DENIED", "chat.unified is not enabled for this account.");
        return;
      }
      const raw = await readBody(req);
      const body = parseJsonBody<{
        session_id?: string;
        connection_id?: string;
        sender?: string;
        text?: string;
      }>(raw);
      const session = body?.session_id ? store.sessions.get(body.session_id) : undefined;
      const conn = body?.connection_id ? store.connections.get(body.connection_id) : undefined;
      if (!session || session.userId !== user.id || !conn || conn.userId !== user.id) {
        sendError(res, 404, "NOT_FOUND", "Session or connection not found for this account.");
        return;
      }
      const event = store.appendEvent(session, "chat.message", conn.platform, {
        connection_id: conn.id,
        channel: conn.channelLabel,
        sender: body?.sender ?? "viewer",
        text: body?.text ?? "",
      });
      sendJson(res, 201, event);
      return;
    }

    // 15. CSI-Sync Event Stream with monotonic cursor & gap recovery (safe numeric parsing)
    if (method === "GET" && path === "/v1/events") {
      const sessionId = url.searchParams.get("session_id") ?? "";
      const rawAfter = Number(url.searchParams.get("after_seq") ?? "0");
      const afterSeq = Number.isFinite(rawAfter) && rawAfter >= 0 ? Math.floor(rawAfter) : 0;
      const rawLimit = Number(url.searchParams.get("limit") ?? "100");
      const safeLimit = Number.isFinite(rawLimit) ? Math.floor(rawLimit) : 100;
      const limit = Math.min(Math.max(safeLimit, 1), 200);
      const session = store.sessions.get(sessionId);
      if (!session || session.userId !== user.id) {
        sendError(res, 404, "NOT_FOUND", "Session not found for this account.");
        return;
      }
      const gapDetected = session.purgedBeforeSeq > afterSeq;
      const filtered = session.events.filter((e) => e.seq > afterSeq).slice(0, limit);
      const nextSeq = filtered.length > 0 ? filtered[filtered.length - 1].seq : afterSeq;
      sendJson(res, 200, {
        session_id: session.id,
        events: filtered,
        next_seq: nextSeq,
        gap_detected: gapDetected,
      });
      return;
    }

    // 16. Explicit Single-Destination Reply (no reply-to-all)
    if (method === "POST" && path === "/v1/chat/replies") {
      if (!user.enabledCapabilities.has("chat.unified")) {
        sendError(res, 403, "CAPABILITY_DENIED", "chat.unified is not enabled for this account.");
        return;
      }
      const idem = checkIdempotencyKey(req, res, user.id);
      if (!idem || idem.replayed) return;

      const raw = await readBody(req);
      const body = parseJsonBody<{
        session_id?: string;
        target_connection_id?: string;
        target_connection_ids?: string[];
        reply_to_message_id?: string;
        text?: string;
      }>(raw);
      if (body?.target_connection_ids || !body?.target_connection_id) {
        sendError(
          res,
          400,
          "INVALID_INPUT",
          "Exactly one target_connection_id is required; broadcast reply-to-all is forbidden.",
        );
        return;
      }
      if (!body.session_id || !body.text || body.text.length > 500) {
        sendError(res, 400, "INVALID_INPUT", "session_id and text (1-500 chars) are required.");
        return;
      }
      const session = store.sessions.get(body.session_id);
      const conn = store.connections.get(body.target_connection_id);
      if (!session || session.userId !== user.id || !conn || conn.userId !== user.id) {
        sendError(res, 403, "CAPABILITY_DENIED", "Target session/connection does not belong to this account.");
        return;
      }
      if (!conn.canSendReply) {
        sendError(res, 403, "CAPABILITY_DENIED", "Target connection is read-only.");
        return;
      }
      const event = store.appendEvent(session, "chat.reply", conn.platform, {
        target_connection_id: conn.id,
        reply_to_message_id: body.reply_to_message_id ?? null,
        text: body.text,
      });
      saveIdempotentResponse(res, idem.key, 202, {
        accepted: true,
        event_id: event.event_id,
        seq: event.seq,
        target_connection_id: conn.id,
      });
      return;
    }

    // 17. Persistent Moderation Actions
    if (method === "POST" && path === "/v1/moderation/actions") {
      if (!user.enabledCapabilities.has("chat.moderation")) {
        sendError(res, 403, "CAPABILITY_DENIED", "chat.moderation is not enabled for this account.");
        return;
      }
      const idem = checkIdempotencyKey(req, res, user.id);
      if (!idem || idem.replayed) return;
      const raw = await readBody(req);
      const body = parseJsonBody<{
        target_connection_id?: string;
        action?: "delete_message" | "timeout_user" | "add_filter";
        reason?: string;
      }>(raw);
      const conn = body?.target_connection_id ? store.connections.get(body.target_connection_id) : undefined;
      if (
        !conn ||
        conn.userId !== user.id ||
        !body?.action ||
        !["delete_message", "timeout_user", "add_filter"].includes(body.action) ||
        !body.reason
      ) {
        sendError(res, 400, "INVALID_INPUT", "Valid target_connection_id, action, and reason are required.");
        return;
      }
      const audit = {
        id: `mod_${randomToken(8)}`,
        userId: user.id,
        connectionId: conn.id,
        action: body.action,
        reason: body.reason,
        createdAt: new Date().toISOString(),
      };
      store.moderationAudits.push(audit);
      saveIdempotentResponse(res, idem.key, 200, { applied: true, audit_id: audit.id, action: audit.action });
      return;
    }

    // 18. Metadata-only Session Analytics (no media archives)
    const analyticsMatch = /^\/v1\/analytics\/sessions\/([^/]+)$/.exec(path);
    if (method === "GET" && analyticsMatch) {
      if (!user.enabledCapabilities.has("analytics.history")) {
        sendError(res, 403, "CAPABILITY_DENIED", "analytics.history is not enabled for this account.");
        return;
      }
      const session = store.sessions.get(analyticsMatch[1]);
      if (!session || session.userId !== user.id) {
        sendError(res, 404, "NOT_FOUND", "Session not found for this account.");
        return;
      }
      const byPlatform: Record<string, number> = {};
      for (const e of session.events) {
        if (e.platform) byPlatform[e.platform] = (byPlatform[e.platform] ?? 0) + 1;
      }
      sendJson(res, 200, {
        session_id: session.id,
        total_events: session.events.length,
        by_platform: byPlatform,
        media_stored: false,
      });
      return;
    }

    // 19. Notification Preferences (promotional strictly opt-in)
    if (method === "PUT" && path === "/v1/notifications/preferences") {
      const raw = await readBody(req);
      const body = parseJsonBody<{
        promotional_opt_in?: boolean;
        maintenance_alerts?: boolean;
        capability_changes?: boolean;
      }>(raw);
      if (typeof body?.promotional_opt_in !== "boolean") {
        sendError(res, 400, "INVALID_INPUT", "Boolean promotional_opt_in is required.");
        return;
      }
      user.promotionalOptIn = body.promotional_opt_in;
      if (typeof body.maintenance_alerts === "boolean") user.maintenanceAlerts = body.maintenance_alerts;
      if (typeof body.capability_changes === "boolean") user.capabilityChanges = body.capability_changes;
      sendJson(res, 200, {
        promotional_opt_in: user.promotionalOptIn,
        maintenance_alerts: user.maintenanceAlerts,
        capability_changes: user.capabilityChanges,
      });
      return;
    }

    sendError(res, 404, "NOT_FOUND", `Route not found: ${method} ${path}`);
  }

  return {
    keys,
    store,
    handler: (req, res) => {
      handle(req, res).catch((err: unknown) => {
        if (!res.headersSent) {
          if (err instanceof Error && err.message === "BODY_TOO_LARGE") {
            sendError(res, 413, "PAYLOAD_TOO_LARGE", "Request body exceeds 64 KiB limit.");
            return;
          }
          sendError(res, 500, "PROVIDER_DEGRADED", "Unexpected internal error.", true);
        }
      });
    },
  };
}
