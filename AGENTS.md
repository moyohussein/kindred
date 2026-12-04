# AGENTS.md

## ui-sdk

This project uses [ui-sdk](https://ui-sdk.dev) (`@ui-sdk/react` + `@ui-sdk/core`).

Before using ui-sdk:

1. If the **ui-sdk skill** is installed, follow it.
2. Read `node_modules/@ui-sdk/react/docs/llms.txt`.
3. To build a new component, also search `node_modules/@ui-sdk/react/docs/core.md` by heading, and read `rendering.md` next to it.

Styles: `app/globals.css` declares `@layer ui-sdk;` and imports `@ui-sdk/core/web.css` in `layer(components)` after Tailwind, so Tailwind's base styles don't reset ui-sdk's.

## Project

Next.js (App Router) + React 19 + Tailwind CSS 4.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
