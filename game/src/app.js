import { DUEL_RULES, assertSeed, runSealedBidDuel } from "./duel-engine.js";
import { BUILTIN_BOTS, BOT_DESCRIPTIONS, EXAMPLE_PRESET, chooseBid } from "./bot-interface.js";
import { replayDuelStep, verifyDuelLog } from "./replay-hash.js";
import { exportDuelLogJson, importDuelLogJson, importBotPresetJson, exportBotPresetJson } from "./log-json-io.js";
import { FIXED_SEEDS, runRoundRobinLeaderboard, compareBotVersions } from "./leaderboard-compare.js";

export function mountBotArena() {
  const query = new URLSearchParams(location.search);
  const view = query.get("view") || query.get("shot") || "arena";
  state.view = VIEWS.includes(view) ? view : "arena";
  try {
    state.seed = assertSeed(query.has("seed") ? Number(query.get("seed")) : 202612);
    state.botA = validBotId(query.get("a"), "taktik-v2");
    state.botB = validBotId(query.get("b"), "marge");
    state.leg = boundedCursor(query.get("leg"), 1, 2, 1) - 1;
    state.order = boundedCursor(query.get("order"), 0, 30, 14);
    state.log = runSealedBidDuel(state.botA, state.botB, state.seed);
    state.verification = verifyDuelLog(state.log);
  } catch (error) {
    state.notice = error.message;
    state.log = runSealedBidDuel("taktik-v2", "marge", 202612);
    state.seed = state.log.seed;
    state.verification = verifyDuelLog(state.log);
  }
  document.querySelector("#app").addEventListener("click", onClick);
  document.querySelector("#app").addEventListener("change", onChange);
  document.querySelector("#app").addEventListener("input", onInput);
  document.querySelector("#app").addEventListener("submit", onSubmit);
  window.addEventListener("popstate", () => location.reload());
  render();
}

export function renderLiveDuel() {
  const prefix = replayDuelStep(state.log, state.leg, state.order);
  const event = prefix.event;
  const order = event || state.log.orders[0];
  return `<section class="arena-view" aria-label="Live duel">
    <div class="section-top">
      <div class="page-label"><span class="live-dot"></span><h1>SEALED-BID DUEL</h1><span class="eyebrow">${state.playing ? "PLAYING" : "PAUSED"} / ${state.order} REVEALED</span></div>
      ${matchForm()}
    </div>
    <div class="order-band">
      <div class="order-heading"><span class="eyebrow">LEG ${state.leg + 1} / 2</span><strong>ORDER <b>${String(state.order).padStart(2, "0")}</b><small>/ 30</small></strong></div>
      ${[["SIZE", order.size, "UNITS"], ["COST", order.cost, "3 x SIZE"], ["CEILING", order.ceiling, "MAX BID"]].map(([label, value, sub]) =>
        `<div class="order-metric"><span class="eyebrow">${label}</span><strong>${value}</strong><small>${sub}</small></div>`).join("")}
      <div class="leg-note"><b>${state.leg ? "SEATS SWAPPED" : "FIRST SEATING"}</b><span>24 CAPACITY / BOT / LEG</span></div>
    </div>
    <div class="seats">${[0, 1].map(seat => seatPanel(prefix, seat)).join("")}</div>
    <div class="outcome-banner ${event?.resolution === "SEAT_1_TIE" ? "tie" : event?.winner ? "positive" : "negative"}">
      <b>${event ? decisionTitle(event) : "READY TO REVEAL ORDER 01"}</b>
      <span>${event?.winner ? `PAYOFF +${event.payoff} (${event.bids[event.winner - 1]} - ${event.cost})` : "NO CAPACITY CONSUMED"}</span>
    </div>
    <div class="transport-row">${transport()}<span class="micro-note">LOWEST VALID WINS <b>&middot; TIE &rarr; SEAT 1</b></span>${legSwitch()}</div>
    ${timeline()}
    <div class="chart-strip">${curve("capacity", prefix)}${curve("score", prefix)}</div>
  </section>`;
}

