"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuthGuard } from "@/hooks/useAuthGuard";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { useResource } from "@/hooks/useResource";
import { useDeleteResource } from "@/hooks/useDeleteResource";
import { useReturnTo, useWithReturnTo } from "@/hooks/useReturnTo";
import { divesAPI, Dive } from "@/lib/api/dives";
import { tripsAPI, Trip } from "@/lib/api/trips";
import { coursesAPI, Course } from "@/lib/api/courses";
import { contactsAPI, Contact } from "@/lib/api/contacts";
import { usePeopleByUuid } from "@/hooks/usePeopleByUuid";
import { DELETE_DIVE_CONFIRMATION } from "@/lib/dive-recordings";
import { DiveNeighborNav } from "@/components/dives/dive-neighbor-nav";
import { DiveMergeAction } from "@/components/dives/dive-merge-action";
import { diveTitleText } from "@/components/dives/dive-title";
import { DiveDetailProvider } from "@/components/dives/dive-detail-context";
import { DiveHero } from "@/components/dives/dive-hero";
import { DiveInfoDialog } from "@/components/dives/dive-info-dialog";
import { DiveIcon } from "@/components/logo";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  HERO_BODY,
  HERO_CONTROL,
  MapHeroPageSkeleton,
  PAGE_COLUMN,
} from "@/components/ui/map-hero";
import { NotFoundState } from "@/components/ui/not-found-state";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import {
  DeleteMenuItem,
  ItemActionsMenu,
} from "@/components/ui/item-actions-menu";
import { Edit, Merge } from "lucide-react";
import Link from "next/link";
import { PageSpinner } from "@/components/ui/page-spinner";

/**
 * The dive detail page's frame: it fetches the dive, and renders the header and
 * the delete flow around whatever the page below draws with it.
 *
 * **A layout, and specifically one in a route group above `[id]`, because that is
 * the only position in the tree that survives a step of the prev/next pager.** The
 * App Router keys a dynamic segment on its param value, so everything under
 * `dives/[id]` - the page included - is torn down and rebuilt when the uuid
 * changes. Two things the page does depend on surviving it: it keeps the
 * outgoing dive on screen under `opacity-50` while the next one loads (a
 * re-mount has no dive and draws the page's skeleton instead), and the pager's
 * single `<a>` holds the keyboard focus across the step (a re-mount takes its
 * node with the page, dropping focus to `<body>`). `dives/(detail)/` is outside
 * the dynamic segment, so this component is re-rendered rather than re-mounted.
 * See "`dives/(detail)/layout.tsx` owns the dive fetch, so a step keeps the page
 * mounted" in DECISIONS.md.
 *
 * The group is what keeps `/dives`, `/dives/new` and `/dives/[id]/edit` out of
 * it: it holds only this page, and adds nothing to any URL.
 */
