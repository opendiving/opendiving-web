"use client";

import { ReactNode, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useToast } from "@/components/ui/use-toast";
import { DiveMergeDialog } from "@/components/dives/dive-merge-dialog";
import { DiveMergeSuggestion } from "@/components/dives/dive-merge-suggestion";
import { Dive, DiveMergeCandidates, divesAPI } from "@/lib/api/dives";
import { getApiErrorMessage } from "@/lib/api/error";
import { canMergeDive } from "@/lib/dive-recordings";
import { diveCount } from "@/lib/dive-merge";
import { withReturnTo } from "@/lib/return-to";

interface DiveMergeActionProps {
  dive: Dive;
  // Re-reads the dive after a merge that left this one standing, **and bumps
  // `reloadToken`**. Both halves are the page's to do, because this and
  // `DiveNeighborNav` both describe the dives around this one and go stale on
  // the same event, and there is no reason for each to discover it separately.
  onMerged: () => void | Promise<void>;
  // The page's reload signal, shared with `DiveNeighborNav` - see that
  // component's prop for why the dive's uuid cannot carry it.
  reloadToken?: number;
  // Renders the page around the two things this hands out: the opener, for a
  // menu item - the menu unmounts on close, so the state and the dialog stay
  // here - `null` while there is nothing to merge with; and the suggestion,
  // for below the hero, `null` while there is none.
  children: (merge: {
    openMerge: (() => void) | null;
    suggestion: ReactNode;
  }) => ReactNode;
}

/**
 * Merge this dive with the dives a computer logged apart from it, and suggest
 * it where they are likely one dive.
 *
 * **The list is the API's answer, whole.** Which dives are offered, the surface
 * time between them and which are likely the same dive come from
 * `GET /dive/{uuid}/merge-candidates`, read once for the menu item and the
 * suggestion both; the page measures nothing itself, so the rule has one home.
 *
 * Which dive survives is the server's answer too: the earliest of those merged.
 * The dialog's first checked row is a forecast, and this follows whichever dive
 * comes back rather than assuming it.
 *
 * Asks nothing for a dive with no recording. The API refuses to merge a
 * hand-entered dive and lists none for one, so there is no question to ask.
 */
export function DiveMergeAction({
  dive,
  onMerged,
  reloadToken = 0,
  children,
}: DiveMergeActionProps) {
  const router = useRouter();
  // The dive a merge keeps leads back where the one on screen did.
  const from = useSearchParams()?.get("from") ?? null;
  const { toast } = useToast();
  const [isOpen, setIsOpen] = useState(false);
  const [isMerging, setIsMerging] = useState(false);
  const [isKeeping, setIsKeeping] = useState(false);
  // Keyed by the uuid they were fetched for, the same shape `DiveNeighborNav`
  // uses: this component survives a step of the pager, and plain state would
  // spend that render offering the previous dive's list.
  const [loaded, setLoaded] = useState<{
    diveUuid: string;
    candidates: DiveMergeCandidates;
  } | null>(null);
  const diveUuid = dive.uuid;
  const mergeable = canMergeDive(dive);

  useEffect(() => {
    if (!mergeable) return;
    let cancelled = false;

    const load = async () => {
      try {
        const candidates = await divesAPI.getDiveMergeCandidates(diveUuid);
        if (cancelled) return;
        setLoaded({ diveUuid, candidates });
      } catch (error) {
        // Silent: no Merge in the menu and no suggestion. This is a shortcut
        // for an occasional repair, not part of the dive the diver came to read.
        console.error("Failed to load the dives to merge with:", error);
      }
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [diveUuid, mergeable, reloadToken]);

  const candidates =
    mergeable && loaded?.diveUuid === diveUuid ? loaded.candidates : null;
  const rows = candidates?.dives ?? [];
  const offered =
    candidates != null &&
    rows.length >= 2 &&
    rows.some((row) => row.uuid === diveUuid);

  const openMerge = () => setIsOpen(true);

  const handleKeepSeparate = async () => {
    try {
      setIsKeeping(true);
      const answer = await divesAPI.keepDivesSeparate(diveUuid);
      setLoaded({ diveUuid, candidates: answer });
      toast({
        title: "Kept separate",
        description: "These dives will not be suggested for merging again.",
      });
    } catch (error) {
      console.error("Failed to keep dives separate:", error);
      toast({
        title: "Error",
        description: getApiErrorMessage(
          error,
          "Failed to keep these dives separate. Please try again.",
        ),
        variant: "destructive",
      });
    } finally {
      setIsKeeping(false);
    }
  };

  const handleMerge = async (diveUuids: string[]) => {
    try {
      setIsMerging(true);
      const result = await divesAPI.mergeDives(diveUuids);
      setIsOpen(false);

      toast({
        // The answer's counts, not the request's: it is the fact.
        title: `${diveCount(result.removed_dive_uuids.length + 1)} merged`,
        description: `They are now dive #${result.dive.dive_number}.`,
      });

      // The survivor is the earliest dive, which is often *another* one - and
      // the dives merged away are deleted and their uuids no longer resolve, so
      // staying here would be a 404 on the next reload.
      if (result.dive.uuid === diveUuid) {
        // Cleared before the page's `onMerged` bumps `reloadToken` and the
        // effect refetches, so the offer goes away for the one round trip
        // rather than offering a list that is now wrong. The same
        // dead-until-known stance `DiveNeighborNav` takes, and for the same
        // reason: a control pointing somewhere that no longer exists is worse
        // than a control that is briefly absent.
        setLoaded(null);
        await onMerged();
      } else {
        router.push(withReturnTo(`/dives/${result.dive.uuid}`, from));
      }
    } catch (error) {
      console.error("Failed to merge dives:", error);
      toast({
        title: "Error",
        description: getApiErrorMessage(
          error,
          "Failed to merge these dives. Please try again.",
        ),
        variant: "destructive",
      });
    } finally {
      setIsMerging(false);
    }
  };

  // One shape whether or not there is anything to offer: the page renders
  // inside `children`, and a different tree around it once the list lands
  // would remount the whole dive page.
  return (
    <>
      {children({
        openMerge: offered ? openMerge : null,
        suggestion:
          offered && candidates.merge_suggested ? (
            <DiveMergeSuggestion
              rows={rows}
              isKeeping={isKeeping}
              onReview={openMerge}
              onKeepSeparate={handleKeepSeparate}
            />
          ) : null,
      })}

      {offered && (
        <DiveMergeDialog
          open={isOpen}
          onOpenChange={setIsOpen}
          rows={rows}
          diveUuid={diveUuid}
          isMerging={isMerging}
          onMerge={handleMerge}
        />
      )}
    </>
  );
}
