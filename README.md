# Cloud-OGH: Independent Cloud Service for Streaming Applications

Cloud-OGH is an independently deployable cloud service designed for compatible local-first streaming applications such as [OGH](https://github.com/AOSSIE-Org/Ogh), keeping core media capture, encoding, RTMP/RTMPS multistreaming, and local recordings on users' devices while providing cloud-backed capabilities through an open Cloud Services Interface (CSI).

[Report an issue](https://github.com/everhush/cloud-ogh/issues) · [Community](https://discord.gg/5HkAwUjNR) · [AI usage policy](https://everhush.org/ai-policy)

## Planned capabilities

- **Cloud Services Interface (CSI):** Provider-neutral contract covering trusted discovery, native OAuth/PKCE browser authorization callbacks, account-scoped capability discovery, feature operations/events, expiry, deduplication, and revocation.
- **Reference provider service:** Independently deployable provider website and backend service with account sign-up/sign-in, authorization/token exchange, consent management, capability reporting, and real feature integrations.
- **Candidate cloud workflows:** Platform feasibility research and scoped implementations for hosted streaming workflows (e.g., cross-platform chat integrations, bot automation, moderation, analytics, transcription, translation, summaries, highlights, and provider notifications), keeping primary media relay and recording archives local to the client.

## License

Licensed under the [Apache License, Version 2.0](LICENSE).
