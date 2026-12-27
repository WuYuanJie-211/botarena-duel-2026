export function chooseBid(state) {
  return bidForBot(BUILTIN_BOTS[3], state);
}

export const BUILTIN_BOTS = Object.freeze([
  { id: "sprint", name: "Sprint", version: 1, policy: { kind: "sprint" } },
  { id: "marge", name: "Marge", version: 1, policy: { kind: "marge" } },
  { id: "taktik-v1", name: "Taktik v1", version: 1, policy: { kind: "taktik-v1" } },
  { id: "taktik-v2", name: "Taktik v2", version: 2, policy: { kind: "taktik-v2" } },
  { id: "zufall-fix", name: "Zufall-fix", version: 1, policy: { kind: "zufall-fix" } }
].map(bot => Object.freeze({ ...bot, policy: Object.freeze(bot.policy) })));

export function validateBotBid(bid, state) {
  let reason = "LEGAL";
  if (bid === "pass") {
    reason = state.capacity < state.size ? "PASS_CAPACITY" :
      state.ceiling <= 3 * state.size ? "PASS_CEILING" : "PASS_STRATEGY";
  } else if (typeof bid !== "number" || !Number.isInteger(bid)) {
    reason = "BID_NOT_INTEGER";
  } else if (state.capacity < state.size) {
    reason = "INSUFFICIENT_CAPACITY";
  } else if (bid <= 3 * state.size) {
    reason = "BID_NOT_ABOVE_COST";
  } else if (bid > state.ceiling) {
    reason = "BID_ABOVE_CEILING";
  }
  const recorded = bid === "pass" || (typeof bid === "number" && Number.isFinite(bid)) ? bid : null;
  return { bid: recorded, legal: reason === "LEGAL", reason };
}

export function bidForBot(bot, state) {
  const { size, ceiling, capacity, order, seat, seed = 0, leg = 1 } = state;
  const cost = 3 * size;
  if (capacity < size || ceiling <= cost) return "pass";
  const room = ceiling - cost;
  switch (bot.policy.kind) {
    case "sprint":
      return cost + 1;
    case "marge":
      return ceiling;
    case "taktik-v1": {
      const scarce = capacity < 9 && order < 20;
      const markup = Math.max(1, Math.floor(room / 2) + (scarce ? 2 : 0));
      return Math.min(ceiling, cost + markup);
    }
    case "taktik-v2": {
      const early = order <= 18;
      if (early && (size >= 4 || room < size * 3)) return "pass";
      if (order <= 24 && capacity < 7 && room < size * 4) return "pass";
      return Math.max(cost + 1, ceiling - (order > 24 ? 0 : 1));
    }
    case "zufall-fix": {
      let word = (seed ^ Math.imul(order, 0x9e3779b1) ^ Math.imul(leg, 0x85ebca6b) ^
        Math.imul(seat, 0xc2b2ae35)) >>> 0;
      word = Math.imul(word ^ word >>> 16, 0x7feb352d);
      word = Math.imul(word ^ word >>> 15, 0x846ca68b);
      return cost + 1 + ((word ^ word >>> 16) >>> 0) % room;
    }
    case "threshold": {
      const p = bot.policy;
      if (size > p.maxSize || room < p.minMargin) return "pass";
      if (order < p.releaseOrder && capacity - size < p.reserve) return "pass";
      return Math.min(ceiling, cost + p.markup);
    }
    default:
      throw new TypeError("Unknown bot policy");
  }
}

export function normalizeBot(value) {
  if (typeof value === "string") {
    const known = BUILTIN_BOTS.find(bot => bot.id === value);
    if (!known) throw new TypeError(`Unknown bot id: ${value.slice(0, 48)}`);
    return structuredClone(known);
  }
  exactKeys(value, ["id", "name", "version", "policy"], "Bot");
  const known = BUILTIN_BOTS.find(bot => bot.id === value.id);
  if (known) {
    exactKeys(value.policy, ["kind"], "Built-in policy");
    if (value.name !== known.name || value.version !== known.version || value.policy.kind !== known.policy.kind) {
      throw new TypeError("Built-in bot identity or version was changed");
    }
    return structuredClone(known);
  }
  if (typeof value.id !== "string" || !/^custom-[a-z0-9-]{1,32}$/.test(value.id)) {
    throw new TypeError("Custom bot id must be custom- followed by 1..32 lowercase letters, digits or hyphens");
  }
  if (typeof value.name !== "string" || !/^[A-Za-z0-9][A-Za-z0-9 ._-]{0,23}$/.test(value.name)) {
    throw new TypeError("Bot name must be 1..24 plain letters, digits, spaces, dots, underscores or hyphens");
  }
  boundedInteger(value.version, 1, 999, "Bot version");
  exactKeys(value.policy, ["kind", "markup", "minMargin", "maxSize", "reserve", "releaseOrder"], "Preset policy");
  if (value.policy.kind !== "threshold") throw new TypeError("Only declarative threshold presets are accepted");
  for (const [key, min, max] of [
    ["markup", 1, 25], ["minMargin", 1, 25], ["maxSize", 1, 5],
    ["reserve", 0, 24], ["releaseOrder", 1, 30]
  ]) boundedInteger(value.policy[key], min, max, key);
  return structuredClone(value);
}

export function exactKeys(object, keys, label) {
  if (!object || typeof object !== "object" || Array.isArray(object) ||
      Object.getPrototypeOf(object) !== Object.prototype ||
      Object.keys(object).length !== keys.length || keys.some(k => !Object.hasOwn(object, k))) {
    throw new TypeError(`${label} must contain exactly: ${keys.join(", ")}`);
  }
}

function boundedInteger(value, min, max, label) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new TypeError(`${label} must be an integer ${min}..${max}`);
  }
}

export const EXAMPLE_PRESET = Object.freeze({
  schema: "botarena/preset@1",
  bot: {
    id: "custom-margin",
    name: "Margin Lab",
    version: 1,
    policy: { kind: "threshold", markup: 8, minMargin: 5, maxSize: 3, reserve: 6, releaseOrder: 20 }
  }
});

export const BOT_DESCRIPTIONS = Object.freeze({
  sprint: "Pass if capacity is below size or ceiling is not above cost; otherwise bid cost + 1.",
  marge: "Pass if capacity is below size or ceiling is not above cost; otherwise bid the ceiling.",
  "taktik-v1": "Base markup is max(1,floor((ceiling-cost)/2)); add 2 below 9 capacity before order 20; clamp to ceiling.",
  "taktik-v2": "Pass early on size >= 4 or room < size*3; before order 25 also pass below 7 capacity if room < size*4; else bid ceiling-1, except order 25+ ceiling.",
  "zufall-fix": "If feasible, bid cost+1 plus a stateless 32-bit mix of seed, leg, order and seat modulo the integer room."
});
