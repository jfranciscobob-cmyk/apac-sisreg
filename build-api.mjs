// Monta a saída da Vercel (Build Output API v3): site estático + 1 função Node + robô diário.
import { build } from "esbuild";
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";

const out = ".vercel/output";
rmSync(out, { recursive: true, force: true });
mkdirSync(`${out}/functions/api.func`, { recursive: true });
cpSync("dist", `${out}/static`, { recursive: true });
await build({
  entryPoints: ["server/index.ts"], bundle: true, platform: "node", format: "esm", target: "node22",
  outfile: `${out}/functions/api.func/index.mjs`,
  banner: { js: "import { createRequire } from 'module'; const require = createRequire(import.meta.url);" },
});
writeFileSync(`${out}/functions/api.func/.vc-config.json`, JSON.stringify({
  runtime: "nodejs22.x", handler: "index.mjs", launcherType: "Nodejs", shouldAddHelpers: true, maxDuration: 60,
}));
writeFileSync(`${out}/config.json`, JSON.stringify({
  version: 3,
  routes: [
    { src: "^/api/(.+)$", dest: "/api?r=$1" },
    { handle: "filesystem" },
    { src: "^/(.*)$", dest: "/index.html" },
  ],
  crons: [{ path: "/api/cron", schedule: "17 10 * * *" }],
}, null, 2));
console.log("Saída da Vercel pronta em .vercel/output");
