// Bundles apps/web/api/play.ts (self-contained Vercel handler) into a
// single CJS file the local load-test server can require. Uses the repo's
// own esbuild so no new dependency is introduced.
import { build } from "esbuild";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
mkdirSync(join(here, ".build"), { recursive: true });

await build({
  entryPoints: [join(here, "..", "apps", "web", "api", "play.ts")],
  bundle: true,
  platform: "node",
  format: "cjs",
  outfile: join(here, ".build", "play.cjs"),
  logLevel: "warning",
});
console.log("built .build/play.cjs");
