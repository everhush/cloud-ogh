import assert from "node:assert/strict";
import { createPublicKey } from "node:crypto";
import { createServer, type Server } from "node:http";
import { after, before, describe, it } from "node:test";
import { createCsiApp, type CsiApp } from "../src/app.ts";
import { CsiCircuitBreaker } from "../src/client-circuit-breaker.ts";
import { sha256Base64Url, verifyPayloadEd25519 } from "../src/crypto.ts";

const CLIENT_ID = "org.aossie.ogh";
const REDIRECT_URI = "org.aossie.ogh://oauth/callback";

let server: Server;
let baseUrl: string;
let app: CsiApp;

async function jsonReq(
  path: string,
  opts: {
    method?: string;
    token?: string;
    version?: string;
    idem?: string;
    body?: unknown;
  } = {},
) {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  if (opts.version !== undefined) headers["CSI-Version"] = opts.version;
  else headers["CSI-Version"] = "1";
  if (opts.idem) headers["Idempotency-Key"] = opts.idem;
  const res = await fetch(`${baseUrl}${path}`, {
    method: opts.method ?? "GET",
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const data = (await res.json()) as Record<string, unknown>;
  return { status: res.status, data };
}

async function signupLoginAndAuthorize(email: string, password = "strong-password-123") {
  const su = await jsonReq("/v1/accounts/signup", {
    method: "POST",
    body: { email, password, display_name: email.split("@")[0] },
  });
  assert.equal(su.status, 201);

  const li = await jsonReq("/v1/accounts/login", {
    method: "POST",
    body: { email, password },
  });
  assert.equal(li.status, 200);
  const webSession = li.data.web_session as string;

  const verifier = "v".repeat(50) + email.length;
  const challenge = sha256Base64Url(verifier);
  const authz = await jsonReq("/v1/oauth/authorize", {
    method: "POST",
    body: {
      web_session: webSession,
      client_id: CLIENT_ID,
      redirect_uri: REDIRECT_URI,
      code_challenge: challenge,
      code_challenge_method: "S256",
      state: "state-123",
      approved: true,
    },
  });
  assert.equal(authz.status, 200);

  const tok = await jsonReq("/v1/oauth/token", {
    method: "POST",
    body: {
      grant_type: "authorization_code",
      client_id: CLIENT_ID,
      code: authz.data.code,
      code_verifier: verifier,
      redirect_uri: REDIRECT_URI,
    },
  });
  assert.equal(tok.status, 200);
  return {
    userId: su.data.user_id as string,
    webSession,
    promotionalOptIn: su.data.promotional_opt_in as boolean,
    accessToken: tok.data.access_token as string,
    refreshToken: tok.data.refresh_token as string,
  };
}

before(async () => {
  server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  assert(addr && typeof addr === "object");
  baseUrl = `http://127.0.0.1:${addr.port}`;
  app = createCsiApp({ issuer: baseUrl });
  server.on("request", app.handler);
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe("Cloud-OGH CSI v1 Reference Provider (T1-T14)", () => {
  it("T1: signed discovery envelope verifies against JWKS and enforces zero media retention", async () => {
    const jwksRes = await fetch(`${baseUrl}/.well-known/jwks.json`);
    const jwks = (await jwksRes.json()) as { keys: Array<Record<string, unknown>> };
    const pubKey = createPublicKey({ key: jwks.keys[0], format: "jwk" });

    const discRes = await fetch(`${baseUrl}/.well-known/csi.json`);
    assert.equal(discRes.status, 200);
    const { signature, ...unsigned } = (await discRes.json()) as Record<string, unknown>;
    assert.equal(unsigned.media_retention_seconds, 0);
    assert.equal(unsigned.issuer, baseUrl);
    assert.equal(verifyPayloadEd25519(unsigned, signature as string, pubKey), true);
  });

  it("T2 & T12: signup -> PKCE S256 token flow works and promotional_opt_in defaults to false", async () => {
    const userA = await signupLoginAndAuthorize("user-a@example.com");
    assert.equal(userA.promotionalOptIn, false);
    const caps = await jsonReq("/v1/capabilities", { token: userA.accessToken });
    assert.equal(caps.status, 200);
    assert.equal(caps.data.subject, userA.userId);
  });

  it("T3: rejects invalid PKCE code_verifier and code reuse", async () => {
    const li = await jsonReq("/v1/accounts/login", {
      method: "POST",
      body: { email: "user-a@example.com", password: "strong-password-123" },
    });
    const verifier = "a".repeat(60);
    const authz = await jsonReq("/v1/oauth/authorize", {
      method: "POST",
      body: {
        web_session: li.data.web_session,
        client_id: CLIENT_ID,
        redirect_uri: REDIRECT_URI,
        code_challenge: sha256Base64Url(verifier),
        code_challenge_method: "S256",
        approved: true,
      },
    });
    const bad = await jsonReq("/v1/oauth/token", {
      method: "POST",
      body: {
        grant_type: "authorization_code",
        client_id: CLIENT_ID,
        code: authz.data.code,
        code_verifier: "wrong-" + "b".repeat(54),
        redirect_uri: REDIRECT_URI,
      },
    });
    assert.equal(bad.status, 400);
    const ok = await jsonReq("/v1/oauth/token", {
      method: "POST",
      body: {
        grant_type: "authorization_code",
        client_id: CLIENT_ID,
        code: authz.data.code,
        code_verifier: verifier,
        redirect_uri: REDIRECT_URI,
      },
    });
    assert.equal(ok.status, 200);
    const reuse = await jsonReq("/v1/oauth/token", {
      method: "POST",
      body: {
        grant_type: "authorization_code",
        client_id: CLIENT_ID,
        code: authz.data.code,
        code_verifier: verifier,
        redirect_uri: REDIRECT_URI,
      },
    });
    assert.equal(reuse.status, 400);
  });

  it("T4: unsupported CSI-Version fails closed with 426", async () => {
    const userA = await signupLoginAndAuthorize("ver@example.com");
    const r = await jsonReq("/v1/capabilities", { token: userA.accessToken, version: "99" });
    assert.equal(r.status, 426);
  });

  it("T5: enforces strict cross-account isolation", async () => {
    const a = await signupLoginAndAuthorize("iso-a@example.com");
    const b = await signupLoginAndAuthorize("iso-b@example.com");
    const ses = await jsonReq("/v1/sessions", {
      method: "POST",
      token: a.accessToken,
      idem: "idem-session-iso-1",
      body: { title: "A Stream" },
    });
    assert.equal(ses.status, 201);
    const readByB = await jsonReq(`/v1/events?session_id=${ses.data.session_id}`, {
      token: b.accessToken,
    });
    assert.equal(readByB.status, 404);
  });

  it("T6: rejects denied consent and disabled capabilities", async () => {
    const u = await signupLoginAndAuthorize("cap@example.com");
    const denied = await jsonReq("/v1/oauth/authorize", {
      method: "POST",
      body: { web_session: u.webSession, approved: false },
    });
    assert.equal(denied.status, 403);
    await jsonReq("/v1/capabilities", {
      method: "PUT",
      token: u.accessToken,
      body: { capability_id: "chat.moderation", enabled: false },
    });
    const mod = await jsonReq("/v1/moderation/actions", {
      method: "POST",
      token: u.accessToken,
      idem: "idem-mod-denied-1",
      body: { target_connection_id: "conn_x", action: "add_filter", reason: "spam" },
    });
    assert.equal(mod.status, 403);
  });

  it("T7 & T8 & T9: single-target reply, idempotency, CSI-Sync gap replay, moderation, analytics", async () => {
    const u = await signupLoginAndAuthorize("flow@example.com");
    const ses = await jsonReq("/v1/sessions", {
      method: "POST",
      token: u.accessToken,
      idem: "idem-ses-flow-1",
      body: { title: "Live Demo" },
    });
    const conn = await jsonReq("/v1/connections", {
      method: "POST",
      token: u.accessToken,
      body: { platform: "twitch", channel_label: "@udhayan4" },
    });
    assert.equal(conn.status, 201);

    // Reject broadcast reply-to-all
    const bcast = await jsonReq("/v1/chat/replies", {
      method: "POST",
      token: u.accessToken,
      idem: "idem-reply-bcast-1",
      body: { session_id: ses.data.session_id, target_connection_ids: [conn.data.id], text: "hi" },
    });
    assert.equal(bcast.status, 400);

    // Valid reply + duplicate idempotent retry
    const r1 = await jsonReq("/v1/chat/replies", {
      method: "POST",
      token: u.accessToken,
      idem: "idem-reply-ok-1",
      body: { session_id: ses.data.session_id, target_connection_id: conn.data.id, text: "hello!" },
    });
    assert.equal(r1.status, 202);
    const r2 = await jsonReq("/v1/chat/replies", {
      method: "POST",
      token: u.accessToken,
      idem: "idem-reply-ok-1",
      body: { session_id: ses.data.session_id, target_connection_id: conn.data.id, text: "hello!" },
    });
    assert.equal(r2.status, 202);
    assert.equal(r2.data.idempotent_replay, true);
    assert.equal(r2.data.seq, r1.data.seq);

    // Ingest + cursor replay
    await jsonReq("/v1/chat/ingest", {
      method: "POST",
      token: u.accessToken,
      body: { session_id: ses.data.session_id, connection_id: conn.data.id, sender: "bob", text: "gg" },
    });
    const ev = await jsonReq(`/v1/events?session_id=${ses.data.session_id}&after_seq=1`, {
      token: u.accessToken,
    });
    assert.equal(ev.status, 200);
    assert.equal((ev.data.events as unknown[]).length, 1);
    assert.equal(ev.data.gap_detected, false);

    // Moderation
    const mod = await jsonReq("/v1/moderation/actions", {
      method: "POST",
      token: u.accessToken,
      idem: "idem-mod-ok-1",
      body: { target_connection_id: conn.data.id, action: "add_filter", reason: "anti-spam" },
    });
    assert.equal(mod.status, 200);

    // Analytics (metadata only)
    const an = await jsonReq(`/v1/analytics/sessions/${ses.data.session_id}`, {
      token: u.accessToken,
    });
    assert.equal(an.status, 200);
    assert.equal(an.data.media_stored, false);
    assert.equal(an.data.total_events, 2);
  });

  it("T10: rotating refresh token rejects reuse", async () => {
    const u = await signupLoginAndAuthorize("rot@example.com");
    const r1 = await jsonReq("/v1/oauth/token", {
      method: "POST",
      body: { grant_type: "refresh_token", client_id: CLIENT_ID, refresh_token: u.refreshToken },
    });
    assert.equal(r1.status, 200);
    const reuse = await jsonReq("/v1/oauth/token", {
      method: "POST",
      body: { grant_type: "refresh_token", client_id: CLIENT_ID, refresh_token: u.refreshToken },
    });
    assert.equal(reuse.status, 401);
  });

  it("T11: revocation returns signed PurgeReceipt and invalidates token immediately", async () => {
    const u = await signupLoginAndAuthorize("rev@example.com");
    const rev = await jsonReq("/v1/auth/revoke", { method: "POST", token: u.accessToken });
    assert.equal(rev.status, 200);
    const { signature, ...unsigned } = rev.data;
    assert.equal(verifyPayloadEd25519(unsigned, signature as string, app.keys.publicKey), true);

    const afterRev = await jsonReq("/v1/capabilities", { token: u.accessToken });
    assert.equal(afterRev.status, 401);
  });

  it("T13: outage triggers circuit breaker returning local_continue without throwing", async () => {
    const breaker = new CsiCircuitBreaker(1, 5000);
    app.store.simulatedOutage = true;
    try {
      const res = await breaker.call(() => fetch(`${baseUrl}/v1/capabilities`));
      assert.equal(res.ok, false);
      assert.equal(res.mode, "local_continue");
      assert.equal(breaker.isOpen(), true);
    } finally {
      app.store.simulatedOutage = false;
    }
  });

  it("T14: invalid bearer token is rejected with 401 INVALID_IDENTITY", async () => {
    const r = await jsonReq("/v1/capabilities", { token: "not-a-real-jwt" });
    assert.equal(r.status, 401);
  });
});
