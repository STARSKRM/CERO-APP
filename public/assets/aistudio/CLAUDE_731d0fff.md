# CLAUDE.md — Cero Labs

Same rules as `AGENTS.md` (keep both files in sync, under 150 lines).

Spencer: non-technical founder. Plain English. Short steps.

## Locks

- **Carbon White** = dashboard spelling
- **C6** = router/brain; **Cero AI** = assistant UI
- Full makeover — do not revive Aether crimson as product identity
- Cinema Studio deferred; bot names unlocked
- Use Claude Max / Platform credits for hard polish; keep daily build on mock + Ollama when possible

## Paths

- Code: `C:\Cero\02-Cero-Ecosystem-Code`
- Brain: `C:\Cero\01-Cero-Labs-HQ`
- Inbox archive: `C:\Cero\INBOX`

## Boundaries

Shared packages (`@cero/c6-presets`, `@cero/ai-sdk`, `@cero/ui-theme`, `@cero/three-kit`) are the single source of truth. Apps import packages — packages never import apps. C6 router stays OpenAI-compatible on `127.0.0.1:8080` with mock mode default.

## Design / UI gate

- Follow `.grok/skills/liquid-glass-architect/SKILL.md` + `.grok/skills/hydro-optics/SKILL.md` (**supersedes** frosted blur + 35% scrim + “solid content only”)
- Follow `.grok/skills/fluid-optics/SKILL.md` (pointer budgets; never setState on pointermove)
- Follow `.grok/skills/neuro-spatial-flow/SKILL.md` (4±1 clusters, water-z tiers, layoutId, causal wave)
- All panes/nav/buttons = clear hydrophobic water on sunlit tabletop; interior blur = 0px
- Stack locks: Tailwind v4 · `motion/react` · Phosphor · cmdk · vaul · sonner (carbon-white)
- Before claiming UI done: preview Desktop 1440×900 + Mobile 390×844; run `npx -y @gessobuild/anti-slop check`; typecheck

## Do

- Prefer launcher / browser links over raw terminal for Spencer
- Update vault roadmap when shipping a piece

## Don’t

- Hardcode API keys
- Touch Retirement / client PII / IP vaults
- Rebuild five parallel Cero apps that don’t share packages
