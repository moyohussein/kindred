# Kindred — Master Kiro Prompt

Paste the content below into a new Kiro **Spec session** (not Vibe) after the steering files are in place. The steering files are already written at `.kiro/steering/product.md`, `tech.md`, and `structure.md`. The four specs are at `.kiro/specs/spec-a-auth/`, `spec-b-feed/`, `spec-c-swipe/`, and `spec-d-matches/`.

---

## Paste this prompt to start

```
You are building "Kindred," a web app that works like a dating app for open-source issues,
running entirely on Cloudflare Workers. Read the steering files in .kiro/steering before writing
any code — they define the product, tech constraints, and folder structure that every file must
follow.

The project has four specs, each with requirements.md, design.md, and tasks.md, located at:
  .kiro/specs/spec-a-auth/
  .kiro/specs/spec-b-feed/
  .kiro/specs/spec-c-swipe/
  .kiro/specs/spec-d-matches/

Work through the specs in order. For each spec:
1. Read the requirements.md and design.md fully before writing code.
2. Complete each task in tasks.md, checking it off as you go.
3. Run `npx vitest run` after each lib task. Fix any failures before proceeding.
4. Run `npx wrangler types` after any binding change.
5. Do not start the next spec until all tasks in the current spec pass.

The current project root is a bare Next.js scaffold. Spec A, Task A-1 replaces it completely.

Target runtime: Cloudflare Workers + Hono, TypeScript strict mode.
Frontend: Vite + React + Tailwind CSS 4 + framer-motion, built to dist/.
Bindings: DB (D1), SESSIONS (KV), CACHE (KV), AI (Workers AI), ASSETS (Static Assets).
Secrets (from env, never hard-coded): SESSION_SECRET, GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET.

Quality bar (enforced by hooks):
- No `any` types. Use `unknown` and narrow with zod.
- Zod validation on every route input.
- Thin route handlers — business logic belongs in src/worker/lib/.
- No Node-only APIs; only Web APIs and Workers bindings.
- No module-level mutable state.
- Named exports everywhere except React page components.
- Accessible controls: focus rings, aria-labels, keyboard support.

Start now: begin with Spec A, Task A-1 (project scaffold). List what you are about to create,
then create it.
```

---

## Shorter follow-up prompts (copy-paste as needed)

After each spec completes, use these to drive the next one or fix issues:

**Start next spec:**
```
Spec A is complete and all tests pass. Begin Spec B: read spec-b-feed/requirements.md and
design.md, then work through tasks.md in order.
```

**Fix a failing test:**
```
The test `{test name}` in `{file}` is failing with: {error message}. Fix it without changing
the test — the test describes the correct behavior.
```

**Run a checkpoint:**
```
Run `npx vitest run` and `npx tsc --noEmit`. Fix every failure. Do not proceed until both pass.
```

**UI polish pass:**
```
Polish the Kindred interface with a restrained, editorial visual system, clear typography,
consistent spacing, and responsive layouts. Keep issue content as the visual focus. Avoid
spooky motifs, fog effects, oversized decorative gradients, and novelty stamp overlays. Keep
transitions purposeful and under 300ms. Respect prefers-reduced-motion: when set, disable
nonessential motion while preserving all functionality.
```

**Accessibility review:**
```
Review the swipe deck and matches page for accessibility issues. Check: keyboard-only navigation
through the full flow, focus rings on all interactive elements, ARIA labels on icon-only buttons,
and the ARIA live region announcing swipe outcomes. Fix any issues found.
```

**Workers safety check:**
```
Scan all files in src/worker/ for Node-only APIs (require, process.env, fs, path, Buffer from
Node), module-level mutable variables, and any use of `any`. List every violation with its file
and line number, then fix them.
```

**Deploy checklist:**
```
Walk me through deploying to production:
1. Create D1 and KV namespaces with wrangler commands.
2. Apply migrations remotely.
3. Set secrets.
4. Build and deploy.
5. Confirm the live URL works.
Provide the exact commands and expected output for each step.
```

**Write the README:**
```
Write README.md at the project root. Include: project description, demo GIF placeholder,
Kiroween hackathon category, tech stack table, local dev setup (D1/KV creation, migrations,
.dev.vars, `wrangler dev`), production deploy steps, GitHub OAuth app creation guide, and
the test command. Format clearly with headers and code blocks.
```

---

## Schedule reminder (deadline: Fri Dec 4, 2:00 PM PT)

| When | Goal |
|---|---|
| Thu morning | Steering files ✅, Spec A complete |
| Thu afternoon | Spec B complete, feed working with real data |
| Thu evening | Spec C complete, swipe deck working |
| Fri morning | Spec D complete, deployed, video recorded |
| Fri 11:00 AM PT | Submit on Devpost (buffer before 2 PM cutoff) |

If behind: cut share-image → undo → filters → AI blurb (keep template). Never cut the swipe flow or deploy.
