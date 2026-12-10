# Recruiter demo redesign

See [DESIGN.md](../DESIGN.md) for the implemented Tracelorn identity, tokens, motion, and navigation. See [PRODUCT.md](../PRODUCT.md) for product truth and the beginner audience.

The old icon-only violet workspace obscured page names and used severity codes without explanation. This redesign makes navigation visible, replaces codes with readable labels plus their original codes, and puts the response story before historical charts. The guided checkout incident and Getting started page provide two routes for first-time visitors.

The landing page keeps a split composition but makes the response preview interactive. Its three stages are fictional summaries of the seeded checkout scenario; it is not live telemetry. The preview intentionally compresses the full five-state workflow into three chapters. The actual incident view displays all five states and defines the current one.

Implementation preserves the BFF session boundary, server-enforced roles, incident mutations, query invalidation, realtime tickets, and private demo notification receipts. The new visual layer does not change the authorization model.

Motion uses the already installed library, with one finite entrance and state-driven transitions. The Taste letters-assemble effect was not added: moving scattered letters would compete with the walkthrough and make the beginner flow harder to scan. The existing app remains a dynamic Next.js application rather than following the skill’s new-static-site scaffold.

The public name search rejected Tandrel, Veylane, and Traceloom because existing products used those names. Tracelorn had no obvious exact-name product match in the limited search on 2026-12-10. No availability claim is made.
