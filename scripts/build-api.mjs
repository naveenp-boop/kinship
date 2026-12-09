import path from "node:path";
import { build } from "esbuild";

await build({
  entryPoints: [path.resolve("server/vercel-entry.ts")],
  outfile: path.resolve("dist-api/index.mjs"),
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node24",
  packages: "external",
  sourcemap: false,
  minify: false,
});