export function renderReplay() {
  const prefix = replayDuelStep(state.log, state.leg, state.order);
  const event = prefix.event;
  const records = recentRecords(prefix);
  return `<section class="replay-view" aria-label="Deterministic replay">
    <div class="replay-identity"><h1>REPLAY</h1><div>SEED <b>${state.seed}</b></div><div>HASH <b>${shortHash()}</b></div></div>
    <div class="replay-controls"><strong>LEG ${state.leg + 1} / 2 <span>ORDER ${String(state.order).padStart(2, "0")} / 30</span></strong>
      ${transport()}${legSwitch()}<label class="speed-label">SPEED <select id="speed" aria-label="Replay speed"><option value="1200" ${state.speed === 1200 ? "selected" : ""}>1x</option><option value="600" ${state.speed === 600 ? "selected" : ""}>2x</option><option value="250" ${state.speed === 250 ? "selected" : ""}>4x</option></select></label>
    </div>
    ${timeline()}
    <label class="scrub-label"><span>REVEALED PREFIX</span><input id="scrubber" type="range" min="0" max="30" value="${state.order}" aria-label="Revealed orders"><output>${state.order}/30</output></label>
    <div class="decision-banner ${event?.resolution === "SEAT_1_TIE" ? "tie" : event?.winner ? "positive" : "negative"}">
      <strong>${event ? decisionTitle(event) : "NO ORDERS REVEALED"}</strong>
      <span>${event ? decisionDetail(event) : "BOTH SEATS START AT 24 CAPACITY / 0 SCORE"}</span>
    </div>
    <div class="records-heading"><h2>DECISION RECORD</h2><span>${botName(prefix.seats[0])} / ${botName(prefix.seats[1])}</span></div>
    <table class="recent-table"><thead><tr><th>ORDER</th><th>S1 / S2 BID</th><th>RESOLUTION</th><th>PAYOFF</th></tr></thead>
      <tbody>${records.map(record => `<tr><td>L${state.leg + 1}&middot;${String(record.order).padStart(2, "0")}</td><td>${bidText(record.bids[0])} / ${bidText(record.bids[1])}</td><td>${recordLabel(record)}</td><td class="${record.winner ? "ink-green" : "ink-red"}">${record.winner ? "+" + record.payoff : "0"}</td></tr>`).join("") ||
        `<tr><td colspan="4">No reveals in this prefix.</td></tr>`}</tbody>
    </table>
    <div class="chart-strip replay-charts">${curve("capacity", prefix)}${curve("score", prefix)}</div>
  </section>`;
}

export function renderLeaderboard() {
  if (!state.league) state.league = runRoundRobinLeaderboard(BUILTIN_BOTS, FIXED_SEEDS);
  const league = state.league;
  return `<section class="leaderboard-view" aria-label="Round-robin leaderboard">
    <div class="report-heading"><h1>ROUND-ROBIN LEADERBOARD</h1><span class="stamp">FIXED SUITE</span></div>
    <div class="report-subtitle">5 BOTS <i>/</i> BOTH SEATS <i>/</i> 12 SEEDS <span>${league.duelCount} DUELS</span></div>
    <div class="league-grid">
      <div class="standings-wrap">
        <div class="data-caption"><h2>STANDINGS</h2><span>WIN 3 &middot; DRAW 1 &middot; LOSS 0</span></div>
        <table class="standings"><thead><tr><th>#</th><th>BOT</th><th>W-D-L</th><th>PTS</th><th>AVG</th></tr></thead>
          <tbody>${league.standings.map((row, i) => `<tr class="${i === 0 ? "leader-row" : ""}"><td>${i + 1}</td><th>${escapeHtml(row.name)}</th><td>${row.wins}-${row.draws}-${row.losses}</td><td>${row.points}</td><td>${fixed(row.average)}</td></tr>`).join("")}</tbody>
        </table>
        <div class="table-foot"><b>${league.standings[0].games} DUELS / BOT</b><span>AVG = TOTAL SCORE / DUEL</span></div>
      </div>
      <div class="matrix-wrap">
        <div class="data-caption"><h2>HEAD-TO-HEAD</h2><span>AVG SCORE DIFFERENCE</span></div>
        <table class="matrix"><thead><tr><th aria-label="Row bot versus column bot"></th>${ABBREVIATIONS.map(name => `<th>${name}</th>`).join("")}</tr></thead>
          <tbody>${league.matrix.map((row, i) => `<tr><th>${ABBREVIATIONS[i]}</th>${row.map((cell, j) =>
            `<td class="${i === j ? "diagonal" : cell.average > 0 ? "positive" : cell.average < 0 ? "negative" : "tie"}" title="${escapeHtml(BUILTIN_BOTS[i].name)} vs ${escapeHtml(BUILTIN_BOTS[j].name)}: ${cell.games} duels">${i === j ? "&middot;" : signed(cell.average, 0)}</td>`).join("")}</tr>`).join("")}</tbody>
        </table>
        <div class="matrix-key"><span>S Sprint</span><span>M Marge</span><span>T1 v1</span><span>T2 v2</span><span>Z Zufall-fix</span></div>
      </div>
    </div>
    <div class="league-audit"><div><b>SEAT AUDIT</b><span>AVERAGE SCORE / LEG</span></div>${league.standings.map(row => `<div><b>${escapeHtml(row.name)}</b><span><em class="ink-blue">S1 ${fixed(row.seat1Score / row.games)}</em> / <em class="ink-orange">S2 ${fixed(row.seat2Score / row.games)}</em></span></div>`).join("")}</div>
    <details class="suite-seeds"><summary>12 FIXED SEEDS</summary><code>${FIXED_SEEDS.join(" / ")}</code></details>
  </section>`;
}