export default function DiveDetailLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const { user, isAuthenticated, isLoading: isAuthLoading } = useAuthGuard();
  const back = useReturnTo({ href: "/dives", label: "Back to dives" });
  const withReturnTo = useWithReturnTo();
  // Each stored with the uuid it was looked up for, and read back only while
  // the dive on screen still names that uuid - the same shape, and for the same
  // reason, as `DiveNeighborNav`'s neighbours. This state now outlives a step, so
  // held plainly it would spend the second round trip after a boundary-crossing
  // step showing the *previous* dive's trip beside the new dive's everything
  // else, as a live link to it, with `isLoadingDive` already false and nothing
  // dimmed to say so. Keyed on the record rather than on the dive, so stepping
  // *within* a trip - a diver reading one front to back - keeps the row it
  // already has instead of blanking it and drawing it again. What that buys is
  // the row, not the request: the lookups share one effect, so a step that
  // changes the course but not the trip re-fetches the trip as well. Harmless,
  // since the key still matches and nothing blanks - but it is the reason not
  // to read this as a cache.
  // Bumped when something changes which dives are adjacent to this one without
  // changing which dive is on screen. A merge this dive survived is the only
  // such event today, and it is invisible to the pager and the merge action on
  // their own: the uuid is the same string afterwards, so neither effect
  // re-runs, and both would go on offering the dives that were just absorbed -
  // soft-deleted, and a 404 the moment either is clicked.
  //
  // Owned here rather than in each component because both describe the dives
  // around this one and go stale on the same event, which only the page sees.
  const [neighborsToken, setNeighborsToken] = useState(0);
  const [links, setLinks] = useState<{
    tripUuid?: string;
    trip: Trip | null;
    courseUuid?: string;
    course: Course | null;
    contactUuid?: string | null;
    contact: Contact | null;
  } | null>(null);

  const {
    resource: dive,
    isLoading: isLoadingDive,
    // Re-reads the dive after something on the page changes it - deleting a
    // file or a recording, promoting one to primary, or a merge that left this
    // dive standing. It leaves `isLoadingDive` alone, so the cards that changed
    // swap instead of the whole page blanking into a spinner.
    refetch: refreshDive,
  } = useResource<Dive>(divesAPI.getDive, {
    enabled: !!user,
    errorMessage: "Failed to load dive details. Please try again.",
    redirectTo: "/dives",
  });
  useDocumentTitle(
    dive ? diveTitleText(dive.dive_number, dive.dive_sites) : undefined,
    "Dives",
  );

  const del = useDeleteResource(divesAPI.deleteDive, {
    confirmMessage: DELETE_DIVE_CONFIRMATION,
    successMessage: "Dive deleted successfully.",
    errorMessage: "Failed to delete dive. Please try again.",
    onDeleted: () => router.push(back.href),
  });
  const isDeleting = del.deletingId !== null;

  // Once the dive has loaded, resolve the records it stores by uuid alone - its
  // trip, its training course and its contact. (Its dive site(s) come embedded
  // on the dive already.) Failures here are non-fatal: the dive page still
  // works, it just won't show that card or link.
  //
  // One effect running the lookups concurrently rather than one effect each or a
  // chain of awaits: they are independent, and a dive with all three would
  // otherwise pay for them in series.
  //
  // Up here with the dive rather than in the page, for the same reason the fetch
  // is: held in the page, a step would reset both to null while the outgoing
  // dive is still on screen, and the sidebar would blank the two rows it fills
  // from them under a card grid that is otherwise intact.
  const tripUuid = user ? (dive?.trip_uuid ?? undefined) : undefined;
  const courseUuid = user ? dive?.course_uuid : undefined;
  const contactUuid = user ? dive?.contact_uuid : undefined;

  useEffect(() => {
    let cancelled = false;

    const fetchLinks = async () => {
      const [tripData, courseData, contactData] = await Promise.all([
        tripUuid
          ? tripsAPI.getTrip(tripUuid).catch((error) => {
              console.error("Failed to fetch trip:", error);
              return null;
            })
          : null,
        courseUuid
          ? coursesAPI.getCourse(courseUuid).catch((error) => {
              console.error("Failed to fetch course:", error);
              return null;
            })
          : null,
        contactUuid
          ? contactsAPI.getContact(contactUuid).catch((error) => {
              console.error("Failed to fetch contact:", error);
              return null;
            })
          : null,
      ]);

      if (cancelled) return;
      setLinks({
        tripUuid,
        trip: tripData,
        courseUuid,
        course: courseData,
        contactUuid,
        contact: contactData,
      });
    };

    fetchLinks();

    return () => {
      cancelled = true;
    };
  }, [tripUuid, courseUuid, contactUuid]);

  // The names behind the dive's people, one read per person. Keyed on uuids
  // rather than on the dive, so a step to a dive with the same buddy asks for
  // nothing, and one with a new person reads only them.
  const people = usePeopleByUuid(
    user ? (dive?.people ?? []).map((reference) => reference.person_uuid) : [],
  );

  // Null while a lookup for *this* dive's trip, course or contact is still in
  // flight - the row is missing for a round trip rather than describing the dive
  // before it, which is the same trade the dead-until-known arrows make.
  const trip = links && links.tripUuid === tripUuid ? links.trip : null;
  const course = links && links.courseUuid === courseUuid ? links.course : null;
  const contact =
    links && links.contactUuid === contactUuid ? links.contact : null;

  if (isAuthLoading) {
    return <PageSpinner variant="inset" />;
  }

  if (!isAuthenticated) {
    return null; // Will redirect to signin
  }

  // Only the *first* load stands the page in. Stepping to a neighbouring dive
  // with the header's pager is a same-route id change, which flips
  // `isLoadingDive` again while `useResource` still holds the dive being left -
  // and this component staying mounted across the step is what makes that hold
  // worth anything.
  if (isLoadingDive && !dive) {
    return (
      <MapHeroPageSkeleton
        backHref={back.href}
        backLabel={back.label}
        icon={DiveIcon}
      />
    );
  }

  if (!dive) {
    return (
      <div className={PAGE_COLUMN}>
        <NotFoundState
          message="Dive not found."
          backHref={back.href}
          backLabel={back.label}
        />
      </div>
    );
  }

  return (
    <div aria-busy={isLoadingDive}>
      <DiveMergeAction
        dive={dive}
        reloadToken={neighborsToken}
        onMerged={() => {
          refreshDive();
          setNeighborsToken((count) => count + 1);
        }}
      >
        {({ openMerge, suggestion }) => (
          <>
            <DiveHero
              dive={dive}
              back={back}
              // The pager where a trip's and a site's Log a dive is, and Edit
              // with the rest under the menu - see "The adjacent-dive pager"
              // in DECISIONS.md.
              actions={
                <>
                  <DiveNeighborNav
                    diveUuid={dive.uuid}
                    reloadToken={neighborsToken}
                    className={HERO_CONTROL}
                  />
                  <DiveInfoDialog dive={dive} />
                  <ItemActionsMenu
                    variant="ghost"
                    size="sm"
                    className={HERO_CONTROL}
                  >
                    <DropdownMenuItem
                      render={
                        <Link href={withReturnTo(`/dives/${dive.uuid}/edit`)} />
                      }
                    >
                      <Edit className="h-4 w-4 mr-2" />
                      Edit
                    </DropdownMenuItem>
                    {/* Absent on a hand-logged dive, or one with no other dive
                        close enough in time to be a piece of it. */}
                    {openMerge && (
                      <DropdownMenuItem onClick={openMerge}>
                        <Merge className="h-4 w-4 mr-2" />
                        Merge
                      </DropdownMenuItem>
                    )}
                    <DeleteMenuItem
                      onSelect={() => del.requestDelete(dive.uuid)}
                      disabled={isDeleting}
                    />
                  </ItemActionsMenu>
                </>
              }
            />

            <div className={HERO_BODY}>
              {suggestion}
              <DiveDetailProvider
                value={{
                  dive,
                  isLoading: isLoadingDive,
                  trip,
                  course,
                  contact,
                  people,
                  refreshDive,
                }}
              >
                {children}
              </DiveDetailProvider>
            </div>
          </>
        )}
      </DiveMergeAction>

      <ConfirmDialog
        open={del.pendingId !== null}
        onOpenChange={(open) => !open && del.cancelDelete()}
        title="Delete dive"
        description={del.confirmMessage}
        confirmText="Delete"
        isLoading={isDeleting}
        onConfirm={del.confirmDelete}
      />
    </div>
  );
}
