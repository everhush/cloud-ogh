import { createServer } from "node:http";
import { createCsiApp } from "./app.ts";

const port = Number(process.env.PORT ?? "8787");
const issuer = process.env.CSI_ISSUER ?? `http://127.0.0.1:${port}`;
const residency = process.env.CSI_DATA_RESIDENCY ?? "local-dev";

const app = createCsiApp({ issuer, dataResidency: residency });
const server = createServer(app.handler);

server.listen(port, () => {
  console.log(`Cloud-OGH CSI v1 reference provider running at ${issuer}`);
  console.log(`Discovery envelope: ${issuer}/.well-known/csi.json`);
  console.log(`JWKS endpoint:      ${issuer}/.well-known/jwks.json`);
});
