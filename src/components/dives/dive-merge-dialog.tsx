"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
        <DialogDescription>
          The dives that look like one dive are already picked. Check or uncheck
          a dive to change where the merged dive starts and ends.
        </DialogDescription>
      </DialogHeader>

      <MergeResult checked={checked} rows={rows} units={units} />

      <div className="min-h-36 shrink overflow-y-auto">
        <p className="mb-1 text-xs font-medium text-muted-foreground">
          {listDay}
        </p>
        <ul aria-label="Dives to merge">
          {rows.map((row, index) => {
            const isCurrent = index === current;
            const isChecked = index >= span.first && index <= span.last;
            const day = mergeRowDay(row);
            const time = formatDiveTimeOnly(row.start_time);
            const surface = row.surface_time_before ?? 0;
            // Where the API stops thinking the dives are one: a heavier rule
            // and heavier text, so it does not rest on colour.
            const isBoundary =
              index > 0 &&
              rows[index - 1].likely_same_dive !== row.likely_same_dive;
            return (
              <li key={row.uuid}>
                {index > 0 && (
                  <div
                    data-boundary={isBoundary ? "" : undefined}
                    className={cn(
                      "ml-2 border-l pl-5 text-xs",
                      isBoundary
                        ? "border-l-2 border-foreground py-1.5 font-semibold text-foreground"
                        : "border-dashed py-0.5 text-muted-foreground",
                    )}
                  >
                    {surface > 0 ? surfaceTimeLabel(surface) : null}
                  </div>
                )}
                <label
                  className={cn(
                    "flex min-h-11 items-center gap-3 rounded-md px-2 py-1.5",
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
                    <span className="flex flex-wrap items-baseline gap-x-2">
                      <span className="font-medium">#{row.dive_number}</span>
                      <span>{day === listDay ? time : `${day}, ${time}`}</span>
                      {isCurrent && (
                        <span className="text-xs font-medium text-muted-foreground">
                          This dive
                        </span>
                      )}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {rowFigures(row, units)}
                      {labelRows && ` · ${mergeRowDevice(row)}`}
                      {rowClock(row)}
                    </span>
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

// The checked dives at their real places on one axis, a lane per computer,
// and the figures they add up to. Scaled to the checked rows alone, so the
// first block starts at the left edge and the last ends at the right.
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
  const deepest = figures.deepest ?? 0;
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
          ? "Pick at least one more dive to merge with this one."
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
              {lane.rows.map((row) => {
                const depth =
                  row.max_depth ??
                  Math.max(0, ...(row.depth_outline?.values ?? [0])) / 100;
                const height = deepest > 0 ? (depth / deepest) * 100 : 100;
                return (
                  <div
                    key={row.uuid}
                    data-dive={row.uuid}
                    className="absolute top-0 overflow-hidden rounded-b-sm bg-teal/15 text-teal"
                    style={{
                      left: `${((row.start_on_axis - start) / length) * 100}%`,
                      width: `${((row.end_on_axis - row.start_on_axis) / length) * 100}%`,
                      height: `${Math.max(height, 8)}%`,
                    }}
                  >
                    {row.depth_outline && (
                      <DiveProfileSilhouette
                        depths={row.depth_outline.values}
                        className="size-full text-teal"
                      />
                    )}
                  </div>
                );
              })}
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
