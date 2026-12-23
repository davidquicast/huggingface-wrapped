import { describe, expect, it } from "vitest";
import { TRANSITIONS, transitionFor } from "@/components/story/Interlude";
import { buildTopo } from "@/components/story/topo";

describe("story transitions", () => {
  it("never repeats a family on adjacent chapters and is deterministic per handle", () => {
    for (const handle of ["alice-dev", "huggingface", "a", "Some-Org"]) {
      const seq = Array.from({ length: 12 }, (_, i) => transitionFor(handle, i + 1));
      for (let i = 1; i < seq.length; i++) expect(seq[i]).not.toBe(seq[i - 1]);
      expect(seq).toEqual(Array.from({ length: 12 }, (_, i) => transitionFor(handle, i + 1)));
      expect(new Set(seq.slice(0, TRANSITIONS.length)).size).toBe(TRANSITIONS.length);
    }
  });

  it("gives different people different sequences", () => {
    const a = Array.from({ length: 6 }, (_, i) => transitionFor("alice", i + 1)).join();
    const b = Array.from({ length: 6 }, (_, i) => transitionFor("bob-builds", i + 1)).join();
    expect(a).not.toBe(b);
  });

  it("builds a deterministic contour map from monthly activity", () => {
    const m = [0, 2, 5, 1, 0, 0, 3, 8, 1, 0, 4, 9];
    const t1 = buildTopo(42, m);
    expect(t1.levels.length).toBe(11);
    expect(t1.levels.some((d) => d.startsWith("M"))).toBe(true);
    expect(buildTopo(42, m).levels).toEqual(t1.levels);
    expect(buildTopo(43, m).levels).not.toEqual(t1.levels);
  });
});
