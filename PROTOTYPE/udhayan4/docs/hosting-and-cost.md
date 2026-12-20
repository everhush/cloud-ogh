# Free-Tier Hosting, Deployment & Cost Evaluation

> **Rule compliance:** No paid resources or sponsorships are assumed. All options below use eligible free-tier accounts owned by the contributor (never org/mentor accounts).

## 1. Free-Tier Options Compared

| Option | Free Allowance | HTTPS | Postgres | Kubernetes? | Best For |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Oracle Cloud Always Free (OCI ARM)** | Up to 4 OCPU / 24 GB RAM VM *(region capacity varies)* | Caddy / cert-manager (Let's Encrypt) | Local Postgres or K3s StatefulSet | **Yes (K3s)** | Best long-running free-tier CSI + K3s host |
| **Neon / Supabase Free Postgres** | ~0.5 GB storage, serverless scale-to-zero | Managed TLS | **Yes (managed)** | No | Pair with any tiny stateless host |
| **Local Linux / Windows WSL2 + Tunnel** | \$0 | Cloudflare Quick Tunnel / Tailscale Funnel | Local Postgres | Yes (`kind` / `k3s`) | Instant reproducible testing without credit card |

*Note: Always verify current provider quotas, region availability, and billing alerts before provisioning.*

## 2. Estimated Footprint (Zero-Media Core Plane)

Because Cloud-OGH **never relays video, transcodes audio, or stores recordings**, resource usage is minimal:

| Metric | Idle | Active (~50 concurrent chat streams) |
| :--- | :---: | :---: |
| **CPU** | `< 10m` | `50m – 250m` |
| **RAM** | `~45 – 64 MB` | `~90 – 180 MB` |
| **Storage (transient 24h chat + metadata)** | `< 20 MB` | `~100 – 500 MB` |
| **Video/Audio Bandwidth** | **0 B/s** | **0 B/s** *(stays on device)* |

*Figures above are engineering estimates pending measured benchmarks from the live Phase 4 deployment.*

## 3. Deploying on Kubernetes (K3s / `kind`)

```bash
# 1. Create namespace
kubectl create namespace cloud-ogh

# 2. Apply Postgres (replace CHANGE_ME_BEFORE_APPLY first!)
kubectl -n cloud-ogh apply -f k8s/postgres.yaml

# 3. Load db/schema.sql once Postgres is ready
kubectl -n cloud-ogh exec -i cloud-ogh-postgres-0 -- \
  psql -U cloud_ogh_app -d cloud_ogh < db/schema.sql

# 4. Update CSI_ISSUER in k8s/deployment.yaml and apply
kubectl -n cloud-ogh apply -f k8s/deployment.yaml

# 5. Verify health & signed discovery envelope
kubectl -n cloud-ogh get pods,svc,ingress
curl -sf https://<your-free-tier-domain>/health
curl -sf https://<your-free-tier-domain>/.well-known/csi.json
```

## 4. Security Hardening Included in `k8s/deployment.yaml`

- `automountServiceAccountToken: false`
- `runAsNonRoot: true`, `allowPrivilegeEscalation: false`, `readOnlyRootFilesystem: true`
- `capabilities.drop: ["ALL"]`, `seccompProfile: RuntimeDefault`
- `/health` readiness and liveness probes
- Explicit CPU/memory requests & limits suitable for free-tier clusters
