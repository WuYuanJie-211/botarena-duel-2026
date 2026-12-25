export function computeDuelLogHash(log) {
  const { sha256: omitted, ...payload } = log;
  return sha256Hex(canonicalJson(payload));
}

export function replayDuelStep(log, legIndex, orderIndex) {
  if (!Number.isInteger(legIndex) || legIndex < 0 || legIndex > 1 ||
      !Number.isInteger(orderIndex) || orderIndex < 0 || orderIndex > 30) {
    throw new RangeError("Replay cursor must be leg 0..1 and revealed orders 0..30");
  }
  const leg = log.legs[legIndex];
  const event = orderIndex === 0 ? null : leg.events[orderIndex - 1];
  const capacities = event ? [...event.capacityAfter] : [24, 24];
  const legScores = event ? [...event.scoresAfter] : [0, 0];
  const previous = legIndex === 1 ? log.legs[0].scores : [0, 0];
  const totals = legIndex === 0 ? [...legScores] :
    [previous[0] + legScores[1], previous[1] + legScores[0]];
  return { legIndex, orderIndex, seats: [...leg.seats], event, capacities, legScores, totals };
}

export function verifyDuelLog(log) {
  try {
    exactKeys(log, ["schema", "engine", "seed", "rules", "bots", "orders", "legs", "totals", "winner", "sha256"], "Duel log");
    if (log.schema !== "botarena/duel@1" || log.engine !== "sealed-bid/1") {
      throw new TypeError("Unsupported duel schema or engine version");
    }
    assertSeed(log.seed);
    if (!Array.isArray(log.bots) || log.bots.length !== 2 ||
        !Array.isArray(log.orders) || log.orders.length !== 30 ||
        !Array.isArray(log.legs) || log.legs.length !== 2 ||
        log.legs.some(leg => !Array.isArray(leg?.events) || leg.events.length !== 30)) {
      throw new TypeError("Duel requires two bots, thirty orders and two thirty-order legs");
    }
    if (typeof log.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(log.sha256)) {
      throw new TypeError("SHA-256 must be 64 lowercase hexadecimal characters");
    }
    const hash = computeDuelLogHash(log);
    if (hash !== log.sha256) throw new TypeError("Tampered log: SHA-256 mismatch");
    const expected = runSealedBidDuel(normalizeBot(log.bots[0]), normalizeBot(log.bots[1]), log.seed);
    if (canonicalJson(log) !== canonicalJson(expected)) {
      throw new TypeError("Log disagrees with deterministic engine replay, even though its hash was recomputed");
    }
    return { ok: true, hash, message: "Verified SHA-256 and all 60 deterministic reveals" };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

import { assertSeed, runSealedBidDuel } from "./duel-engine.js";
import { exactKeys, normalizeBot } from "./bot-interface.js";

export function canonicalJson(value, depth = 0) {
  if (depth > 32) throw new TypeError("JSON nesting exceeds 32 levels");
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(item => canonicalJson(item, depth + 1)).join(",")}]`;
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    return `{${Object.keys(value).sort().map(key =>
      `${JSON.stringify(key)}:${canonicalJson(value[key], depth + 1)}`).join(",")}}`;
  }
  throw new TypeError("Canonical JSON accepts only finite JSON values and plain objects");
}

// FIPS 180-4 SHA-256, synchronous over UTF-8 bytes. No initial pending/empty hash.
// This is an integrity checksum, not a signature or proof of the log's origin.
export function sha256Hex(text) {
  const input = new TextEncoder().encode(text);
  const length = Math.ceil((input.length + 9) / 64) * 64;
  const bytes = new Uint8Array(length);
  bytes.set(input);
  bytes[input.length] = 0x80;
  const view = new DataView(bytes.buffer);
  view.setUint32(length - 8, Math.floor(input.length / 0x20000000), false);
  view.setUint32(length - 4, (input.length * 8) >>> 0, false);
  const hash = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
  ]);
  const words = new Uint32Array(64);
  const rotate = (value, bits) => value >>> bits | value << (32 - bits);
  for (let offset = 0; offset < length; offset += 64) {
    for (let i = 0; i < 16; i++) words[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const a = words[i - 15];
      const b = words[i - 2];
      const s0 = rotate(a, 7) ^ rotate(a, 18) ^ a >>> 3;
      const s1 = rotate(b, 17) ^ rotate(b, 19) ^ b >>> 10;
      words[i] = (words[i - 16] + s0 + words[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = hash;
    for (let i = 0; i < 64; i++) {
      const sum1 = rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25);
      const choice = (e & f) ^ (~e & g);
      const temp1 = (h + sum1 + choice + SHA256_K[i] + words[i]) >>> 0;
      const sum0 = rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22);
      const majority = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (sum0 + majority) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    const result = [a, b, c, d, e, f, g, h];
    for (let i = 0; i < 8; i++) hash[i] = (hash[i] + result[i]) >>> 0;
  }
  return Array.from(hash, n => n.toString(16).padStart(8, "0")).join("");
}

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
]);
