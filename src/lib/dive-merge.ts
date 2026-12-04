import type { DiveMergeCandidate } from "@/lib/api/dives";
import { diveWallClockTime, formatDiveDateTime } from "@/lib/date-time";
import { recordingDeviceLabel } from "@/lib/dive-recordings";

/**
 * The checked rows of the merge dialog, as the first and last index of a run of
 * consecutive rows. Always a span, never a free set: a dive left out of the
 * middle would stay a dive of its own inside the merged dive's time.
 */
export interface MergeSpan {
  first: number;
  last: number;
}

/**
 * The rows checked on opening: the run of `likely_same_dive` rows around the
 * dive on the page, or that dive's row alone where it carries none.
 */
export function initialMergeSpan(
  rows: DiveMergeCandidate[],
  current: number,
): MergeSpan {
  let first = current;
  let last = current;
  if (!rows[current]?.likely_same_dive) return { first, last };
  while (first > 0 && rows[first - 1].likely_same_dive) first -= 1;
  while (last < rows.length - 1 && rows[last + 1].likely_same_dive) last += 1;
  return { first, last };
}

/**
 * The span after the diver toggles row `index`. Checking a row outside the span
 * takes every row between with it; unchecking one drops it and every row beyond
 * it, away from the dive on the page, whose own row never leaves.
 */
export function toggleMergeRow(
  span: MergeSpan,
  current: number,
  index: number,
): MergeSpan {
  if (index === current) return span;
  if (index < span.first) return { ...span, first: index };
  if (index > span.last) return { ...span, last: index };
  return index < current
    ? { ...span, first: index + 1 }
    : { ...span, last: index - 1 };
}

/**
 * The wall-clock time at `ms` on the rows' shared axis, "10:41", on the clock of
 * the dive asked about. The axis counts from the earliest span among `rows`, so
 * its own dive's start, less how far that dive's clock read ahead, pins it to a
 * clock; read in the dive's own zone, as `formatDiveTimeOnly` reads a start.
 */
export function clockOnMergeAxis(
  rows: DiveMergeCandidate[],
  ms: number,
): string {
  const anchor = rows.reduce((earliest, row) =>
    row.start_on_axis < earliest.start_on_axis ? row : earliest,
  );
  return new Date(
    diveWallClockTime(anchor.start_time) -
      anchor.clock_ahead * 1000 +
      ms -
      anchor.start_on_axis,
  ).toLocaleTimeString("en-US", {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  });
}

/** Where `rows` start and end on their axis. */
export function mergeAxisBounds(rows: DiveMergeCandidate[]): {
  start: number;
  end: number;
} {
  return {
    start: Math.min(...rows.map((row) => row.start_on_axis)),
    end: Math.max(...rows.map((row) => row.end_on_axis)),
  };
}

/** The day a dive started on, "Dec 3, 2026". */
export function mergeRowDay(row: DiveMergeCandidate): string {
  return formatDiveDateTime(row.start_time, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

/**
 * The day the list is headed with: that of its first row on the clock of the
 * dive asked about, so a row the API placed by its depth line, whose own clock
 * may be days off, prints its date beside it rather than heading the list.
 */
export function mergeListDay(rows: DiveMergeCandidate[]): string {
  return mergeRowDay(rows.find((row) => row.clock_ahead === 0) ?? rows[0]);
}

/** "4min at the surface", or "Less than a minute at the surface". */
export function surfaceTimeLabel(seconds: number): string {
  return seconds < 60
    ? "Less than a minute at the surface"
    : `${Math.round(seconds / 60)}min at the surface`;
}

// The name a lane goes by where its device named nothing.
const UNNAMED_DEVICE = "Unnamed computer";

/** A row's device as `recordingDeviceLabel` names it, or a stand-in. */
export function mergeRowDevice(row: DiveMergeCandidate): string {
  return recordingDeviceLabel(row.device) ?? UNNAMED_DEVICE;
}

/** Whether `rows` were logged by more than one device, by label. */
export function hasSeveralDevices(rows: DiveMergeCandidate[]): boolean {
  return new Set(rows.map(mergeRowDevice)).size > 1;
}

/**
 * `rows` grouped by device label, a lane each, in the order each device first
 * appears.
 */
export function mergeLanes(
  rows: DiveMergeCandidate[],
): { device: string; rows: DiveMergeCandidate[] }[] {
  const lanes = new Map<string, DiveMergeCandidate[]>();
  for (const row of rows) {
    const device = mergeRowDevice(row);
    lanes.set(device, [...(lanes.get(device) ?? []), row]);
  }
  return Array.from(lanes, ([device, laneRows]) => ({
    device,
    rows: laneRows,
  }));
}

/**
 * What the checked rows add up to: the time in the water of each lane, the
 * time at the surface between them, and the deepest depth. The rows' own
 * figures, so a forecast - the merged dive's are derived from its samples.
 */
export function mergeFigures(checked: DiveMergeCandidate[]): {
  submerged: { device: string; seconds: number }[];
  surface: number;
  deepest: number | null;
} {
  const depths = checked
    .map((row) => row.max_depth)
    .filter((depth): depth is number => depth != null);
  return {
    submerged: mergeLanes(checked).map((lane) => ({
      device: lane.device,
      seconds: lane.rows.reduce((sum, row) => sum + row.submerged_time, 0),
    })),
    surface: checked
      .slice(1)
      .reduce((sum, row) => sum + (row.surface_time_before ?? 0), 0),
    deepest: depths.length > 0 ? Math.max(...depths) : null,
  };
}

/** "6 dives", "1 dive". */
export function diveCount(count: number): string {
  return count === 1 ? "1 dive" : `${count} dives`;
}

/**
 * The suggestion's heading: "This dive and 5 others look like one dive".
 */
export function suggestionHeading(likely: number): string {
  const others = likely - 1;
  return `This dive and ${others} ${others === 1 ? "other" : "others"} look like one dive`;
}

/**
 * What a merge into dive `#number` moves and deletes, with `count` dives in it.
 */
export function mergeConsequences(number: number, count: number): string {
  const others = count - 1;
  const deleted =
    others === 1
      ? "The other dive is deleted for good."
      : `The other ${others} dives are deleted for good.`;
  return `Recordings, cylinders, sites, gear, species, people, tags and notes all move to dive #${number}, the earliest. ${deleted} Each recording keeps its own oxygen-exposure readings rather than having them combined.`;
}