export function renderVersionCompare() {
  if (!state.comparison) state.comparison = compareBotVersions("taktik-v1", "taktik-v2",
    BUILTIN_BOTS.filter(bot => OPPONENTS.includes(bot.id)), FIXED_SEEDS);
  const data = state.comparison;
  const sample = uniqueChanges(data.changedOrders).slice(0, 4);
  const maxScore = Math.max(...data.opponents.flatMap(row => [row.averageX, row.averageY]), 1);
  return `<section class="compare-view" aria-label="Bot version comparison">
    <div class="report-heading"><h1>VERSION COMPARE: <span>Taktik v2 vs v1</span></h1></div>
    <div class="report-subtitle">3 SAME OPPONENTS <i>/</i> 12 SAME SEEDS <span>${data.gamesPerVersion} DUELS / VERSION</span></div>
    <div class="kpi-strip">
      <div><span>AVG SCORE DELTA</span><strong class="${data.averageDelta >= 0 ? "ink-green" : "ink-red"}">${signed(data.averageDelta)}</strong><small>${fixed(data.averageX)} &rarr; ${fixed(data.averageY)} PTS</small></div>
      <div><span>WIN RATE DELTA</span><strong class="${data.winDelta >= 0 ? "ink-green" : "ink-red"}">${signed(data.winDelta * 100)}<small>pp</small></strong><small>${data.winsX}/${data.gamesPerVersion} &rarr; ${data.winsY}/${data.gamesPerVersion} WINS</small></div>
      <div><span>CHANGED ORDERS</span><strong class="ink-amber">${data.changedOrders.length}</strong><small>OF ${data.comparedOrderPairs} PAIRED REVEALS</small></div>
    </div>
    <div class="compare-grid">
      <div class="opponent-chart"><div class="data-caption"><h2>BY OPPONENT</h2><span><i class="swatch v1"></i> v1 <i class="swatch v2"></i> v2</span></div>
        ${data.opponents.map(row => `<div class="opponent-row"><div><b>vs ${escapeHtml(row.name)}</b><strong class="${row.averageDelta >= 0 ? "ink-green" : "ink-red"}">${signed(row.averageDelta)}</strong></div>
          <div class="bar-row"><span>v1</span><div><i class="bar v1" style="width:${row.averageX / maxScore * 100}%"></i></div><b>${fixed(row.averageX)}</b></div>
          <div class="bar-row"><span>v2</span><div><i class="bar v2" style="width:${row.averageY / maxScore * 100}%"></i></div><b>${fixed(row.averageY)}</b></div></div>`).join("")}
      </div>
      <div class="changes-wrap"><div class="data-caption"><h2>CHANGED ORDERS</h2><span>SORTED BY |PAYOFF DELTA|</span></div>
        <table class="changes"><thead><tr><th>SEED</th><th>OPPONENT</th><th>L / ORD</th><th>v1 &rarr; v2 BID</th><th>DELTA</th><th></th></tr></thead><tbody>${sample.map(row =>
          `<tr><td>${row.seed}</td><td class="opponent-cell">${escapeHtml(row.opponentName)}</td><td>${row.leg} / ${String(row.order).padStart(2, "0")}</td><td>${bidText(row.bidX)} &rarr; ${bidText(row.bidY)}</td><td class="${row.delta >= 0 ? "ink-green" : "ink-red"}">${signed(row.delta, 0)}</td><td><a href="${replayLink(row)}" title="Replay Taktik v2 vs ${escapeHtml(row.opponentName)}, seed ${row.seed}, leg ${row.leg}, order ${row.order}" aria-label="Replay changed order ${row.order} vs ${escapeHtml(row.opponentName)} seed ${row.seed}">&rarr;</a></td></tr>`).join("")}</tbody>
        </table>
        <div class="comparison-note"><b>PAIRED, NOT CHERRY-PICKED</b><span>Same orders, opponents and starting seats. A changed order has a different winner or version payoff. Bids alone do not count.</span></div>
      </div>
    </div>
  </section>`;
}

