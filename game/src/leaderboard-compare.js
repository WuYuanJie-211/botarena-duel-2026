export function runRoundRobinLeaderboard(bots = BUILTIN_BOTS, seeds = FIXED_SEEDS) {
  validateSuite(bots, seeds);
  const standings = bots.map(bot => ({
    id: bot.id, name: bot.name, wins: 0, draws: 0, losses: 0,
    points: 0, score: 0, games: 0, seat1Score: 0, seat2Score: 0
  }));
  const matrix = bots.map(() => bots.map(() => ({ sum: 0, games: 0, average: 0 })));
  const games = [];
  for (let i = 0; i < bots.length; i++) {
    for (let j = i + 1; j < bots.length; j++) {
      for (const seed of seeds) {
        for (const swapped of [false, true]) {
          const first = swapped ? j : i;
          const second = swapped ? i : j;
          const duel = runSealedBidDuel(bots[first], bots[second], seed);
          [first, second].forEach((index, side) => {
            const row = standings[index];
            const score = duel.totals[side];
            const other = duel.totals[1 - side];
            row.games++;
            row.score += score;
            row.seat1Score += duel.legs[side].scores[0];
            row.seat2Score += duel.legs[1 - side].scores[1];
            if (score > other) { row.wins++; row.points += 3; }
            else if (score === other) { row.draws++; row.points++; }
            else row.losses++;
          });
          const iScore = duel.totals[swapped ? 1 : 0];
          const jScore = duel.totals[swapped ? 0 : 1];
          matrix[i][j].sum += iScore - jScore;
          matrix[j][i].sum += jScore - iScore;
          matrix[i][j].games++;
          matrix[j][i].games++;
          games.push({ seed, bots: duel.bots.map(bot => bot.id), totals: duel.totals, hash: duel.sha256 });
        }
      }
    }
  }
  for (const row of matrix) for (const cell of row) {
    cell.average = cell.games && cell.sum !== 0 ? cell.sum / cell.games : 0;
  }
  for (const row of standings) row.average = row.score / row.games;
  standings.sort((a, b) => b.points - a.points || b.score - a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { seeds: [...seeds], bots: bots.map(bot => bot.id), standings, matrix, games, duelCount: games.length };
}

export function compareBotVersions(versionX, versionY, opponents, seeds = FIXED_SEEDS) {
  const x = normalizeBot(versionX);
  const y = normalizeBot(versionY);
  validateSuite(opponents, seeds);
  if (x.id === y.id || opponents.some(bot => bot.id === x.id || bot.id === y.id)) {
    throw new TypeError("Version comparison requires distinct versions and shared independent opponents");
  }
  const changedOrders = [];
  const rows = opponents.map(opponent => {
    const scores = [0, 0];
    const wins = [0, 0];
    const draws = [0, 0];
    const seatScores = [[0, 0], [0, 0]];
    let games = 0;
    for (const seed of seeds) {
      for (const swapped of [false, true]) {
        const side = swapped ? 1 : 0;
        const logs = [x, y].map(version => swapped ?
          runSealedBidDuel(opponent, version, seed) : runSealedBidDuel(version, opponent, seed));
        games++;
        logs.forEach((log, v) => {
          scores[v] += log.totals[side];
          if (log.totals[side] > log.totals[1 - side]) wins[v]++;
          if (log.totals[side] === log.totals[1 - side]) draws[v]++;
          for (let leg = 0; leg < 2; leg++) {
            const seat = leg === 0 ? side : 1 - side;
            seatScores[v][seat] += log.legs[leg].scores[seat];
          }
        });
        for (let leg = 0; leg < 2; leg++) {
          const seat = leg === 0 ? side : 1 - side;
          for (let order = 0; order < 30; order++) {
            const before = logs[0].legs[leg].events[order];
            const after = logs[1].legs[leg].events[order];
            const payoffX = before.winner === seat + 1 ? before.payoff : 0;
            const payoffY = after.winner === seat + 1 ? after.payoff : 0;
            if (before.winner !== after.winner || payoffX !== payoffY) {
              changedOrders.push({
                seed, opponent: opponent.id, opponentName: opponent.name, swapped,
                versionSeat: side + 1, size: before.size, cost: before.cost,
                leg: leg + 1, order: order + 1, bidX: before.bids[seat], bidY: after.bids[seat],
                payoffX, payoffY, delta: payoffY - payoffX,
                winnerX: before.winner, winnerY: after.winner,
                hashX: logs[0].sha256, hashY: logs[1].sha256
              });
            }
          }
        }
      }
    }
    return {
      opponent: opponent.id, name: opponent.name, games, scores, wins, draws, seatScores,
      averageX: scores[0] / games, averageY: scores[1] / games,
      averageDelta: (scores[1] - scores[0]) / games,
      winDelta: (wins[1] - wins[0]) / games
    };
  });
  const gamesPerVersion = rows.reduce((sum, row) => sum + row.games, 0);
  const scoreX = rows.reduce((sum, row) => sum + row.scores[0], 0);
  const scoreY = rows.reduce((sum, row) => sum + row.scores[1], 0);
  const winsX = rows.reduce((sum, row) => sum + row.wins[0], 0);
  const winsY = rows.reduce((sum, row) => sum + row.wins[1], 0);
  changedOrders.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.seed - b.seed ||
    (a.opponent < b.opponent ? -1 : a.opponent > b.opponent ? 1 : 0) || a.versionSeat - b.versionSeat ||
    a.leg - b.leg || a.order - b.order);
  return {
    versionX: x, versionY: y, seeds: [...seeds], opponents: rows,
    gamesPerVersion, averageX: scoreX / gamesPerVersion, averageY: scoreY / gamesPerVersion,
    averageDelta: (scoreY - scoreX) / gamesPerVersion,
    winsX, winsY, winDelta: (winsY - winsX) / gamesPerVersion,
    changedOrders, comparedOrderPairs: gamesPerVersion * 60
  };
}

import { runSealedBidDuel, assertSeed } from "./duel-engine.js";
import { BUILTIN_BOTS, normalizeBot } from "./bot-interface.js";

export const FIXED_SEEDS = Object.freeze([
  202612, 42, 99, 1729, 2718, 31415,
  65537, 104729, 777777, 8675309, 20261225, 20261226
]);

function validateSuite(bots, seeds) {
  if (!Array.isArray(bots) || bots.length < 1 || bots.length > 10) throw new TypeError("Suite needs 1..10 bots");
  bots.forEach(normalizeBot);
  if (new Set(bots.map(bot => bot.id)).size !== bots.length) throw new TypeError("Duplicate bot identity in suite");
  if (!Array.isArray(seeds) || seeds.length < 1 || seeds.length > 100) throw new TypeError("Suite needs 1..100 seeds");
  seeds.forEach(assertSeed);
  if (new Set(seeds).size !== seeds.length) throw new TypeError("Suite seeds must be unique");
}
