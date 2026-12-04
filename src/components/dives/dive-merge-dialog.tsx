"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DiveProfileSilhouette } from "@/components/dives/dive-profile-silhouette";
import type { DiveMergeCandidate } from "@/lib/api/dives";
import {
  formatDiveDateTime,
  formatDiveTimeOnly,
  formatDurationMinutes,
} from "@/lib/date-time";
import {
  clockOnMergeAxis,
  diveCount,
  hasSeveralDevices,
  initialMergeSpan,
  mergeAxisBounds,
  mergeConsequences,
  mergeFigures,
  mergeLanes,
  mergeListDay,
  mergeRowDay,
  mergeRowDevice,
  surfaceTimeLabel,
  toggleMergeRow,
} from "@/lib/dive-merge";
import { clockAheadPhrase } from "@/lib/dive-recordings";
import { formatDepth, type UnitSelection } from "@/lib/units";
import { useUnits } from "@/hooks/useUnits";
import { cn } from "@/lib/utils";

interface DiveMergeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // The answer's rows, in its order; the dialog adds none.
  rows: DiveMergeCandidate[];
  // The dive the page shows, whose row is always checked.
  diveUuid: string;
  isMerging: boolean;
  onMerge: (diveUuids: string[]) => void | Promise<void>;
}

// What tells one piece from another: its time in the water and its depth, in
// whole units as the dive card rounds them.
function rowFigures(row: DiveMergeCandidate, units: UnitSelection): string {
  const figures = [formatDurationMinutes(row.submerged_time)];
  // `!= null`, since 0 m is a reading.
  if (row.max_depth != null) {
    figures.push(formatDepth(row.max_depth, units, { decimals: 0 }));
  }
  return figures.join(" · ");
}

// How far a row's clock is from this dive's, where the API placed it by its
// depth line: its start beside it stays on its own clock.
function rowClock(row: DiveMergeCandidate): string {
  const clock = clockAheadPhrase(row.clock_ahead);
  return clock ? ` · ${clock}` : "";
}

// The line under a row's start: its computer where the rows have several, and
// how far its clock is from this dive's.
function rowNote(row: DiveMergeCandidate, labelDevice: boolean): string {
  return [
    labelDevice ? mergeRowDevice(row) : null,
    clockAheadPhrase(row.clock_ahead),
  ]
    .filter(Boolean)
    .join(" · ");
}

// The checkbox's one accessible name: number, start, time in the water and
// depth. The date is in it whatever the row shows, since the visible heading
// that supplies it is not part of the row.
function rowName(row: DiveMergeCandidate, units: UnitSelection): string {
  return `#${row.dive_number}, ${formatDiveDateTime(row.start_time)}, ${rowFigures(row, units)}${rowClock(row)}`;
}

/**
 * The merge dialog: the run of dives around this one, the likely pieces of it
 * checked, and what the checked dives become.
 *
 * Its body mounts with the dialog, so each opening starts from the API's
 * likely-same-dive group, and a failed merge leaves the rows as they were.
 */
export function DiveMergeDialog({
  open,
  onOpenChange,
  rows,
  diveUuid,
  isMerging,
  onMerge,
}: DiveMergeDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !isMerging && onOpenChange(next)}
    >
      {/* A column rather than the default grid, so the list is what shrinks
          and scrolls while the result above it and the buttons below stay in
          view on a phone. */}
      <DialogContent className="flex flex-col">
        <MergeDialogBody
          rows={rows}
          diveUuid={diveUuid}
          isMerging={isMerging}
          onCancel={() => onOpenChange(false)}
          onMerge={onMerge}
        />
      </DialogContent>
    </Dialog>
  );
}