export function renderDeveloperPage() {
  return `<section class="developer-view" aria-label="Developer API and JSON validation">
    <div class="report-heading"><h1>DEVELOPER WORKBENCH</h1><span class="stamp">LOCAL / NO EXECUTION</span></div>
    <div class="developer-grid">
      <div class="api-documentation"><h2>BOT INTERFACE</h2><code class="signature">chooseBid({ order, size, ceiling,<br> capacity, seat }) =&gt; int | "pass"</code>
        <dl><div><dt>order</dt><dd>Integer 1..30</dd></div><div><dt>size / ceiling</dt><dd>1..5 units / 8..28 points</dd></div><div><dt>capacity / seat</dt><dd>0..24 remaining / 1 or 2</dd></div><div><dt>Legal bid</dt><dd>Integer &gt; 3 x size and &le; ceiling</dd></div></dl>
        <h2>EXAMPLE STRATEGY</h2>
        <pre><code>export function chooseBid(state) {
  const { size, ceiling, capacity } = state;
  const cost = 3 * size;
  if (capacity &lt; size || ceiling &lt;= cost) {
    return "pass";
  }
  return cost + 1;
}</code></pre>
        <p>Additional deterministic context: <code>seed</code>, <code>leg</code>. No opponent bid is exposed. Source modules live in <code>src/bot-interface.js</code>.</p>
        <p class="integrity-note">SHA-256 proves byte integrity. Import also regenerates all 60 reveals, so a tampered log with a newly computed hash is rejected.</p>
      </div>
      <div class="json-workbench"><div class="data-caption"><h2>JSON SANDBOX</h2><div class="segmented" role="group" aria-label="JSON kind"><button data-action="json-log" aria-pressed="${state.jsonMode === "log"}">Duel log</button><button data-action="json-preset" aria-pressed="${state.jsonMode === "preset"}">Bot preset</button></div></div>
        <label for="json-input">${state.jsonMode === "log" ? "FULL DUEL LOG / MAX 256 KiB" : "DECLARATIVE PRESET / MAX 4 KiB"}</label>
        <textarea id="json-input" spellcheck="false" aria-label="JSON input">${escapeHtml(state.jsonDraft || currentJson())}</textarea>
        <div class="json-actions"><button class="primary" data-action="validate-json">Validate &amp; load</button><button data-action="download-json">${toolIcon("download")} Export JSON</button><button data-action="tamper-test">Test tamper rejection</button></div>
        <output id="validation-result" class="validation-result ${state.validationError ? "negative" : "positive"}" aria-live="polite">${escapeHtml(state.validationText)}</output>
        <div class="schema-notes"><b>${state.jsonMode === "log" ? "botarena/duel@1" : "botarena/preset@1"}</b><span>${state.jsonMode === "log" ? "Schema + seed + bot identity + SHA-256 + engine replay." : "Threshold policy only. Bounded integers; no executable code."}</span></div>
        <div class="policy-list">${BUILTIN_BOTS.map(bot => `<div><b>${bot.name}</b><span>${BOT_DESCRIPTIONS[bot.id]}</span></div>`).join("")}</div>
      </div>
    </div>
  </section>`;
}

const VIEWS = ["arena", "replay", "leaderboard", "compare", "developer"];
const OPPONENTS = ["sprint", "marge", "zufall-fix"];
const ABBREVIATIONS = ["S", "M", "T1", "T2", "Z"];
const state = {
  view: "arena", seed: 202612, botA: "taktik-v2", botB: "marge",
  leg: 0, order: 14, playing: false, speed: 1200, timer: null, log: null,
  league: null, comparison: null, customBots: [], verification: null,
  notice: "", jsonMode: "log", jsonDraft: "",
  validationText: "Ready. Current duel verified by deterministic replay.", validationError: false
};

function render() {
  const views = {
    arena: renderLiveDuel, replay: renderReplay, leaderboard: renderLeaderboard,
    compare: renderVersionCompare, developer: renderDeveloperPage
  };
  document.querySelector("#app").innerHTML = `${header()}${ruleStrip()}
    <main id="workspace" class="workspace ${state.view}-workspace">${views[state.view]()}</main>
    ${footer()}${state.notice ? `<div class="notice" role="status"><span>${escapeHtml(state.notice)}</span><button data-action="dismiss" aria-label="Dismiss notification" title="Dismiss">&times;</button></div>` : ""}
    <input id="log-file" type="file" accept=".json,application/json" hidden>`;
  document.title = `BotArena | ${state.view[0].toUpperCase() + state.view.slice(1)} | Seed ${state.seed}`;
}

function header() {
  return `<header class="app-header"><a class="brand" href="?view=arena" aria-label="BotArena home"><span class="brand-mark">B<span>:</span></span>BOTARENA</a>
    <nav aria-label="Main views">${VIEWS.map(view => `<button data-view="${view}" ${state.view === view ? 'aria-current="page"' : ""}>${view[0].toUpperCase() + view.slice(1)}</button>`).join("")}</nav>
    <div class="header-identity"><div><span>SEED</span><strong>${state.seed}</strong></div><div><span>HASH</span><strong>${shortHash()}</strong></div></div></header>`;
}

