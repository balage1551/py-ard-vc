import * as path from "node:path";
import { describe, expect, it } from "vitest";
import {
  findArduinoCli, missingLibraries, parseBoardList, parseBoardListAll, parseCompilerOutput, resolveReportedFile,
} from "../src/arduino.js";

describe("findArduinoCli", () => {
  const win = "C:\\Program Files\\Arduino CLI\\arduino-cli.exe";

  it("uses an explicit setting only if it exists", () => {
    expect(findArduinoCli("D:\\tools\\arduino-cli.exe", {}, (p) => p === "D:\\tools\\arduino-cli.exe", "win32")).toBe("D:\\tools\\arduino-cli.exe");
    expect(findArduinoCli("D:\\missing.exe", {}, () => false, "win32")).toBeUndefined();
  });

  it("searches PATH, then falls back to the default install location (stale PATH)", () => {
    expect(findArduinoCli("arduino-cli", { Path: "C:\\a;C:\\tools" }, (p) => p === "C:\\tools\\arduino-cli.exe", "win32")).toBe("C:\\tools\\arduino-cli.exe");
    expect(findArduinoCli("arduino-cli", { Path: "C:\\a" }, (p) => p === win, "win32")).toBe(win);
    expect(findArduinoCli("", { PATH: "/usr/x" }, () => false, "linux")).toBeUndefined();
  });
});

describe("parseBoardList", () => {
  const json = JSON.stringify({
    detected_ports: [
      { port: { address: "COM1", label: "COM1", protocol_label: "Serial Port", properties: {} } },
      {
        matching_boards: [{ name: "Arduino UNO", fqbn: "arduino:avr:uno" }],
        port: { address: "COM3", label: "COM3", protocol_label: "Serial Port (USB)" },
      },
    ],
  });

  it("lists ports with recognised boards first", () => {
    expect(parseBoardList(json)).toEqual([
      { address: "COM3", label: "COM3", protocolLabel: "Serial Port (USB)", boards: [{ name: "Arduino UNO", fqbn: "arduino:avr:uno" }] },
      { address: "COM1", label: "COM1", protocolLabel: "Serial Port", boards: [] },
    ]);
  });

  it("handles an empty list", () => {
    expect(parseBoardList("{}")).toEqual([]);
    expect(parseBoardList("[]")).toEqual([]);
  });
});

describe("parseBoardListAll", () => {
  it("returns boards sorted by name", () => {
    const json = JSON.stringify({ boards: [{ name: "Arduino Yún", fqbn: "arduino:avr:yun" }, { name: "Arduino Uno", fqbn: "arduino:avr:uno" }, { name: "x" }] });
    expect(parseBoardListAll(json).map((b) => b.fqbn)).toEqual(["arduino:avr:uno", "arduino:avr:yun"]);
  });
});

describe("parseCompilerOutput", () => {
  const output = [
    "Digital_Inputs.ard.py: In function 'void loop()':",
    "Digital_Inputs.ard.py:9:3: error: 'undefinedThing' was not declared in this scope",
    "\x1b[1m../blink.ard.py:51:21:\x1b[0m warning: comparison between signed and unsigned integer expressions [-Wsign-compare]",
    "C:\\Users\\me\\sketch\\sketch.ino:3:10: fatal error: Servo.h: No such file or directory",
    " #include <Servo.h>",
    "C:/x/y.ard.py:2:1: note: suggested alternative",
    "Error during build: exit status 1",
  ].join("\r\n");

  it("extracts file, line, column, severity and message (drive letters, ANSI colours)", () => {
    expect(parseCompilerOutput(output)).toEqual([
      { file: "Digital_Inputs.ard.py", line: 9, column: 3, severity: "error", message: "'undefinedThing' was not declared in this scope" },
      { file: "../blink.ard.py", line: 51, column: 21, severity: "warning", message: "comparison between signed and unsigned integer expressions [-Wsign-compare]" },
      { file: "C:\\Users\\me\\sketch\\sketch.ino", line: 3, column: 10, severity: "error", message: "Servo.h: No such file or directory" },
      { file: "C:/x/y.ard.py", line: 2, column: 1, severity: "note", message: "suggested alternative" },
    ]);
  });

  it("finds missing libraries", () => {
    expect(missingLibraries(parseCompilerOutput(output))).toEqual(["Servo"]);
  });
});

describe("resolveReportedFile", () => {
  const sketch = path.resolve("work", "blink");

  it("resolves our relative #line paths against the sketch folder", () => {
    expect(resolveReportedFile("../blink.ard.py", sketch)).toBe(path.resolve("work", "blink.ard.py"));
    expect(resolveReportedFile("blink.ard.py", sketch)).toBe(path.join(sketch, "blink.ard.py"));
  });

  it("keeps absolute paths", () => {
    const abs = path.resolve("elsewhere", "x.ino");
    expect(resolveReportedFile(abs, sketch)).toBe(abs);
  });
});
