import * as path from "node:path";

/** Extension of py-ard sources. Ends in .py so Pylance still analyses them; the extension acts only on these. */
export const SOURCE_SUFFIX = ".ard.py";

export function isSourceFile(file: string): boolean {
  return file.toLowerCase().endsWith(SOURCE_SUFFIX);
}

/** Sketch name of a source file: `Blink.ard.py` → `Blink` (a plain `foo.py` → `foo`). */
export function sketchNameOf(file: string): string {
  const base = path.basename(file);
  return isSourceFile(base) ? base.slice(0, -SOURCE_SUFFIX.length) : path.basename(base, path.extname(base));
}

/**
 * Where the generated sketch goes (arduino-cli needs `<Name>/<Name>.ino`):
 * - `.../X/X.ard.py` (the examples-py layout) → `.../X/X.ino`, beside the source;
 * - any other `.../foo.ard.py`               → `.../foo/foo.ino`.
 */
export function sketchPathFor(sourceFile: string): string {
  const dir = path.dirname(sourceFile);
  const name = sketchNameOf(sourceFile);
  const sketchDir = path.basename(dir) === name ? dir : path.join(dir, name);
  return path.join(sketchDir, `${name}.ino`);
}

/**
 * Path of the source relative to its sketch folder, with forward slashes, for `#line` directives:
 * `"X.ard.py"` beside the sketch, `"../foo.ard.py"` for a loose file. gcc reports errors with this path.
 */
export function lineFileFor(sourceFile: string): string {
  const sketchDir = path.dirname(sketchPathFor(sourceFile));
  return path.relative(sketchDir, sourceFile).replace(/\\/g, "/");
}
