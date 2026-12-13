/**
 * Arduino library helpers: Library Manager search results, installed libraries, and kit ZIP files.
 * No vscode import — unit-tested.
 */
import { unzipSync } from "fflate";
import * as fs from "node:fs";
import * as path from "node:path";

// ---------------------------------------------------------------- Library Manager

export interface LibraryInfo {
  name: string;
  version: string;
  sentence: string;
  author: string;
  providesIncludes: string[];
}

interface RawRelease {
  version?: string;
  sentence?: string;
  author?: string;
  provides_includes?: string[];
}

/** Parses `arduino-cli lib search <q> --format json`. */
export function parseLibSearch(json: string): LibraryInfo[] {
  const data = JSON.parse(json) as { libraries?: { name?: string; latest?: RawRelease }[] };
  return (data.libraries ?? [])
    .filter((l) => l.name)
    .map((l) => ({
      name: l.name!,
      version: l.latest?.version ?? "",
      sentence: l.latest?.sentence ?? "",
      author: l.latest?.author ?? "",
      providesIncludes: l.latest?.provides_includes ?? [],
    }));
}

/**
 * Orders search results for display: libraries providing `header` first, then by how well the name
 * matches the query (exact, prefix, contains), then the rest in arduino-cli's order.
 */
export function rankLibraries(libs: LibraryInfo[], query: string, header?: string): LibraryInfo[] {
  const q = query.toLowerCase();
  const score = (l: LibraryInfo): number => {
    const n = l.name.toLowerCase();
    let s = 0;
    if (header && l.providesIncludes.includes(header)) s += 100;
    else if (header && l.providesIncludes.some((h) => h.toLowerCase() === header.toLowerCase())) s += 60; // only on case-insensitive file systems
    if (n === q) s += 50;
    else if (n.startsWith(q)) s += 20;
    else if (n.includes(q)) s += 10;
    return s;
  };
  return libs
    .map((l, i) => ({ l, i, s: score(l) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.l);
}

export interface InstalledLibrary {
  name: string;
  version: string;
  /** "user" (sketchbook), "ide" (bundled with the IDE), "platform" (comes with the board core), "extra" (pyArd.libraryPaths). */
  location: string;
  installDir: string;
  providesIncludes: string[];
}

/** Parses `arduino-cli lib list --all --format json`. */
export function parseLibList(json: string): InstalledLibrary[] {
  const data = JSON.parse(json) as { installed_libraries?: { library?: Record<string, unknown> }[] };
  return (data.installed_libraries ?? [])
    .map((e) => e.library ?? {})
    .filter((l) => typeof l.name === "string")
    .map((l) => ({
      name: String(l.name),
      version: String(l.version ?? ""),
      location: String(l.location ?? ""),
      installDir: String(l.install_dir ?? ""),
      providesIncludes: Array.isArray(l.provides_includes) ? (l.provides_includes as string[]) : [],
    }));
}

/**
 * Libraries in extra library folders (`pyArd.libraryPaths`, passed to the compiler as `--libraries`):
 * every subfolder is a library, its headers are the .h files in its root or src/ folder.
 * `arduino-cli lib list` does not see these folders, so they are read directly. Missing folders are skipped.
 */
export function scanLibraryFolders(dirs: string[]): InstalledLibrary[] {
  const libs: InstalledLibrary[] = [];
  for (const dir of dirs) {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (!e.isDirectory() || e.name.startsWith(".")) continue;
      const installDir = path.join(dir, e.name);
      const headers = [installDir, path.join(installDir, "src")].flatMap((d) => {
        try {
          return fs.readdirSync(d).filter((f) => /\.h$/i.test(f));
        } catch {
          return [];
        }
      });
      if (!headers.length) continue;
      libs.push({ name: e.name, version: readLibraryVersion(installDir), location: "extra", installDir, providesIncludes: [...new Set(headers)] });
    }
  }
  return libs;
}

function readLibraryVersion(dir: string): string {
  try {
    return /^version\s*=\s*(.*)$/m.exec(fs.readFileSync(path.join(dir, "library.properties"), "utf8"))?.[1].trim() ?? "";
  } catch {
    return "";
  }
}

// ---------------------------------------------------------------- ZIP files

export interface ZipLibrary {
  file: string;
  /** Library folder name: the ZIP's single top-level folder, or the ZIP's file name. */
  name: string;
  /** "folder": everything inside one top-level folder (what `arduino-cli lib install --zip-path` expects);
   *  "root": files directly in the ZIP (installed by extracting into libraries/<name>). */
  layout: "folder" | "root";
  /** Headers a sketch can #include (in the library root or its src/ folder). */
  headers: string[];
}

/** Lists a library ZIP without extracting it. */
export function inspectZip(bytes: Uint8Array, file: string): ZipLibrary {
  const entries = zipEntries(bytes);
  const tops = new Set(entries.map((e) => e.split("/")[0]));
  const single = tops.size === 1 && entries.every((e) => e.includes("/")) ? [...tops][0] : undefined;
  const relative = single ? entries.map((e) => e.slice(single.length + 1)) : entries;
  const headers = relative
    .filter((e) => /^(src\/)?[^/]+\.h$/i.test(e))
    .map((e) => path.posix.basename(e))
    .sort();
  return {
    file,
    name: single ?? path.basename(file).replace(/\.zip$/i, ""),
    layout: single ? "folder" : "root",
    headers: [...new Set(headers)],
  };
}

function zipEntries(bytes: Uint8Array): string[] {
  const names: string[] = [];
  unzipSync(bytes, {
    filter: (f) => {
      if (!f.name.endsWith("/") && !f.name.startsWith("__MACOSX/")) names.push(f.name);
      return false; // list only, don't decompress
    },
  });
  return names;
}

/**
 * Extracts a ZIP into `destDir` (replacing it). Rejects entries that would escape the folder.
 * `stripTop` removes a common top-level folder.
 */
export function extractZip(bytes: Uint8Array, destDir: string, stripTop?: string): number {
  const files = unzipSync(bytes, { filter: (f) => !f.name.endsWith("/") && !f.name.startsWith("__MACOSX/") });
  const root = path.resolve(destDir);
  fs.rmSync(root, { recursive: true, force: true });
  let count = 0;
  for (const [name, data] of Object.entries(files)) {
    const rel = stripTop && name.startsWith(stripTop + "/") ? name.slice(stripTop.length + 1) : name;
    const target = path.resolve(root, rel);
    if (target !== root && !target.startsWith(root + path.sep)) throw new Error(`unsafe path in ZIP: ${name}`);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
    count++;
  }
  return count;
}

/** Does an installed library already provide this ZIP's library (same folder name)? */
export function installedAs(zip: ZipLibrary, installed: InstalledLibrary[]): InstalledLibrary | undefined {
  const name = zip.name.toLowerCase();
  const matches = installed.filter(
    (l) => l.name.toLowerCase() === name || path.basename(l.installDir.replace(/\\/g, "/")).toLowerCase() === name,
  );
  return matches.find((l) => l.location === "user") ?? matches[0]; // a user copy shadows built-in ones
}
