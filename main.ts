import { chmodSync, cpSync, lstatSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { resolve, join, relative, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier } from "./vendor/makefun-game.ts";

const source = fileURLToPath(new URL(".", import.meta.url));
const output = resolve(process.env.MAKEFUN_OUTPUT_DIR ?? "/output");
const outputFromSource = relative(resolve(source), output);
if (outputFromSource === "" || (!outputFromSource.startsWith("..") && !isAbsolute(outputFromSource))) {
  throw new Error("Output must be outside the source repository");
}

function assertPlainTree(directory: string): void {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    const info = lstatSync(path);
    if (info.isDirectory()) assertPlainTree(path);
    else if (!info.isFile()) throw new Error(`Not a plain file: ${path}`);
  }
}

mkdirSync(output, { recursive: true });
for (const name of ["game", "screenshots"]) {
  const directory = join(source, name);
  assertPlainTree(directory);
  cpSync(directory, join(output, name), { recursive: true });
}
const dossier = buildDossier(output, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000
});
if (dossier.byteLength >= 1572864) throw new Error("Dossier must be below 1.5 MiB");
writeFileSync(join(output, "dossier.json"), dossier);
function makeWorldReadable(directory: string): void {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    try {
      chmodSync(path, entry.isDirectory() ? 0o755 : 0o644);
    } catch {
      // A path the runner does not own keeps its mode; never fail the run.
    }
    if (entry.isDirectory()) makeWorldReadable(path);
  }
}
makeWorldReadable(output);
console.log(`BotArena dossier: ${dossier.byteLength} bytes`);
