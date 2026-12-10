# Tracelorn UI review

## Delivered

A coined product name and geometric brand mark; a rewritten landing page with an interactive response preview; a labeled sidebar and keyboard-accessible mobile drawer; a task-first Overview; readable severity labels; an explanatory five-step status path; a Getting started guide; compact incident filters; phone-friendly incident rows; and a working light/dark switch. Geist is self-hosted. Existing API/auth/realtime behavior stays covered by the browser suite.

The response walkthrough uses the already installed Motion library. Its normal and reduced-motion captures were reviewed by a fresh evidence-only reviewer, with disposition **ship** for that captured desktop interaction. Fixed preview boundaries and settled readability were kept; no material fix was demonstrated. This was not a frame-rate measurement or a full animation audit.

## Verification

The final production-container browser suite passed: original demo/session/security behavior plus interactive stages, beginner guide, themes, keyboard dismissal, focus wrapping/restoration, incident search/clear, advanced-filter disclosure, and layouts at 320, 390, 768, 1024, and 1440 pixels. No page exceptions or document overflow were observed. Strict lint, type checking, redirect tests, and the optimized build passed. The repository screenshots show the running app.

## Skill coverage

Applied the local Taste, frontend-design, and Playwright toolkit, plus the public Ponytail, Unslop, and Impeccable guides. Unslop is by Damir Sokolovsky, CC BY 4.0: https://heydamir.design/unslop. References and palette/type/motion choices are in DESIGN.md. Public sites supplied visual inspiration; no paid component was downloaded or copied.

Context7 and REA services were not connected. Current installed Next.js documentation and official Motion accessibility documentation supplied the relevant implementation guidance. Impeccable’s launcher was unavailable, so context and references were read directly and Playwright supplied the visual evidence.

## Limits

This is a public, fictional recruiter demo, with incident editing disabled for visitors. Naming was checked by limited public exact-name searches, not trademark or domain-registration research. Browser checks covered Chromium with emulated viewport sizes; they do not establish usability with real beginners, physical-device performance, a formal accessibility certification, or a public HTTPS deployment.

## Automated design-gate findings

The Taste gate was run separately from application verification. Its remaining template constraints are disclosed here rather than presented as a pass. This app uses CSS Modules and an authored response preview, not the skill’s static-site kit. The gate requires its own `.wrap` structure, one viewport per section including the footer, a prescribed visual moment, and uniform heading sizes even inside the product preview. Those choices were not applied where they would add empty space or obscure the beginner flow. Headline category, final action, spacing, repeated heading phrasing, mobile overflow, and theme contrast were corrected during the review.

The template checker also flags a generated Tailwind `focus-visible:outline-none` utility in isolation. The application uses paired focus rings, a global focus outline, and Base UI focus management; the browser journey confirms drawer containment/restoration. This note is not a blanket waiver or a claim that every possible focus target was audited.

Final result: **GATE: OPEN 22 (rounds used up)**. No waivers were applied. The skill’s three-round limit ended the template review. Application verification passed separately.

| Check | Finding |
| --- | --- |
| no-visual | no picture, effect or mock in this section; a feature section needs a visual |
| no-visual | no picture, effect or mock in this section; a feature section needs a visual |
| text-only | the closing section is only text: no picture, icon, mock or effect in it |
| heading-scale | h2 headings in 2 sizes, 25px ("Checkout errors after a ") to 36px (x1.44) |
| focus-ring | ".focus-visible\:outline-none:focus-visible" in 2a9758600f403898.css removes the focus outline and sets nothing in its place |
| moment-none | a software page (--type) deals no moment: every kind carries one, two on a long page (moments.md) |
| hero-screen | the hero ends at 884px on a 900px screen, 16px above the fold: it ends at the fold, 1px either way (SR-1) |
| hero-screen | 16px of the next section shows on the first screen (from 884px on a 900px screen): nothing below the hero shows at load (SR-1) |
| section-height | the section is 80px tall (0.1 screens), 820px short of one screen (900px): every section after the hero is one screen or two, 2px either way (SR-2) |
| section-height | the section is 390px tall (0.4 screens), 510px short of one screen (900px): every section after the hero is one screen or two, 2px either way (SR-2) |
| section-height | the section is 518px tall (0.6 screens), 382px short of one screen (900px): every section after the hero is one screen or two, 2px either way (SR-2) |
| section-height | the section starts at 104px, 104px below the screen grid (0 x 900px): sections start on whole screens (SR-2) |
| one-section | the screen at scroll 884px (the top of section 2) shows 390px of section 2 and the heading of section 2 whole and the content of 2 sections, over 24px each beside section 3: a screen shows one section (another may peek 8px, 24px WARN) (SR-4) |
| one-section | the screen at scroll 104px (the top of section 1) shows 120px of section 2 and the content of 2 sections, over 24px each beside section 1: a screen shows one section (another may peek 8px, 24px WARN) (and 1 more like it: scroll 0px) (SR-4) |
| one-heading | the hero holds an h2 (1): its heading is the h1, and an h2 opens the next section (SR-5) |
| one-heading | headings of two sections show whole on one screen at 12 of 20 scroll positions (60%; at scroll 150, 200, 250, 550px), here with "Checkout errors after a payment ": at most 3% on a desktop (SR-5) |
| container-edges | a <div> at the top of the page, outside header.nav, main, footer.closing and nav.actionbar (SR-6) |
| container-edges | the section needs exactly one in-flow child .wrap (it has 2 in-flow children, 0 .wrap) (SR-6) |
| container-edges | the section needs exactly one in-flow child .wrap (it has 2 in-flow children, 0 .wrap) (and 2 more like it: "The implementation behin", "Designed and built by Ab") (SR-6) |
| container-edges | the h2 starts 655px right of the container's left: every h1 and h2 starts on it, 2px either way (SR-6) |
| container-edges | 1 text block starts on a left line at x 156, 44px from the container's left: text starts on the container's left, or on one split line (x 629, 732, 835) (SR-6) |
| container | no .wrap |
