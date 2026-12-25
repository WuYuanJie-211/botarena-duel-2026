export const DUEL_RULES = Object.freeze({
  orders: 30,
  capacityPerLeg: 24,
  costPerUnit: 3,
  sizeMin: 1,
  sizeMax: 5,
  ceilingMin: 8,
  ceilingMax: 28,
  legs: 2,
  equalBidPriority: 1,
  prng: "mulberry32-v1"
});

export function generateOrders(seed) {
  const next = seededUint32(assertSeed(seed));
  return Array.from({ length: DUEL_RULES.orders }, (_, i) => {
    const size = 1 + next() % 5;
    return { order: i + 1, size, cost: 3 * size, ceiling: 8 + next() % 21 };
  });
}

export function resolveOrder(order, bids, capacities = [24, 24], scores = [0, 0]) {
  assertOrder(order);
  if (!Array.isArray(bids) || bids.length !== 2) throw new TypeError("Exactly two sealed bids required");
  for (const [label, values] of [["capacities", capacities], ["scores", scores]]) {
    if (!Array.isArray(values) || values.length !== 2 ||
        values.some(v => !Number.isInteger(v) || v < 0 || (label === "capacities" && v > 24))) {
      throw new TypeError(`Invalid ${label}`);
    }
  }
  const decisions = bids.map((bid, i) => validateBotBid(bid, {
    ...order, capacity: capacities[i], seat: i + 1
  }));
  const legal = decisions.map(d => d.legal);
  let winner = null;
  let resolution = "NO_WINNER";
  if (legal[0] || legal[1]) {
    if (legal[0] && legal[1]) {
      winner = bids[0] <= bids[1] ? 1 : 2;
      resolution = bids[0] === bids[1] ? "SEAT_1_TIE" : "LOWEST_LEGAL_BID";
    } else {
      winner = legal[0] ? 1 : 2;
      resolution = "ONLY_LEGAL_BID";
    }
  }
  const capacityAfter = [...capacities];
  const scoresAfter = [...scores];
  const payoff = winner === null ? 0 : bids[winner - 1] - order.cost;
  if (winner !== null) {
    capacityAfter[winner - 1] -= order.size;
    scoresAfter[winner - 1] += payoff;
  }
  return {
    ...order,
    bids: decisions.map(d => d.bid),
    decisions,
    capacityBefore: [...capacities],
    capacityAfter,
    scoresAfter,
    winner,
    payoff,
    resolution
  };
}

export function runSealedBidDuel(botA, botB, seed) {
  assertSeed(seed);
  const bots = [normalizeBot(botA), normalizeBot(botB)];
  const orders = generateOrders(seed);
  const legs = [0, 1].map(legIndex => {
    const seats = legIndex === 0 ? bots : [bots[1], bots[0]];
    let capacities = [24, 24];
    let scores = [0, 0];
    const events = orders.map(order => {
      const bids = seats.map((bot, i) => bidForBot(bot, Object.freeze({
        order: order.order,
        size: order.size,
        ceiling: order.ceiling,
        capacity: capacities[i],
        seat: i + 1,
        leg: legIndex + 1,
        seed
      })));
      const event = resolveOrder(order, bids, capacities, scores);
      capacities = event.capacityAfter;
      scores = event.scoresAfter;
      return event;
    });
    return { leg: legIndex + 1, seats: seats.map(b => b.id), events, scores };
  });
  const totals = [
    legs[0].scores[0] + legs[1].scores[1],
    legs[0].scores[1] + legs[1].scores[0]
  ];
  const log = {
    schema: "botarena/duel@1",
    engine: "sealed-bid/1",
    seed,
    rules: { ...DUEL_RULES },
    bots,
    orders,
    legs,
    totals,
    winner: totals[0] === totals[1] ? "draw" : totals[0] > totals[1] ? "A" : "B"
  };
  return { ...log, sha256: computeDuelLogHash(log) };
}

import { bidForBot, normalizeBot, validateBotBid } from "./bot-interface.js";
import { computeDuelLogHash } from "./replay-hash.js";

export function assertSeed(seed) {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new TypeError("Seed must be an unsigned 32-bit integer (0..4294967295)");
  }
  return seed;
}

// Mulberry32: addition, imul, XOR and shifts are explicitly reduced to 32 bits.
// Integer modulo maps draws to the small inclusive order ranges. Seed 0 is valid.
export function seededUint32(seed) {
  let state = assertSeed(seed) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let word = Math.imul(state ^ state >>> 15, state | 1);
    word ^= word + Math.imul(word ^ word >>> 7, word | 61);
    return (word ^ word >>> 14) >>> 0;
  };
}

function assertOrder(order) {
  if (!order || !Number.isInteger(order.order) || order.order < 1 || order.order > 30 ||
      !Number.isInteger(order.size) || order.size < 1 || order.size > 5 ||
      !Number.isInteger(order.ceiling) || order.ceiling < 8 || order.ceiling > 28 ||
      order.cost !== 3 * order.size) {
    throw new TypeError("Order must have order 1..30, size 1..5, ceiling 8..28 and cost = 3 * size");
  }
}
