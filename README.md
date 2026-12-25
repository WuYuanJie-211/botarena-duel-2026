# BotArena

[![BotArena competition](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/c/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![Live rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/WuYuanJie-211/botarena-duel-2026/rank.svg)](https://make.fun/c/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![Live reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/WuYuanJie-211/botarena-duel-2026/reward.svg)](https://make.fun/c/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

A local sealed-bid strategy workbench: live duel, deterministic replay, five-bot
round robin, paired version comparison and a safe JSON developer sandbox.
The repository named by the badges is a future publication name, not a claim
that a remote repository or contest submission already exists.

## Run

Use Node 22.18 or later. No install or build step:

```sh
node serve.ts
```

Open http://localhost:8080. An alternative port is `node serve.ts --port 8081`.
Chrome needs HTTP to load ES modules; opening index.html as a file is not supported.
The app loads only local files, uses system fonts and makes no external requests.
The external badges above are README images, not resources loaded by the app.

## Rules And Replay

Each seed produces thirty orders, size 1..5 and ceiling 8..28. Cost is three times
size. Legal bids are integers above cost and at most the ceiling, with sufficient
remaining capacity. Lowest legal bid wins; equal legal bids always go to Seat 1.
Neither legal means no winner. The winner spends size capacity and earns bid minus
cost. A second leg reuses the same orders, swaps seats and resets both capacities
to 24. Scores follow bot identity across the two legs. Equal totals are a draw.

The order generator is Mulberry32 with unsigned 32-bit arithmetic and integer
modulo range mapping. Zero is a valid seed. Zufall-fix uses a separate stateless
32-bit integer mix of seed, leg, order and seat. No game data uses a wall clock,
Math.random or locale-dependent number formatting.

`replayDuelStep(log, legIndex, revealedOrders)` takes leg 0..1 and a prefix 0..30.
Zero shows the start of that leg. Later-leg totals include the completed first
leg. Backward steps derive a new prefix; they never reverse mutations.
Query parameters `view` (or `shot`), `seed`, `a`, `b`, `leg` and `order` select
ordinary app state. `shots.json` records four real capture routes.

## Bot API

```js
export function chooseBid({ order, size, ceiling, capacity, seat }) {
  const cost = 3 * size;
  return capacity >= size && ceiling > cost ? cost + 1 : "pass";
}
```

Inputs are frozen public state: order 1..30, size 1..5, ceiling 8..28, capacity
0..24 and seat 1..2, plus deterministic `seed` and `leg`. The other bid is never
exposed. Returns are integer bids or the exact lowercase string `"pass"`.
The engine records exact rejection codes as well as voluntary, capacity and
ceiling pass reasons.

To add a source bot, add a versioned descriptor to `BUILTIN_BOTS` and a policy
branch to `bidForBot` in `game/src/bot-interface.js`. Keep its identity immutable
and bump its version for policy changes. Imports never execute JavaScript.
The Developer page accepts `botarena/preset@1` threshold presets with bounded
markup, minimum margin, maximum size, reserve and release order, and loads the
validated bot into the Arena. Full duel logs use `botarena/duel@1`.

## Integrity And Measurements

Canonical JSON sorts object keys in code-unit order, without whitespace.
A synchronous pure-JS FIPS 180-4 SHA-256 hashes the UTF-8 payload excluding only
the `sha256` field. Import checks schema, seed, bot identities, hash and a full
deterministic engine regeneration. A recomputed hash cannot legitimize a changed
event. SHA-256 is integrity checking, not an origin signature.

The leaderboard uses twelve committed seeds, every pair in both starting
orientations, and two swapped legs per duel: 240 duels, 96 per bot.
League points are 3/1/0. Matrix cells are row-minus-column average duel scores.
Version comparison pairs v1 and v2 against Sprint, Marge and Zufall-fix over the
same seeds and orientations: 72 duels per version, 4,320 paired order reveals.
Displayed numbers are calculated from the engine, never stored mock results.
A changed order differs in winner or version payoff, not merely bid.
These fixed-suite measurements are not a claim of universal strategy strength.

## Package

`main.ts` copies `game/` and `screenshots/` into `MAKEFUN_OUTPUT_DIR` (default
`/output`) and writes `dossier.json` with the byte-identical official vendored
library. Standard library only, no network, no source-tree writes.
Tests, output runs and acceptance artifacts are kept outside this repository.
Node 24 execution alone is not Node 22 runtime verification.

All app code is original. `vendor/makefun-game.ts` and the standard MIT LICENSE
come from the official kit, unchanged. System fonts and local inline charts and
symbols require no third-party runtime libraries.
