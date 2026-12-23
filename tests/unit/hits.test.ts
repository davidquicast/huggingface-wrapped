import { describe, expect, it } from "vitest";
import { byHit, hitMetric, rankHits } from "@/domain/hits";
import type { AnalyticsSummary, RepoArtifact } from "@/domain/types";

const r = (name: string, likes: number, downloads: number) => ({ name, id: `x/${name}`, likes, downloads }) as RepoArtifact;
const best = (l: RepoArtifact[]) => l.slice().sort(byHit(hitMetric(l)))[0]!.name;

describe("hit of the year", () => {
  it("prefers a loved Space over a much downloaded dataset", () => {
    expect(best([r("dataset", 10, 127_000), r("space", 969, 0)])).toBe("space");
  });
  it("lets downloads decide when nobody has 3 likes", () => {
    expect(best([r("a", 2, 25), r("b", 0, 36_761)])).toBe("b");
  });
  it("breaks ties with the other number", () => {
    expect(best([r("a", 5, 1), r("b", 5, 9)])).toBe("b");
  });
  it("leaves Spaces out when downloads decide: the Hub does not count them", () => {
    const a = { highlights: { topModels: [], topDatasets: [{ ...r("d", 0, 71), kind: "dataset" }], topSpaces: [{ ...r("s", 1, 0), kind: "space" }], maintainedRepos: [] } } as unknown as AnalyticsSummary;
    expect(rankHits(a).map((x) => x.name)).toEqual(["d"]);
  });
});
