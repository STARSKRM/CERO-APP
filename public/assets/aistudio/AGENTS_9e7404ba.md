# AGENTS.md — Cero Labs

Spencer is a non-technical founder. Short steps. Plain words. No corporate filler.

## Brand locks

- Company: **Cero Labs**
- Dashboard: **Carbon White**
- Brain/router: **C6**
- Assistant: **Cero AI**
- Cinema Studio = idea only until he says otherwise
- Bot/mascot names = not locked

## Code homes

- Monorepo: `C:\Cero\02-Cero-Ecosystem-Code`
- Vault: `C:\Cero\01-Cero-Labs-HQ`
- Raw notes: `C:\Cero\INBOX` (never rewrite originals)
- Old `INBOX\CERO LABS\CERO Ai` = **reference DNA only** (full makeover)

## Package boundaries

| Package / app | May depend on | Must not |
|---|---|---|
| `@cero/c6-presets` | nothing local | import apps |
| `@cero/ui-theme` | nothing local | import apps |
| `@cero/three-kit` | three | import apps / router |
| `@cero/ai-sdk` | c6-presets, ui-theme | import apps |
| `services/c6-router` | c6-presets | import Next apps |
| `apps/*` | packages above | reach into each other’s `src` |

## Runtime rules

- Default **Zero-Key Mock Mode** on C6 (`C6_MODE=mock`)
- Never commit `.env` secrets
- Ask before installs, deletes, or paid API spend
- One piece at a time (`/build-piece`)

## Design token contract (Carbon White)

- Follow `.grok/skills/liquid-glass-architect/SKILL.md` + `.grok/skills/hydro-optics/SKILL.md` (supersedes frosted glass).
- Follow `.grok/skills/fluid-optics/SKILL.md` for pointer budgets (never setState on pointermove).
- Follow `.grok/skills/neuro-spatial-flow/SKILL.md` for 4±1 clusters, `--water-z` tiers, layoutId permanence, causal-wave timing.
- **Hydro law:** panes, KPI modules, nav, buttons = crystal-clear 3D water beads on a sunlit tabletop. Interior blur = **0px**. No 35% dimming scrim. No “content must be solid cards” rule.
- **Neuro law:** ≤4 foci per viewport; ≥26% open tabletop; Gestalt **16px / 32px**; focus via water-z (2.5 / 6 / 12), not dark overlays; hover dwell 140ms; Esc stack + keys 1–4.
- Neutral OKLCH surface ramp + **one** accent for primary actions (ink/graphite — no purple SaaS).
- Spacing: `4 / 8 / 12 / 16 / 24 / 32 / 48 / 64` px; neat 8/16/24 squircle bento.
- `font-variant-numeric: tabular-nums` on KPIs, IDs, timestamps, status chips.
- Stack: Tailwind v4 (carbon-white only) · `motion/react` · `@phosphor-icons/react` · `cmdk` · `vaul` · `sonner`.
- WCAG AA; honor `prefers-reduced-transparency` and `prefers-reduced-motion`.

## Pre-completion UI verification gate

Before reporting any Carbon White / dashboard UI done:

1. Start `pnpm --filter @cero/carbon-white dev` (port 3000).
2. Inspect live DOM at **Desktop 1440×900** and **Mobile 390×844**: zero interior blur, visible caustics, floating ink vs shadow.
3. Click-through: zone nav, entity overview, create project, Cero chat — confirm logic still works.
4. Run `npx -y @gessobuild/anti-slop check`; **fix every violation**.
5. Typecheck: `pnpm --filter @cero/carbon-white typecheck`.

## Daily skills

`/sync-notes` · `/build-piece` · `/check-health` · `/save-progress` · liquid-glass-architect · hydro-optics · neuro-spatial-flow · anti-slop-local