function ruleStrip() {
  return `<div class="rule-strip" aria-label="Duel rules"><b>30 ORDERS</b><span>24 CAP/LEG</span><span>COST = 3 x SIZE</span><span>LOWEST VALID WINS</span><b class="tie-rule">TIE &rarr; SEAT 1</b><span>2 LEGS SWAPPED</span></div>`;
}

function footer() {
  return `<footer class="developer-dock"><div class="dock-api"><button class="dock-title" data-view="developer">Developer API &amp; Log JSON <span>&nearr;</span></button><code>chooseBid({ order, size, ceiling, capacity, seat }) =&gt; int | "pass"</code></div>
    <div class="dock-tools"><span class="verified"><b>&#10003; Verified SHA-256</b><span>${shortHash()} / 60 REVEALS</span></span>
      <button data-action="export-log" title="Export complete duel log">${toolIcon("download")} Export Duel JSON</button><button data-action="import-log" title="Import and verify duel JSON">${toolIcon("upload")} Import Duel JSON</button></div></footer>`;
}

function matchForm() {
  const options = selected => [...BUILTIN_BOTS, ...state.customBots].map(bot =>
    `<option value="${escapeHtml(bot.id)}" ${bot.id === selected ? "selected" : ""}>${escapeHtml(bot.name)}</option>`).join("");
  return `<form class="match-form" id="match-form"><label>A <select id="bot-a" aria-label="Bot A">${options(state.botA)}</select></label><span class="versus">vs</span><label>B <select id="bot-b" aria-label="Bot B">${options(state.botB)}</select></label><label>SEED <input id="seed-input" type="number" min="0" max="4294967295" step="1" value="${state.seed}" aria-label="Duel seed" required></label><button type="submit" class="icon-button primary" title="Run seeded duel" aria-label="Run seeded duel">&rarr;</button></form>`;
}

function seatPanel(prefix, seat) {
  const event = prefix.event;
  const botId = prefix.seats[seat];
  const bot = state.log.bots.find(item => item.id === botId);
  const botIndex = state.leg ? 1 - seat : seat;
  const status = event ? event.decisions[seat] : null;
  const won = event?.winner === seat + 1;
  const legScores = [0, 0];
  if (state.leg === 1) legScores[0] = state.log.legs[0].scores[botIndex];
  legScores[state.leg] = prefix.legScores[seat];
  const bid = event ? bidText(event.bids[seat]) : "?";
  return `<section class="seat seat-${seat + 1}" aria-label="Seat ${seat + 1} ${escapeHtml(bot.name)}">
    <div class="seat-heading"><span class="seat-tag">S${seat + 1}</span><h2>${escapeHtml(bot.name)}</h2><span class="policy-tag">${bot.id === "taktik-v2" ? "CAPACITY-AWARE" : bot.id === "marge" ? "MARGIN-FIRST" : "DETERMINISTIC"}</span></div>
    <div class="bid-line"><div><span class="eyebrow">SEALED BID / REVEALED</span><strong class="bid-value">${bid}<small>${bid === "PASS" || bid === "?" ? "" : "PTS"}</small></strong></div>
      <div class="bid-result"><b class="status ${status?.legal ? "positive" : "negative"}">${!status ? "SEALED" : status.legal ? "LEGAL" : status.reason.startsWith("PASS") ? "PASS" : "REJECTED"}</b><strong class="${won ? "ink-green" : ""}">${won ? `WIN +${event.payoff}` : event ? status.legal ? "OUTBID" : "NO BID" : "WAITING"}</strong><small>${status ? escapeHtml(reasonLabel(status.reason)) : "HIDDEN UNTIL REVEAL"}</small></div>
    </div>
    <div class="capacity-heading"><b>CAPACITY</b><strong>${prefix.capacities[seat]}<span>/24</span></strong></div>
    <div class="capacity-cells" role="img" aria-label="${prefix.capacities[seat]} of 24 capacity remaining">${Array.from({ length: 24 }, (_, i) => `<i class="${i < prefix.capacities[seat] ? "available" : "spent"}"></i>`).join("")}</div>
    <div class="seat-scores"><span>LEG 1 <b>${legScores[0]}</b></span><span>LEG 2 <b>${legScores[1]}</b></span><strong>TOTAL <b>${prefix.totals[botIndex]}</b></strong></div>
  </section>`;
}

