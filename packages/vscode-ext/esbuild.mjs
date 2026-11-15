// Bundles the extension (and the transpiler, straight from its TypeScript source) into dist/extension.js.
//   node esbuild.mjs               one-off build
//   node esbuild.mjs --watch       rebuild on change (used by the "watch" task / F5)
//   node esbuild.mjs --production  minified, no source map (for .vsix packaging)
import * as esbuild from "esbuild";
import * as path from "node:path";

const watch = process.argv.includes("--watch");
const production = process.argv.includes("--production");
const here = import.meta.dirname;

/** Prints the lines the "watch" task's problem matcher in .vscode/tasks.json looks for. */
const problemMatcher = {
  name: "problem-matcher",
  setup(build) {
    build.onStart(() => console.log("[watch] build started"));
    build.onEnd((result) => {
      for (const { text, location } of result.errors) {
        console.error(`✘ [ERROR] ${text}`);
        if (location) console.error(`    ${location.file}:${location.line}:${location.column}:`);
      }
      console.log("[watch] build finished");
    });
  },
};

const ctx = await esbuild.context({
  entryPoints: [path.join(here, "src/extension.ts")],
  outfile: path.join(here, "dist/extension.js"),
  bundle: true,
  platform: "node",
  target: "node22",
  format: "cjs",
  external: ["vscode"],
  alias: { "@py-ard/transpiler": path.join(here, "../transpiler/src/index.ts") },
  sourcemap: !production,
  minify: production,
  logLevel: "warning",
  plugins: [problemMatcher],
});

if (watch) {
  await ctx.watch();
} else {
  await ctx.rebuild();
  await ctx.dispose();
}
