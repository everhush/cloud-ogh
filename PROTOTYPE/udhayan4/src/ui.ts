export function renderHomePage(issuer: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Cloud-OGH — CSI v1 Reference Provider</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 780px; margin: 2rem auto; padding: 0 1rem; line-height: 1.5; background: #0f1117; color: #e8ecf4; }
    h1, h2 { color: #7dd3fc; }
    .card { background: #181c26; border: 1px solid #2a3142; border-radius: 10px; padding: 1.1rem; margin: 1rem 0; }
    label { display: block; margin: .4rem 0; }
    input[type=text], input[type=email], input[type=password] { width: 100%; padding: .5rem; border-radius: 6px; border: 1px solid #394257; background: #0f1117; color: #e8ecf4; }
    button { background: #38bdf8; color: #08121f; border: 0; padding: .55rem 1rem; border-radius: 6px; font-weight: 600; cursor: pointer; margin-top: .5rem; }
    pre { background: #0b0d12; padding: .8rem; border-radius: 8px; overflow-x: auto; font-size: .82rem; }
    .badge { display: inline-block; padding: .15rem .5rem; border-radius: 999px; background: #1e3a5f; color: #93c5fd; font-size: .8rem; }
  </style>
</head>
<body>
  <h1>Cloud-OGH Reference Provider <span class="badge">CSI v1.0</span></h1>
  <p>Zero-Media, Proof-First companion service for local-first streaming apps (<code>org.aossie.ogh</code>). Video/audio capture, RTMP multistreaming, and recording archives stay 100% on your device.</p>

  <div class="card">
    <h2>1. Create Account</h2>
    <label>Display Name <input id="name" type="text" placeholder="Udhayan" /></label>
    <label>Email <input id="email" type="email" placeholder="you@example.com" /></label>
    <label>Password (min 8 chars) <input id="pw" type="password" /></label>
    <label><input id="promo" type="checkbox" /> Opt in to promotional emails (default: off)</label>
    <button onclick="signup()">Sign Up</button>
    <pre id="out-signup">Waiting...</pre>
  </div>

  <div class="card">
    <h2>2. Inspect Signed Discovery Envelope</h2>
    <p>Issuer: <code>${issuer}</code></p>
    <button onclick="loadDiscovery()">Load /.well-known/csi.json</button>
    <pre id="out-disc">Click to inspect...</pre>
  </div>

  <script>
    async function signup() {
      const r = await fetch('/v1/accounts/signup', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          display_name: document.getElementById('name').value,
          email: document.getElementById('email').value,
          password: document.getElementById('pw').value,
          promotional_opt_in: document.getElementById('promo').checked
        })
      });
      document.getElementById('out-signup').textContent = JSON.stringify(await r.json(), null, 2);
    }
    async function loadDiscovery() {
      const r = await fetch('/.well-known/csi.json');
      document.getElementById('out-disc').textContent = JSON.stringify(await r.json(), null, 2);
    }
  </script>
</body>
</html>`;
}
