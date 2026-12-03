import { describe, expect, it } from "vitest";
import type { DiveMergeCandidate } from "@/lib/api/dives";
import {
  clockOnMergeAxis,
  diveCount,
  hasSeveralDevices,
  initialMergeSpan,
  mergeConsequences,
  mergeFigures,
  mergeLanes,
  suggestionHeading,
  surfaceTimeLabel,
  toggleMergeRow,
} from "./dive-merge";

const MINUTE = 60_000;

function row(
  index: number,
  overrides: Partial<DiveMergeCandidate> = {},
): DiveMergeCandidate {
  return {
    uuid: `d${index}`,
    dive_number: index,
    start_time: "2026-12-03T10:41:00+02:00",
    max_depth: 5,
    submerged_time: 300,
    likely_same_dive: true,
    surface_time_before: index === 0 ? null : 120,
    start_on_axis: index * 10 * MINUTE,
    end_on_axis: (index * 10 + 5) * MINUTE,
    device: { brand: "Suunto", model: "Ocean" },
    depth_outline: null,
    ...overrides,
  };
}

describe("initialMergeSpan", () => {
  it("is the run of likely rows around this dive", () => {
    const rows = [
      row(0, { likely_same_dive: false }),
      row(1),
      row(2),
      row(3),
      row(4, { likely_same_dive: false }),
    ];
    expect(initialMergeSpan(rows, 2)).toEqual({ first: 1, last: 3 });
  });

  it("is this dive's row alone where it is likely no other", () => {
    const rows = [row(0), row(1, { likely_same_dive: false }), row(2)];
    expect(initialMergeSpan(rows, 1)).toEqual({ first: 1, last: 1 });
  });
});

describe("toggleMergeRow", () => {
  const span = { first: 1, last: 3 };

  it.each([
    ["checks back to an earlier row", 0, { first: 0, last: 3 }],
    ["checks on to a later row", 5, { first: 1, last: 5 }],
    [
      "unchecks an earlier row and every row before it",
      1,
      { first: 2, last: 3 },
    ],
    ["unchecks a later row and every row after it", 3, { first: 1, last: 2 }],
    ["never unchecks this dive's own row", 2, { first: 1, last: 3 }],
  ])("%s", (_, index, expected) => {
    expect(toggleMergeRow(span, 2, index)).toEqual(expected);
  });
});

describe("clockOnMergeAxis", () => {
  it("reads the axis on the clock of the dive that starts it", () => {
    // Rows go by the dives' logged starts and the axis by their recordings, so
    // the earliest span need not be the first row.
    const rows = [
      row(0, {
        start_time: "2026-12-03T10:45:00+02:00",
        start_on_axis: 4 * MINUTE,
      }),
      row(1, { start_time: "2026-12-03T10:41:00+02:00", start_on_axis: 0 }),
    ];
    expect(clockOnMergeAxis(rows, 0)).toBe("10:41");
    expect(clockOnMergeAxis(rows, 50 * MINUTE)).toBe("11:31");
  });
});

describe("mergeFigures", () => {
  it("adds the time in the water per computer and the surface time after the first", () => {
    const figures = mergeFigures([
      row(0, { surface_time_before: 600 }),
      row(1, { max_depth: 9.1 }),
      row(2, {
        device: { brand: "Shearwater", model: "Perdix 2" },
        surface_time_before: 0,
        max_depth: null,
      }),
    ]);
    expect(figures).toEqual({
      submerged: [
        { device: "Suunto Ocean", seconds: 600 },
        { device: "Shearwater Perdix 2", seconds: 300 },
      ],
      surface: 120,
      deepest: 9.1,
    });
  });

  it("has no depth where no row recorded one", () => {
    expect(mergeFigures([row(0, { max_depth: null })]).deepest).toBeNull();
  });
});

describe("mergeLanes", () => {
  it("gives each device label a lane, a nameless device one of its own", () => {
    const rows = [row(0), row(1, { device: null }), row(2)];
    expect(hasSeveralDevices(rows)).toBe(true);
    expect(
      mergeLanes(rows).map((lane) => [
        lane.device,
        lane.rows.map((r) => r.uuid),
      ]),
    ).toEqual([
      ["Suunto Ocean", ["d0", "d2"]],
      ["Unnamed computer", ["d1"]],
    ]);
  });
});

describe("the sentences", () => {
  it.each([
    [59, "Less than a minute at the surface"],
    [60, "1min at the surface"],
    [2100, "35min at the surface"],
  ])("states %i seconds at the surface", (seconds, label) => {
    expect(surfaceTimeLabel(seconds)).toBe(label);
  });

  it("counts dives and others", () => {
    expect(diveCount(1)).toBe("1 dive");
    expect(diveCount(6)).toBe("6 dives");
    expect(suggestionHeading(2)).toBe(
      "This dive and 1 other look like one dive",
    );
    expect(suggestionHeading(6)).toBe(
      "This dive and 5 others look like one dive",
    );
  });

  it("says how many dives are deleted for good", () => {
    expect(mergeConsequences(210, 2)).toContain(
      "all move to dive #210, the earliest. The other dive is deleted for good.",
    );
    expect(mergeConsequences(210, 6)).toContain(
      "The other 5 dives are deleted for good.",
    );
  });
});
