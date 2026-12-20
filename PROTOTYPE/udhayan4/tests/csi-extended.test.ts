import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { after, before, describe, it } from "node:test";
import { createCsiApp, type CsiApp } from "../src/app.ts";
import { sha256Base64Url } from "../src/crypto.ts";

const CLIENT_ID = "org.aossie.ogh";
const REDIRECT_URI = "org.aossie.ogh://oauth/callback";

let server: Server;
let baseUrl: string;
let app: CsiApp;

async function req(
  path: string,
  opts: { method?: string; token?: string; idem?: string; body?: unknown } = {},
) {
  const headers: Record<string, string> = { "CSI-Version": "1" };
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  if (opts.idem) headers["Idempotency-Key"] = opts.idem;
  const res = await fetch(`${baseUrl}${path}`, {
    method: opts.method ?? "GET",
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, text };
}

async function createUserToken(email: string, targetAppUrl = baseUrl) {
  const post = async (p: string, body: unknown) => {
    const r = await fetch(`${targetAppUrl}${p}`, {
      method: "POST",
      headers: { "content-type": "application/json", "CSI-Version": "1" },
      body: JSON.stringify(body),
    });
    return (await r.json()) as Record<string, unknown>;
  };
  await post("/v1/accounts/signup", { email, password: "strong-password-123" });
  const li = await post("/v1/accounts/login", { email, password: "strong-password-123" });
  const verifier = "z".repeat(52) + email.length;
  const authz = await post("/v1/oauth/authorize", {
    web_session: li.web_session,
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    code_challenge: sha256Base64Url(verifier),
    code_challenge_method: "S256",
    approved: true,
  });
  const tok = await post("/v1/oauth/token", {
    grant_type: "authorization_code",
    client_id: CLIENT_ID,
    code: authz.code,
    code_verifier: verifier,
    redirect_uri: REDIRECT_URI,
  });
  return tok.access_token as string;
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

describe("Cloud-OGH CSI v1 Extended Rubric Tests (T15-T24)", () => {
  it("T15: CSI-Sync reports gap_detected=true after transient buffer purge", async () => {
    const token = await createUserToken("gap@example.com");
    const sesRes = await req("/v1/sessions", {
      method: "POST",
      token,
      idem: "idem-gap-session-1",
      body: { title: "Gap Test" },
    });
    const ses = JSON.parse(sesRes.text) as { session_id: string };
    const connRes = await req("/v1/connections", {
      method: "POST",
      token,
      body: { platform: "youtube", channel_label: "@udhayan4" },
    });
    const conn = JSON.parse(connRes.text) as { id: string };
    await req("/v1/chat/ingest", {
      method: "POST",
      token,
      body: { session_id: ses.session_id, connection_id: conn.id, sender: "alice", text: "msg1" },
    });
    await req("/v1/chat/ingest", {
      method: "POST",
      token,
      body: { session_id: ses.session_id, connection_id: conn.id, sender: "bob", text: "msg2" },
    });

    // Simulate TTL buffer purge without revoking account
    const storedSession = app.store.sessions.get(ses.session_id);
    assert(storedSession);
    storedSession.purgedBeforeSeq = 2;
    storedSession.events = [];

    const evRes = await req(`/v1/events?session_id=${ses.session_id}&after_seq=0`, { token });
    assert.equal(evRes.status, 200);
    const ev = JSON.parse(evRes.text) as { gap_detected: boolean; events: unknown[] };
    assert.equal(ev.gap_detected, true);
    assert.equal(ev.events.length, 0);
  });

  it("T16: expired access token returns 401 TOKEN_EXPIRED with retryable=true", async () => {
    const expServer = createServer();
    await new Promise<void>((resolve) => expServer.listen(0, "127.0.0.1", resolve));
    const addr = expServer.address();
    assert(addr && typeof addr === "object");
    const expUrl = `http://127.0.0.1:${addr.port}`;
    const expApp = createCsiApp({ issuer: expUrl, accessTokenTtlSeconds: -1 });
    expServer.on("request", expApp.handler);
    try {
      const expiredToken = await createUserToken("exp@example.com", expUrl);
      const res = await fetch(`${expUrl}/v1/capabilities`, {
        headers: { authorization: `Bearer ${expiredToken}`, "CSI-Version": "1" },
      });
      assert.equal(res.status, 401);
      const body = (await res.json()) as { error: { code: string; retryable: boolean } };
      assert.equal(body.error.code, "TOKEN_EXPIRED");
      assert.equal(body.error.retryable, true);
    } finally {
      await new Promise<void>((resolve) => expServer.close(() => resolve()));
    }
  });

  it("T17: notification preferences require explicit boolean promotional_opt_in", async () => {
    const token = await createUserToken("notif@example.com");
    const bad = await req("/v1/notifications/preferences", {
      method: "PUT",
      token,
      body: { promotional_opt_in: "yes" },
    });
    assert.equal(bad.status, 400);
    const ok = await req("/v1/notifications/preferences", {
      method: "PUT",
      token,
      body: { promotional_opt_in: false, maintenance_alerts: true, capability_changes: true },
    });
    assert.equal(ok.status, 200);
    const data = JSON.parse(ok.text) as { promotional_opt_in: boolean };
    assert.equal(data.promotional_opt_in, false);
  });

  it("T18: rejects TikTok LIVE with 400 TARGET_UNSUPPORTED (no unofficial scraping)", async () => {
    const token = await createUserToken("tiktok@example.com");
    const res = await req("/v1/connections", {
      method: "POST",
      token,
      body: { platform: "tiktok", channel_label: "@creator" },
    });
    assert.equal(res.status, 400);
    const data = JSON.parse(res.text) as { error: { code: string } };
    assert.equal(data.error.code, "TARGET_UNSUPPORTED");
  });

  it("T19: /health returns 200 when healthy and 503 during simulated outage", async () => {
    const healthy = await req("/health");
    assert.equal(healthy.status, 200);
    app.store.simulatedOutage = true;
    try {
      const down = await req("/health");
      assert.equal(down.status, 503);
    } finally {
      app.store.simulatedOutage = false;
    }
  });

  it("T20: provider website GET / serves valid HTML", async () => {
    const res = await fetch(`${baseUrl}/`);
    assert.equal(res.status, 200);
    const ct = res.headers.get("content-type") ?? "";
    assert.match(ct, /text\/html/);
    const html = await res.text();
    assert.match(html, /Cloud-OGH Reference Provider/);
    assert.match(html, /default: off/);
  });

  it("T21: GET /favicon.ico returns 204 (no console 426 error)", async () => {
    const res = await fetch(`${baseUrl}/favicon.ico`);
    assert.equal(res.status, 204);
  });

  it("T22: unknown non-/v1/ route returns 404 (not 426 VERSION_MISMATCH)", async () => {
    const res = await fetch(`${baseUrl}/robots.txt`);
    assert.equal(res.status, 404);
    const body = (await res.json()) as { error: { code: string } };
    assert.equal(body.error.code, "NOT_FOUND");
  });

  it("T23: oversized request body returns 413 PAYLOAD_TOO_LARGE", async () => {
    const res = await fetch(`${baseUrl}/v1/accounts/signup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "big@example.com", password: "a".repeat(70000) }),
    });
    assert.equal(res.status, 413);
    const body = (await res.json()) as { error: { code: string } };
    assert.equal(body.error.code, "PAYLOAD_TOO_LARGE");
  });

  it("T24: /v1/events handles invalid/non-numeric after_seq and limit safely", async () => {
    const token = await createUserToken("nan@example.com");
    const sesRes = await req("/v1/sessions", {
      method: "POST",
      token,
      idem: "idem-nan-session-1",
      body: { title: "Safe Query Test" },
    });
    const ses = JSON.parse(sesRes.text) as { session_id: string };
    const evRes = await req(`/v1/events?session_id=${ses.session_id}&after_seq=abc&limit=xyz`, {
      token,
    });
    assert.equal(evRes.status, 200);
    const ev = JSON.parse(evRes.text) as { next_seq: number; events: unknown[] };
    assert.equal(ev.next_seq, 0);
    assert.equal(ev.events.length, 0);
  });
});
