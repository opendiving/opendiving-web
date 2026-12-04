"use client";

import { Merge } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Card } from "@/components/ui/card";
import type { DiveMergeCandidate } from "@/lib/api/dives";
import {
  clockOnMergeAxis,
  diveCount,
  mergeAxisBounds,
  suggestionHeading,
} from "@/lib/dive-merge";

interface DiveMergeSuggestionProps {
  // Every row of the answer: the clock times are read off their shared axis.
  rows: DiveMergeCandidate[];
  isKeeping: boolean;
  onReview: () => void;
  onKeepSeparate: () => void;
}

// Below the dive page's hero, where the dive is likely one of several pieces
// a computer logged apart. States no threshold: the surface times are on the
// dialog's list, and a number here would be a second home for the API's rule.
export function DiveMergeSuggestion({
  rows,
  isKeeping,
  onReview,
  onKeepSeparate,
}: DiveMergeSuggestionProps) {
  const likely = rows.filter((row) => row.likely_same_dive);
  const { start, end } = mergeAxisBounds(likely);

  return (
    <Card
      role="region"
      aria-label="Merge suggestion"
      className="mb-6 max-sm:mb-2.5 flex flex-wrap items-center gap-3 p-(--card-pad)"
    >
      <Merge aria-hidden className="h-5 w-5 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <p className="font-medium">{suggestionHeading(likely.length)}</p>
        <p className="text-sm text-muted-foreground">
          {`${diveCount(likely.length)} between ${clockOnMergeAxis(rows, start)} and ${clockOnMergeAxis(rows, end)}.`}
        </p>
      </div>
      {/* Beside the heading where there is room. On a phone, on a row of their
          own across the card, each as wide as its label at least, and over
          each other where both do not fit. */}
      <div className="flex flex-wrap gap-2 max-sm:w-full">
        <Button
          type="button"
          variant="outline"
          className="max-sm:grow"
          onClick={onKeepSeparate}
          disabled={isKeeping}
        >
          {isKeeping ? <ButtonSpinner className="mr-2" /> : null}
          Keep them separate
        </Button>
        <Button
          type="button"
          className="max-sm:grow"
          onClick={onReview}
          disabled={isKeeping}
        >
          Review and merge
        </Button>
      </div>
    </Card>
  );
}
