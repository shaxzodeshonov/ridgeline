# Ridgeline
First-person browser dirt bike game. Full plan: ROADMAP.md. Read the current phase before coding.

## Commands
npm run dev | npm test | npm run typecheck | npm run shot | npm run perf | npm run play | npm run play:phone | npm run build

## Rules
- Work only on the current phase. Do not add features from later phases.
- bike/ and the height, trail and surface files in world/ never import three.
- Physics is fixed 120 Hz. No allocations in the step or frame loop.
- All tuning values live in src/core/config.ts and show in the debug panel.
- Read examples in the installed three version before using TSL or post-processing.
- Never add an asset without a license entry in ASSETS.md.
- Never copy real bike brands, logos or existing game content.

## Before saying a task is done
1. typecheck and tests pass
2. npm run shot: open the images and look at them
3. npm run perf: compare with the budget in ROADMAP.md
4. State what you could NOT verify (feel, sound) and give me a short play-test list
5. Update PROGRESS.md, then commit
