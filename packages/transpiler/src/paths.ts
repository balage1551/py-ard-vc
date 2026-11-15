import * as path from "node:path";

/**
 * Where the generated sketch goes (arduino-cli needs `<Name>/<Name>.ino`):
 * - `.../X/X.py` (the examples-py layout) → `.../X/X.ino`, beside the source;
 * - any other `.../foo.py`               → `.../foo/foo.ino`.
 */
export function sketchPathFor(pyFile: string): string {
  const dir = path.dirname(pyFile);
  const stem = path.basename(pyFile, path.extname(pyFile));
  const sketchDir = path.basename(dir) === stem ? dir : path.join(dir, stem);
  return path.join(sketchDir, `${stem}.ino`);
}