function transport() {
  return `<div class="transport" role="group" aria-label="Duel transport">
    <button class="icon-button" data-action="reset" title="Reset current leg" aria-label="Reset current leg">${toolIcon("reset")}</button>
    <button class="icon-button" data-action="back" title="Previous order" aria-label="Previous order">${toolIcon("back")}</button>
    <button class="icon-button play-button ${state.playing ? "is-playing" : ""}" data-action="play" title="${state.playing ? "Pause" : "Play"}" aria-label="${state.playing ? "Pause" : "Play"}">${toolIcon(state.playing ? "pause" : "play")}</button>
    <button class="icon-button" data-action="next" title="Next order" aria-label="Next order">${toolIcon("next")}</button>
  </div>`;
}

function legSwitch() {
  return `<div class="segmented leg-switch" role="group" aria-label="Select leg">${[0, 1].map(leg => `<button data-leg="${leg}" aria-pressed="${state.leg === leg}">LEG ${leg + 1}${leg === 1 ? " &#8644;" : ""}</button>`).join("")}</div>`;
}

function timeline() {
  return `<div class="timeline" role="group" aria-label="Thirty-order timeline">${state.log.legs[state.leg].events.map((event, i) =>
    `<button data-order="${i + 1}" aria-label="Order ${i + 1}: ${i < state.order ? recordLabel(event) : "not revealed"}" ${state.order === i + 1 ? 'aria-current="step"' : ""} title="Order ${i + 1}: size ${event.size}, ceiling ${event.ceiling}" class="${i < state.order ? event.resolution === "SEAT_1_TIE" ? "event-tie" : event.winner ? "event-seat-" + event.winner : "event-pass" : "future"}">${i + 1}</button>`).join("")}</div>`;
}

function curve(kind, prefix) {
  const capacity = kind === "capacity";
  const events = state.log.legs[state.leg].events.slice(0, state.order);
  const max = capacity ? 24 : Math.max(10, ...events.flatMap(event => event.scoresAfter));
  const values = [0, 1].map(seat => [
    capacity ? 24 : 0,
    ...events.map(event => capacity ? event.capacityAfter[seat] : event.scoresAfter[seat])
  ]);
  const points = series => series.map((value, i) =>
    `${30 + i / 30 * 510},${58 - value / max * 48}`).join(" ");
  const endValues = values.map(series => series.at(-1));
  return `<figure class="curve"><figcaption><b>${capacity ? "CAPACITY REMAINING" : "LEG SCORE"}</b><span><i class="line-key s1"></i>S1 ${endValues[0]} <i class="line-key s2"></i>S2 ${endValues[1]}</span></figcaption>
    <svg viewBox="0 0 560 78" role="img" aria-label="${capacity ? "Capacity" : "Score"} through order ${state.order}, Seat 1 ${endValues[0]}, Seat 2 ${endValues[1]}">
      <path d="M30 10H540 M30 34H540 M30 58H540" class="grid-lines"/><text x="0" y="16">${max}</text><text x="9" y="62">0</text><text x="29" y="76">0</text><text x="278" y="76">15</text><text x="522" y="76">30</text>
      ${values.map((series, i) => `<polyline points="${points(series)}" class="series seat-line-${i + 1}"/>`).join("")}
      <path d="M${30 + state.order / 30 * 510} 6V61" class="cursor-line"/>
    </svg></figure>`;
}

function recentRecords(prefix) {
  const revealed = state.log.legs[state.leg].events.slice(0, prefix.orderIndex);
  if (revealed.length < 4) return revealed.slice(-3).sort((a, b) => a.order - b.order);
  const current = revealed.at(-1);
  const selected = [current];
  const wanted = [
    event => event.resolution === "LOWEST_LEGAL_BID",
    event => event.decisions.some(decision => decision.reason === "PASS_CAPACITY"),
    event => event.resolution === "SEAT_1_TIE"
  ];
  for (const predicate of wanted) {
    const event = [...revealed].reverse().find(item => !selected.includes(item) && predicate(item));
    if (event) selected.push(event);
    if (selected.length === 3) break;
  }
  for (const event of [...revealed].reverse()) {
    if (selected.length === 3) break;
    if (!selected.includes(event)) selected.push(event);
  }
  return selected.sort((a, b) => a.order - b.order);
}

function decisionTitle(event) {
  if (event.resolution === "SEAT_1_TIE") return `EQUAL BID ${event.bids[0]} / TIE TO SEAT 1`;
  if (event.resolution === "NO_WINNER") return "NO WINNER / NEITHER BID LEGAL";
  if (event.resolution === "ONLY_LEGAL_BID") return `SEAT ${event.winner} WINS / ONLY LEGAL BID`;
  return `SEAT ${event.winner} WINS / LOWEST LEGAL BID`;
}

function decisionDetail(event) {
  if (!event.winner) return event.decisions.map((decision, i) =>
    `S${i + 1} ${reasonLabel(decision.reason)}`).join(" / ");
  const seat = event.winner - 1;
  return `BID ${event.bids[seat]} - COST ${event.cost} = +${event.payoff} PTS / CAP ${event.capacityBefore[seat]} \u2192 ${event.capacityAfter[seat]}`;
}

