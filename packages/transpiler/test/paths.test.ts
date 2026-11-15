import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { sketchPathFor } from "../src/index.js";

describe("sketchPathFor", () => {
  it("puts the .ino beside the .py when the folder already matches (examples-py layout)", () => {
    const py = path.join("examples-py", "Lesson 5 Digital Inputs", "Digital_Inputs", "Digital_Inputs.py");
    expect(sketchPathFor(py)).toBe(path.join("examples-py", "Lesson 5 Digital Inputs", "Digital_Inputs", "Digital_Inputs.ino"));
  });

  it("creates a sketch folder named after a loose .py file", () => {
    expect(sketchPathFor(path.join("work", "blink.py"))).toBe(path.join("work", "blink", "blink.ino"));
  });
});
