import { describe, expect, it } from "vitest";

import { DEFAULT_SKIN, isSkinId, normalizeSkin } from "./skins";

describe("skin ids", () => {
  it("accepts the known skins", () => {
    expect(isSkinId("default")).toBe(true);
    expect(isSkinId("dr_spider")).toBe(true);
  });

  it("rejects unknown skins", () => {
    expect(isSkinId("marvel")).toBe(false);
    expect(isSkinId(null)).toBe(false);
    expect(isSkinId(undefined)).toBe(false);
  });

  it("falls back to the default skin", () => {
    expect(DEFAULT_SKIN).toBe("default");
    expect(normalizeSkin("nope")).toBe("default");
    expect(normalizeSkin("dr_spider")).toBe("dr_spider");
  });
});
