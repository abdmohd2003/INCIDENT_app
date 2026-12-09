# Recruiter demo design

The entry page should explain a real incident workflow before asking the visitor to navigate the application. Keep the existing product name and authenticated workspace styling.

Palette: paper blue `#f3f6fb`, white `#ffffff`, ink navy `#16243a`, slate `#53647c`, cobalt `#315ce8`, recovery green `#267a5c`. Incident severity uses the existing red semantics. The landing page owns these tokens; the app's existing light/dark tokens are preserved.

Type: a local system sans stack for headings and body, with ordinary sentence case. Tabular timestamps belong to the timeline. No external font download is needed for the production build.

Layout: a left-aligned introduction and primary action beside a larger incident narrative. Below, three short engineering decisions connect implementation to behavior; a separate case-study page carries the technical detail.

```text
Product name                     Case study / Source

Problem and purpose       Fictional checkout incident
Explore demo              Response timeline and outcome
No account needed

Three engineering decisions with links to source
Author and project context
```

The timeline is the distinctive feature. It is a labeled preview of the same fictional scenario available in the app, not a fabricated screenshot or live telemetry. Keep surrounding chrome quiet, respect reduced motion, support keyboard focus and small screens, and avoid decorative card grids or gradients.

Review before implementation: rejected the generic dashboard-and-metrics hero because it hid the response story. The final direction leads with the incident and its evidence. Performance and uptime claims require actual measurements and are omitted from marketing copy.