function MergeDialogBody({
  rows,
  diveUuid,
  isMerging,
  onCancel,
  onMerge,
}: Omit<DiveMergeDialogProps, "open" | "onOpenChange"> & {
  onCancel: () => void;
}) {
  const { preferences: units } = useUnits();
  const current = rows.findIndex((row) => row.uuid === diveUuid);
  const [span, setSpan] = useState(() => initialMergeSpan(rows, current));
  const checked = rows.slice(span.first, span.last + 1);
  const count = checked.length;
  const survivor = checked[0];
  const labelRows = hasSeveralDevices(rows);
  const listDay = mergeListDay(rows);

  return (
    <>
      <DialogHeader className="shrink-0">
        <DialogTitle>Merge dives</DialogTitle>
      </DialogHeader>

      <MergeResult checked={checked} rows={rows} units={units} />

      <div className="min-h-36 shrink overflow-y-auto">
        <p className="mb-2 text-xs font-medium text-muted-foreground">
          {listDay}
        </p>
        <ul aria-label="Dives to merge">
          {rows.map((row, index) => {
            const isCurrent = index === current;
            const isChecked = index >= span.first && index <= span.last;
            const day = mergeRowDay(row);
            const time = formatDiveTimeOnly(row.start_time);
            const surface = row.surface_time_before ?? 0;
            const note = rowNote(row, labelRows);
            const isBoundary =
              index > 0 &&
              rows[index - 1].likely_same_dive !== row.likely_same_dive;
            return (
              <li key={row.uuid}>
                {index > 0 &&
                  (isBoundary ? (
                    <BoundaryGap surface={surface} />
                  ) : (
                    <ThreadGap surface={surface} />
                  ))}
                <label
                  className={cn(
                    "flex min-h-11 items-center gap-3 rounded-md border bg-card px-3 py-2",
                    !isCurrent &&
                      !isMerging &&
                      "cursor-pointer hover:bg-accent",
                  )}
                >
                  <Checkbox
                    aria-label={rowName(row, units)}
                    checked={isChecked}
                    disabled={isCurrent || isMerging}
                    onChange={() =>
                      setSpan((before) =>
                        toggleMergeRow(before, current, index),
                      )
                    }
                  />
                  <span className="min-w-0 flex-1">
                    {/* Time and depth at the line's end, and on a line of
                        their own where a start on another day leaves no room. */}
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-semibold">
                        #{row.dive_number} ·{" "}
                        {day === listDay ? time : `${day}, ${time}`}
                      </span>
                      <span className="ml-auto flex items-center gap-2">
                        {isCurrent && (
                          <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                            This dive
                          </span>
                        )}
                        <span className="text-sm text-muted-foreground tabular-nums">
                          {rowFigures(row, units)}
                        </span>
                      </span>
                    </span>
                    {note && (
                      <span className="block text-xs text-muted-foreground">
                        {note}
                      </span>
                    )}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </div>

      {count > 1 && (
        <p className="shrink-0 text-sm text-muted-foreground">
          {mergeConsequences(survivor.dive_number, count)}
        </p>
      )}

      <DialogFooter
        className="shrink-0"
        // As `ConfirmDialog`'s footer: a press on a disabled button must not
        // move focus off the row it was about.
        onMouseDown={(event) => event.preventDefault()}
      >
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          disabled={isMerging}
        >
          Cancel
        </Button>
        <Button
          type="button"
          onClick={() => onMerge(checked.map((row) => row.uuid))}
          disabled={isMerging || count < 2}
        >
          {isMerging ? <ButtonSpinner className="mr-2" /> : null}
          {count < 2 ? "Merge dives" : `Merge ${diveCount(count)}`}
        </Button>
      </DialogFooter>
    </>
  );
}

// The surface time between two dives, on a thread from checkbox to checkbox; a
// short length of thread alone where the dives overlap. The thread's column is
// the checkbox's, inset by the tile's border and padding, so it meets each box
// at its middle and the text lines up with the row's start.
function ThreadGap({ surface }: { surface: number }) {
  return (
    <div className="flex gap-3 px-[calc(--spacing(3)+1px)]">
      <span aria-hidden className="flex w-4 shrink-0 justify-center">
        <span className="w-px bg-border" />
      </span>
      <span className="min-h-2 py-1 text-xs text-muted-foreground">
        {surface > 0 ? surfaceTimeLabel(surface) : null}
      </span>
    </div>
  );
}

// The surface time where the API starts or stops thinking the dives one,
// across a rule, so the break does not rest on colour.
function BoundaryGap({ surface }: { surface: number }) {
  return (
    <div
      data-boundary=""
      className="flex items-center gap-2 py-3 text-xs text-muted-foreground"
    >
      <span aria-hidden className="h-px flex-1 bg-border" />
      {surface > 0 && (
        <>
          <span>{surfaceTimeLabel(surface)}</span>
          <span aria-hidden className="h-px flex-1 bg-border" />
        </>
      )}
    </div>
  );
}

// The checked dives at their real places on one axis, a lane per computer,
// and the figures they add up to. Scaled to the checked rows alone, so the
// first block starts at the left edge and the last ends at the right; every
// block is the lane's full depth, its curve on the one depth scale all lanes
// share, so they read as one chart with gaps.
function MergeResult({
  checked,
  rows,
  units,
}: {
  checked: DiveMergeCandidate[];
  rows: DiveMergeCandidate[];
  units: UnitSelection;
}) {
  const count = checked.length;
  const { start, end } = mergeAxisBounds(checked);
  const length = Math.max(end - start, 1);
  const lanes = mergeLanes(checked);
  const figures = mergeFigures(checked);
  const deepestOutline = checked.reduce(
    (deepest, row) => Math.max(deepest, ...(row.depth_outline?.values ?? [])),
    0,
  );
  const startClock = clockOnMergeAxis(rows, start);
  const endClock = clockOnMergeAxis(rows, end);

  const facts = [
    ...figures.submerged.map(
      ({ device, seconds }) =>
        `${formatDurationMinutes(seconds)} in the water${lanes.length > 1 ? ` on ${device}` : ""}`,
    ),
    ...(figures.surface > 0
      ? [`${formatDurationMinutes(figures.surface)} at the surface`]
      : []),
    ...(figures.deepest != null
      ? [formatDepth(figures.deepest, units, { decimals: 0 })]
      : []),
  ];

  return (
    <section aria-label="Result" className="shrink-0 space-y-2">
      <p className="font-medium" aria-live="polite">
        {count < 2
          ? "Pick at least one more dive to merge."
          : `${diveCount(count)} become dive #${checked[0].dive_number}`}
      </p>
      <div
        role="img"
        aria-label={`The checked dives on one time axis, ${startClock} to ${endClock}`}
        className="space-y-1"
      >
        {lanes.map((lane) => (
          <div key={lane.device}>
            {lanes.length > 1 && (
              <p className="truncate text-xs text-muted-foreground">
                {lane.device}
              </p>
            )}
            <div
              data-lane={lane.device}
              className="relative h-10 rounded-sm border-t border-muted-foreground/40"
            >
              {lane.rows.map((row) => (
                <div
                  key={row.uuid}
                  data-dive={row.uuid}
                  className="absolute inset-y-0 overflow-hidden rounded-b-sm bg-teal/15 text-teal"
                  style={{
                    left: `${((row.start_on_axis - start) / length) * 100}%`,
                    width: `${((row.end_on_axis - row.start_on_axis) / length) * 100}%`,
                  }}
                >
                  {row.depth_outline && (
                    <DiveProfileSilhouette
                      depths={row.depth_outline.values}
                      deepest={deepestOutline}
                      className="size-full text-teal"
                    />
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
        <div className="flex justify-between text-xs text-muted-foreground">
          <span>{startClock}</span>
          <span>{endClock}</span>
        </div>
      </div>
      {facts.length > 0 && (
        <p className="text-sm text-muted-foreground">{facts.join(" · ")}</p>
      )}
    </section>
  );
}