function recordLabel(event) {
  if (event.resolution === "SEAT_1_TIE") return "TIE \u2192 SEAT 1";
  if (event.decisions.some(d => d.reason === "PASS_CAPACITY")) return event.winner ? `S${event.winner} WIN / CAP PASS` : "CAPACITY PASS";
  if (event.resolution === "NO_WINNER") return "NO WINNER";
  return event.resolution === "LOWEST_LEGAL_BID" ? `LOW BID \u2192 S${event.winner}` : `ONLY LEGAL \u2192 S${event.winner}`;
}

function reasonLabel(reason) {
  return ({
    LEGAL: "INTEGER > COST, <= CEILING",
    PASS_CAPACITY: "PASS: INSUFFICIENT CAPACITY",
    PASS_CEILING: "PASS: CEILING NOT ABOVE COST",
    PASS_STRATEGY: "PASS: STRATEGY RESERVE",
    BID_NOT_INTEGER: "REJECTED: BID NOT INTEGER",
    INSUFFICIENT_CAPACITY: "REJECTED: INSUFFICIENT CAPACITY",
    BID_NOT_ABOVE_COST: "REJECTED: BID NOT ABOVE COST",
    BID_ABOVE_CEILING: "REJECTED: BID ABOVE CEILING"
  })[reason] || reason;
}

function onClick(event) {
  const button = event.target.closest("button, a[data-action]");
  if (!button) return;
  if (button.dataset.view) {
    stopPlayback();
    state.view = button.dataset.view;
    state.notice = "";
    updateUrl();
    render();
    return;
  }
  if (button.dataset.order) {
    stopPlayback();
    state.order = Number(button.dataset.order);
    updateUrl();
    render();
    return;
  }
  if (button.dataset.leg !== undefined) {
    stopPlayback();
    state.leg = Number(button.dataset.leg);
    updateUrl();
    render();
    return;
  }
  switch (button.dataset.action) {
    case "reset": stopPlayback(); state.order = 0; break;
    case "back": stopPlayback(); advance(-1); break;
    case "next": stopPlayback(); advance(1); break;
    case "play": togglePlayback(); break;
    case "dismiss": state.notice = ""; break;
    case "import-log": document.querySelector("#log-file").click(); return;
    case "export-log": download(exportDuelLogJson(state.log), `botarena-${state.seed}-${shortHash()}.json`); return;
    case "json-log": state.jsonMode = "log"; state.jsonDraft = ""; break;
    case "json-preset": state.jsonMode = "preset"; state.jsonDraft = ""; break;
    case "download-json":
      download(state.jsonMode === "log" ? exportDuelLogJson(state.log) :
        exportBotPresetJson(importBotPresetJson(state.jsonDraft || currentJson())), `botarena-${state.jsonMode}.json`); return;
    case "validate-json": validateEditor(); break;
    case "tamper-test": tamperTest(); break;
    default: return;
  }
  updateUrl();
  render();
}

async function onChange(event) {
  if (event.target.id === "scrubber") {
    state.order = Number(event.target.value);
    updateUrl();
    render();
    return;
  }
  if (event.target.id === "speed") {
    state.speed = Number(event.target.value);
    if (state.playing) { stopPlayback(); togglePlayback(); }
    return;
  }
  if (event.target.id === "log-file") {
    const file = event.target.files[0];
    if (!file) return;
    try {
      if (file.size > 262144) throw new TypeError("JSON exceeds 262144 UTF-8 bytes");
      loadLog(importDuelLogJson(await file.text()));
      state.notice = "Imported duel: verified SHA-256 and 60 engine reveals.";
    } catch (error) {
      state.notice = `Import rejected: ${error.message}`;
    }
    render();
  }
}

function onInput(event) {
  if (event.target.id === "json-input") state.jsonDraft = event.target.value;
  if (event.target.id === "scrubber") {
    stopPlayback();
    state.order = Number(event.target.value);
    updateUrl();
    event.target.parentElement.querySelector("output").value = `${state.order}/30`;
  }
}

function onSubmit(event) {
  if (event.target.id !== "match-form") return;
  event.preventDefault();
  const form = event.target;
  try {
    const seed = assertSeed(Number(form.querySelector("#seed-input").value));
    const a = botById(form.querySelector("#bot-a").value);
    const b = botById(form.querySelector("#bot-b").value);
    loadLog(runSealedBidDuel(a, b, seed));
    state.order = 0;
    state.leg = 0;
    state.notice = "";
  } catch (error) {
    state.notice = error.message;
  }
  updateUrl();
  render();
}

