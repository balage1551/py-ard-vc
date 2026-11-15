import { zipSync, strToU8 } from "fflate";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { extractZip, inspectZip, installedAs, parseLibList, parseLibSearch, rankLibraries } from "../src/libraries.js";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

describe("Library Manager JSON", () => {
  const search = JSON.stringify({
    libraries: [
      { name: "AARUNO", latest: { version: "1.1.1", sentence: "everything", author: "x", provides_includes: ["AARUNO.h"] } },
      { name: "DHT sensor library", latest: { version: "1.4.6", sentence: "DHT11/22", author: "Adafruit", provides_includes: ["DHT.h", "DHT_U.h"] } },
      { name: "DHT", latest: { version: "0.1", sentence: "other", author: "y", provides_includes: ["dht.h"] } },
      { name: "SimpleDHT", latest: { version: "1.0", sentence: "", author: "z" } },
    ],
  });

  it("parses search results", () => {
    expect(parseLibSearch(search)[1]).toEqual({ name: "DHT sensor library", version: "1.4.6", sentence: "DHT11/22", author: "Adafruit", providesIncludes: ["DHT.h", "DHT_U.h"] });
    expect(parseLibSearch("{}")).toEqual([]);
  });

  it("ranks the library that provides the header first, then name matches", () => {
    const ranked = rankLibraries(parseLibSearch(search), "DHT", "DHT.h").map((l) => l.name);
    expect(ranked).toEqual(["DHT sensor library", "DHT", "SimpleDHT", "AARUNO"]);
  });

  it("parses installed libraries", () => {
    const list = JSON.stringify({
      installed_libraries: [
        { library: { name: "Servo", version: "1.3.0", location: "ide", install_dir: "C:\\A\\libraries\\Servo", provides_includes: ["Servo.h"] } },
      ],
    });
    expect(parseLibList(list)).toEqual([{ name: "Servo", version: "1.3.0", location: "ide", installDir: "C:\\A\\libraries\\Servo", providesIncludes: ["Servo.h"] }]);
  });
});

describe("library ZIPs", () => {
  const folderZip = zipSync({
    "Keypad/": new Uint8Array(),
    "Keypad/src/Keypad.h": strToU8("// h"),
    "Keypad/src/Key.h": strToU8("// h"),
    "Keypad/src/Keypad.cpp": strToU8("// cpp"),
    "Keypad/examples/x/x.ino": strToU8("// ino"),
  });
  const rootZip = zipSync({ "dht_nonblocking.h": strToU8("// h"), "dht_nonblocking.cpp": strToU8("// c"), "examples/a/a.ino": strToU8("") });

  it("recognises a single top-level folder and the includable headers", () => {
    expect(inspectZip(folderZip, "C:/libs/Keypad.zip")).toEqual({ file: "C:/libs/Keypad.zip", name: "Keypad", layout: "folder", headers: ["Key.h", "Keypad.h"] });
  });

  it("names a ZIP without a top-level folder after the file", () => {
    expect(inspectZip(rootZip, "C:/libs/DHT.zip")).toMatchObject({ name: "DHT", layout: "root", headers: ["dht_nonblocking.h"] });
  });

  it("extracts into a library folder, replacing an old copy", () => {
    const dest = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "pyard-lib-")), "Keypad");
    fs.mkdirSync(dest);
    fs.writeFileSync(path.join(dest, "stale.txt"), "old");
    expect(extractZip(folderZip, dest, "Keypad")).toBe(4);
    expect(fs.existsSync(path.join(dest, "src", "Keypad.h"))).toBe(true);
    expect(fs.existsSync(path.join(dest, "stale.txt"))).toBe(false);
  });

  it("refuses entries that escape the target folder", () => {
    const evil = zipSync({ "../evil.txt": strToU8("x") });
    expect(() => extractZip(evil, path.join(os.tmpdir(), "pyard-evil", "lib"))).toThrow(/unsafe path/);
  });

  it("matches a ZIP to an installed library by folder name", () => {
    const zip = inspectZip(folderZip, "Keypad.zip");
    expect(installedAs(zip, [{ name: "Keypad", version: "3.1", location: "user", installDir: "C:\\x\\Keypad", providesIncludes: [] }])?.location).toBe("user");
    expect(installedAs(zip, [])).toBeUndefined();
    const both = [
      { name: "Keypad", version: "1.0", location: "ide", installDir: "C:\\ide\\Keypad", providesIncludes: [] },
      { name: "Keypad", version: "3.1", location: "user", installDir: "C:\\user\\Keypad", providesIncludes: [] },
    ];
    expect(installedAs(zip, both)?.location).toBe("user");
  });

  it("reads the real kit ZIPs", () => {
    const libs = path.join(repoRoot, "libs");
    const dht = inspectZip(fs.readFileSync(path.join(libs, "DHT.zip")), "DHT.zip");
    expect(dht).toMatchObject({ layout: "root", headers: ["dht_nonblocking.h"] });
    expect(inspectZip(fs.readFileSync(path.join(libs, "Keypad.zip")), "Keypad.zip")).toMatchObject({ name: "Keypad", layout: "folder" });
  });
});
