import { describe, expect, it } from "vitest";
import { createId } from "./id.js";

describe("createId", () => {
  it("prefixes a unique id", () => {
    const a = createId("run");
    const b = createId("run");
    expect(a).toMatch(/^run_[0-9a-f-]{36}$/);
    expect(a).not.toBe(b);
  });

  it("different prefixes produce different ids", () => {
    expect(createId("a")).toMatch(/^a_/);
    expect(createId("b")).toMatch(/^b_/);
  });
});
