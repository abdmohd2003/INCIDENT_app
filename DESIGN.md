# Tracelorn interface

Tracelorn is calm, exact, and approachable. Its signature is the connected response path: impact, investigation, recovery, and the record that remains.

The landing page persuades through a working, explicitly fictional response walkthrough. The workspace supports operation: visible navigation, plain-language status descriptions, and active incidents before historical reporting. Getting started supports reading and links directly to real application routes.

## Tokens

The Taste palette deal selected blue-black-cornflower: background `#0a0d14`, card `#111722`, foreground `#e9edf3`, secondary text `#a2afc2`, line `#2b3545`, action `#5ab9fc`, action text `#0a0d14`. Status/severity colors carry meaning only. Light mode uses neutral white/grey surfaces and darker blue `#1673b8`; the workspace switch persists through next-themes.

Geist 400/500/600 is self-hosted with its SIL Open Font License in frontend/public/fonts. System monospace is reserved for identifiers and measurements. Workspace headings are 28px; ordinary content is 14–16px. Public-page body copy is 16–17px. Controls have visible keyboard focus.

Use a 4px spacing rhythm. Page edges are 32px desktop, 16px mobile. Panels have a quiet 1px border and a 12px radius. The landing preview uses a 16px radius. No decorative gradients, glows, glass surfaces, or uppercase metadata labels.

## Navigation and response

A labeled 240px sidebar becomes a modal drawer below 1024px. Base UI manages focus containment and restoration. Overview, Incidents, Notifications, Team, and Getting started keep the same names in search and navigation. The incident list becomes rows on phones, and the five-step status path becomes a vertical list. Severity presents the human label beside the existing API code.

## Motion

The landing headline settles once over 700ms without hiding text. The preview settles once over 800ms. A clicked walkthrough stage moves its active indicator over 240ms, and switches notes with a 140ms exit/entry. Workspace navigation opens over 200ms. Routine colors respond over 150ms. No autoplay, scroll-jacking, background loops, or page-load choreography inside the workspace.

MotionConfig respects the user’s reduced-motion setting; spatial movement is removed in the walkthrough and CSS animations are disabled. All content and state remain available. Use installed Motion rather than adding an animation library.

## Sources and limits

Taste and frontend-design local skills; Ponytail by Dietrich Gebert; Unslop by Damir Sokolovsky (CC BY 4.0, https://heydamir.design/unslop); Impeccable by Paul Bakaus. Public references: https://codeandchill.store/ and https://pro.reactbits.dev/. No paid component code was copied. Context7 and REA services were not connected; current installed Next.js docs and official Motion accessibility docs were used instead.

Naming searches are recorded in frontend/src/app/names.json. These are a limited public collision check, not trademark or domain-registration clearance.
