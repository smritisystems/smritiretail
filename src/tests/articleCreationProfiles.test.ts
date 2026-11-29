import { describe, expect, it } from "vitest";
import { calculateProfileMrp } from "../components/purchase/articleCreationProfiles.ts";

describe("calculateProfileMrp", () => {
  it("applies markup-on-cost and gross-margin rules", () => {
    expect(calculateProfileMrp(100, 25, "markup_on_cost")).toBe(125);
    expect(calculateProfileMrp(100, 25, "gross_margin_on_sale")).toBeCloseTo(133.333, 2);
  });

  it("applies supported price endings and rejects an invalid gross margin", () => {
    expect(calculateProfileMrp(103, 20, "markup_on_cost", "nearest_10")).toBe(120);
    expect(calculateProfileMrp(103, 20, "markup_on_cost", "ending_99")).toBe(199);
    expect(calculateProfileMrp(100, 100, "gross_margin_on_sale")).toBeUndefined();
  });
});
