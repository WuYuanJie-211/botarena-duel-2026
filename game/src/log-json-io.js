export function exportDuelLogJson(log) {
  const result = verifyDuelLog(log);
  if (!result.ok) throw new TypeError(result.error);
  return canonicalJson(log) + "\n";
}

export function importDuelLogJson(jsonText) {
  const log = parseBoundedJson(jsonText, 262144);
  const result = verifyDuelLog(log);
  if (!result.ok) throw new TypeError(result.error);
  return log;
}

export function importBotPresetJson(jsonText) {
  const preset = parseBoundedJson(jsonText, 4096);
  exactKeys(preset, ["schema", "bot"], "Preset");
  if (preset.schema !== "botarena/preset@1") throw new TypeError("Unsupported preset schema");
  const bot = normalizeBot(preset.bot);
  if (!bot.id.startsWith("custom-")) throw new TypeError("A preset must use a custom- bot id");
  return bot;
}

import { canonicalJson, verifyDuelLog } from "./replay-hash.js";
import { exactKeys, normalizeBot } from "./bot-interface.js";

export function exportBotPresetJson(bot) {
  return canonicalJson({ schema: "botarena/preset@1", bot: normalizeBot(bot) }) + "\n";
}

function parseBoundedJson(text, maxBytes) {
  if (typeof text !== "string" || new TextEncoder().encode(text).length > maxBytes) {
    throw new TypeError(`JSON exceeds ${maxBytes} UTF-8 bytes`);
  }
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw new TypeError("Invalid JSON syntax");
  }
  let nodes = 0;
  function inspect(item, depth) {
    if (depth > 16 || ++nodes > 15000) throw new TypeError("JSON exceeds nesting or entry limit");
    if (!item || typeof item !== "object") return;
    for (const [key, child] of Object.entries(item)) {
      if (["__proto__", "prototype", "constructor"].includes(key)) {
        throw new TypeError(`Forbidden JSON key: ${key}`);
      }
      inspect(child, depth + 1);
    }
  }
  inspect(value, 0);
  return value;
}