function loadLog(log) {
  stopPlayback();
  state.log = log;
  state.seed = log.seed;
  state.botA = log.bots[0].id;
  state.botB = log.bots[1].id;
  for (const bot of log.bots) {
    if (!BUILTIN_BOTS.some(item => item.id === bot.id) && !state.customBots.some(item => item.id === bot.id)) state.customBots.push(bot);
  }
  state.verification = verifyDuelLog(log);
  state.jsonDraft = "";
  updateUrl();
}

function validateEditor() {
  try {
    const text = document.querySelector("#json-input").value;
    if (state.jsonMode === "log") {
      loadLog(importDuelLogJson(text));
      state.validationText = `Verified SHA-256 ${shortHash()}: all 60 reveals reproduced.`;
    } else {
      const bot = importBotPresetJson(text);
      state.customBots = state.customBots.filter(item => item.id !== bot.id);
      state.customBots.push(bot);
      loadLog(runSealedBidDuel(bot, state.log.bots[1], state.seed));
      state.validationText = `Preset ${bot.name} validated and loaded as Bot A. Duel recomputed.`;
    }
    state.validationError = false;
  } catch (error) {
    state.validationText = `REJECTED: ${error.message}`;
    state.validationError = true;
  }
}

function tamperTest() {
  const copy = structuredClone(state.log);
  copy.legs[0].events[0].payoff++;
  try {
    importDuelLogJson(JSON.stringify(copy));
    state.validationText = "Unexpected result: tampered log was accepted.";
    state.validationError = true;
  } catch (error) {
    state.validationText = `Tamper rejected: ${error.message}. Active duel unchanged.`;
    state.validationError = false;
  }
}

function togglePlayback() {
  if (state.playing) { stopPlayback(); return; }
  if (state.leg === 1 && state.order === 30) { state.leg = 0; state.order = 0; }
  state.playing = true;
  state.timer = window.setInterval(() => {
    advance(1);
    if (state.leg === 1 && state.order === 30) stopPlayback();
    updateUrl();
    render();
  }, state.speed);
}

function stopPlayback() {
  window.clearInterval(state.timer);
  state.timer = null;
  state.playing = false;
}

function advance(direction) {
  if (direction > 0 && state.order === 30 && state.leg === 0) { state.leg = 1; state.order = 0; }
  else if (direction < 0 && state.order === 0 && state.leg === 1) { state.leg = 0; state.order = 30; }
  else state.order = Math.max(0, Math.min(30, state.order + direction));
}

function updateUrl() {
  const query = new URLSearchParams({
    view: state.view, seed: String(state.seed), a: state.botA, b: state.botB,
    leg: String(state.leg + 1), order: String(state.order)
  });
  history.replaceState(null, "", "?" + query);
}

function replayLink(row) {
  const query = new URLSearchParams({
    view: "replay", seed: String(row.seed),
    a: row.swapped ? row.opponent : "taktik-v2",
    b: row.swapped ? "taktik-v2" : row.opponent,
    leg: String(row.leg), order: String(row.order)
  });
  return "?" + query;
}

function uniqueChanges(rows) {
  const seen = new Set();
  return rows.filter(row => {
    const key = `${row.seed}/${row.opponent}/${row.leg}/${row.order}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function currentJson() {
  return state.jsonMode === "log" ? exportDuelLogJson(state.log) : JSON.stringify(EXAMPLE_PRESET, null, 2);
}

function download(text, name) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function validBotId(id, fallback) {
  return BUILTIN_BOTS.some(bot => bot.id === id) ? id : fallback;
}

function botById(id) {
  const bot = [...BUILTIN_BOTS, ...state.customBots].find(item => item.id === id);
  if (!bot) throw new TypeError("Unknown bot identity");
  return bot;
}

function botName(id) {
  return state.log.bots.find(bot => bot.id === id)?.name || id;
}

function boundedCursor(value, min, max, fallback) {
  if (value === null) return fallback;
  const number = Number(value);
  return Number.isInteger(number) && number >= min && number <= max ? number : fallback;
}

function toolIcon(name) {
  const icons = {
    reset: "&#8634;", back: "&larr;", next: "&rarr;", play: "&#9654;",
    pause: "&#10074;&#10074;", download: "&darr;", upload: "&uarr;"
  };
  return `<span class="tool-symbol" aria-hidden="true">${icons[name]}</span>`;
}

function shortHash() { return state.log.sha256.slice(0, 8); }
function bidText(bid) { return bid === "pass" ? "PASS" : String(bid); }
function fixed(value, places = 1) { return value.toFixed(places); }
function signed(value, places = 1) { return (value > 0 ? "+" : "") + value.toFixed(places); }
function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

if (typeof document !== "undefined") mountBotArena();
