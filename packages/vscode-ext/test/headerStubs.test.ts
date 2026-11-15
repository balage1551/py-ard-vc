import { existsSync, readFileSync } from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { headerToStub, pyType } from "../src/headerStubs.js";

const body = (stub: string) => stub.split("\n").filter((l) => l && !l.startsWith("#") && !l.startsWith("from ")).join("\n");

describe("headerToStub", () => {
  it("turns a class with overloaded constructors, defaults and unnamed parameters into a stub", () => {
    const h = `
      #ifndef LCD_H
      #define LCD_H
      #include "Print.h"
      #define LCD_5x8DOTS 0x00  // a constant
      #define LCD_MACRO(x) ((x) + 1)
      class LiquidCrystal : public Print {
      public:
        LiquidCrystal(uint8_t rs, uint8_t enable,
                      uint8_t d0, uint8_t d1, uint8_t d2, uint8_t d3);
        LiquidCrystal(uint8_t rs, uint8_t rw, uint8_t enable, uint8_t d0);
        void begin(uint8_t cols, uint8_t rows, uint8_t charsize = LCD_5x8DOTS);
        void setCursor(uint8_t, uint8_t);
        virtual size_t write(uint8_t);
        using Print::write;
        bool isReady() const { return _ready; }
      private:
        void send(uint8_t, uint8_t);
        uint8_t _rs_pin;
      };
      #endif`;
    expect(body(headerToStub(h, { module: "LiquidCrystal" }))).toBe(
      [
        "def LCD_MACRO(*args: Any) -> Any: ...",
        "LCD_5x8DOTS: int",
        "class LiquidCrystal(Print):",
        "    @overload",
        "    def __init__(self, rs: int, enable: int, d0: int, d1: int, d2: int, d3: int) -> None: ...",
        "    @overload",
        "    def __init__(self, rs: int, rw: int, enable: int, d0: int) -> None: ...",
        "    def begin(self, cols: int, rows: int, charsize: int = ...) -> None: ...",
        "    def setCursor(self, arg0: int, arg1: int) -> None: ...",
        "    def write(self, arg0: int) -> int: ...",
        "    def isReady(self) -> bool: ...",
      ].join("\n"),
    );
  });

  it("handles nested enums, typedef structs, fields and pointers (MFRC522-style)", () => {
    const h = `
      class MFRC522 {
      public:
        enum PICC_Type : byte { PICC_TYPE_UNKNOWN, PICC_TYPE_MIFARE_1K = 0x08 };
        typedef struct {
          byte size;
          byte uidByte[10];
        } Uid;
        Uid uid;
        MFRC522(byte chipSelectPin, byte resetPowerDownPin);
        bool MIFARE_SetUid(byte *newUid, byte uidSize, bool logErrors);
        void PICC_DumpToSerial(Uid *uid);
        static const char *GetStatusCodeName(byte code);
      };`;
    expect(body(headerToStub(h, { module: "MFRC522" }))).toBe(
      [
        "class MFRC522:",
        "    class Uid:",
        "        size: int",
        "        uidByte: list[int]",
        "    PICC_TYPE_UNKNOWN: int",
        "    PICC_TYPE_MIFARE_1K: int",
        "    uid: Uid",
        "    def __init__(self, chipSelectPin: int, resetPowerDownPin: int) -> None: ...",
        "    def MIFARE_SetUid(self, newUid: Any, uidSize: int, logErrors: bool) -> bool: ...",
        "    def PICC_DumpToSerial(self, uid: Any) -> None: ...",
        "    @staticmethod",
        "    def GetStatusCodeName(code: int) -> str: ...",
      ].join("\n"),
    );
  });

  it("exposes a global object's methods as module functions when it is named like the module (Wire)", () => {
    const h = `
      class TwoWire : public Stream {
        public:
          TwoWire();
          void begin();
          void begin(uint8_t);
          void begin(int);
          int read(void);
      };
      extern TwoWire Wire;`;
    const stub = body(headerToStub(h, { module: "Wire" }));
    expect(stub).toContain("class TwoWire(Stream):");
    expect(stub).toContain("Wire: TwoWire");
    // begin(uint8_t) and begin(int) are the same in Python: one overload
    expect(stub.split("\n").slice(stub.split("\n").indexOf("Wire: TwoWire"))).toEqual([
      "Wire: TwoWire",
      "@overload",
      "def begin() -> None: ...",
      "@overload",
      "def begin(arg0: int) -> None: ...",
      "def read() -> int: ...",
    ]);
  });

  it("reads top-level functions, enums and constants, and renames Python keywords", () => {
    const h = `
      enum { AccX_L = 0x35, AccY_L };
      static const int MAX_KEYS = 10;
      int16_t QMI8658C_readBytes(unsigned char tmp);
      void setMode(int lambda, float from = 1.0);
      void varargs(const char *fmt, ...);`;
    expect(body(headerToStub(h, { module: "X" }))).toBe(
      ["AccX_L: int", "AccY_L: int", "MAX_KEYS: int", "def QMI8658C_readBytes(tmp: int) -> int: ...", "def setMode(lambda_: int, from_: float = ...) -> None: ..."].join("\n"),
    );
  });

  it("imports the core base classes from the Arduino stub", () => {
    expect(headerToStub("class A {};", { module: "A" })).toContain("from Arduino import HardwareSerial, Print, Stream");
  });
});

describe("pyType", () => {
  const classes = new Set(["Print", "MFRC522", "MFRC522::Uid"]);
  it.each([
    ["void", "None"],
    ["const char *", "str"],
    ["String", "str"],
    ["const String &", "str"],
    ["unsigned long", "int"],
    ["uint8_t", "int"],
    ["size_t", "int"],
    ["double", "float"],
    ["boolean", "bool"],
    ["byte *", "Any"],
    ["float*", "Any"],
    ["MFRC522::Uid", "MFRC522.Uid"],
    ["firmata::Print", "Print"],
    ["SomethingElse", "Any"],
  ])("%s → %s", (cpp, py) => {
    expect(pyType(cpp, classes)).toBe(py);
  });
});

describe("real Arduino headers (when installed)", () => {
  const lcd = path.join(process.env.LOCALAPPDATA ?? "", "Arduino15/libraries/LiquidCrystal/src/LiquidCrystal.h");
  it.skipIf(!existsSync(lcd))("LiquidCrystal.h", () => {
    const stub = headerToStub(readFileSync(lcd, "latin1"), { module: "LiquidCrystal" });
    expect(stub).toContain("class LiquidCrystal(Print):");
    expect(stub).toContain("def setCursor(self, arg0: int, arg1: int) -> None: ...");
    expect(stub).toContain("def begin(self, cols: int, rows: int, charsize: int = ...) -> None: ...");
  });
});
