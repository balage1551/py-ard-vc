import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { isSourceFile, lineFileFor, sketchNameOf, sketchPathFor } from "../src/index.js";

describe("source files", () => {
  it("recognises only .ard.py files as py-ard sources", () => {
    expect(isSourceFile("Blink.ard.py")).toBe(true);
    expect(isSourceFile("C:\\x\\Blink.ARD.PY")).toBe(true);
    expect(isSourceFile("blink.py")).toBe(false);
    expect(isSourceFile("ard.py")).toBe(false);
  });

  it("strips the whole .ard.py suffix for the sketch name", () => {
    expect(sketchNameOf(path.join("a", "Digital_Inputs.ard.py"))).toBe("Digital_Inputs");
    expect(sketchNameOf("plain.py")).toBe("plain");
  });
});

describe("sketchPathFor / lineFileFor", () => {
  const dir = path.join("examples-py", "Lesson 5 Digital Inputs", "Digital_Inputs");

  it("puts the .ino beside the source when the folder already matches (examples-py layout)", () => {
    const src = path.join(dir, "Digital_Inputs.ard.py");
    expect(sketchPathFor(src)).toBe(path.join(dir, "Digital_Inputs.ino"));
    expect(lineFileFor(src)).toBe("Digital_Inputs.ard.py");
  });

  it("creates a sketch folder named after a loose source file", () => {
    const src = path.join("work", "blink.ard.py");
    expect(sketchPathFor(src)).toBe(path.join("work", "blink", "blink.ino"));
    expect(lineFileFor(src)).toBe("../blink.ard.py");
  });
});
