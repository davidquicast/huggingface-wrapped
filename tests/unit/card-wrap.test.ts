import { describe, expect, it } from "vitest";
import { wrap } from "@/design/share-card-svg";

describe("wrap", () => {
  it("keeps the space after a full stop", () => {
    expect(wrap("gets a sequel. No pressure.", 5000, 40, "serif", 2)).toEqual(["gets a sequel. No pressure."]);
  });
  it("splits a long repo name without adding spaces", () => {
    const l = wrap("a-very-long-repository-name-for-tests", 300, 40, "bold", 9)!;
    expect(l.length).toBeGreaterThan(1);
    expect(l.join("")).toBe("a-very-long-repository-name-for-tests");
  });
});
