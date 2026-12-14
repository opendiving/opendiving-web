"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuthGuard } from "@/hooks/useAuthGuard";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { useResource } from "@/hooks/useResource";
import { useDeleteResource } from "@/hooks/useDeleteResource";
import { useReturnTo } from "@/hooks/useReturnTo";
import type { AgencyMembership } from "@/lib/api/checkin-details";
import { peopleAPI, type Person } from "@/lib/api/people";
import { formatLinkAddress } from "@/lib/links";
import { cn } from "@/lib/utils";
import { RecentDivesCard } from "@/components/dives/recent-dives-card";
import { PersonDialog } from "@/components/people/person-dialog";
import { PersonPicture } from "@/components/people/person-picture";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { useToast } from "@/components/ui/use-toast";
import { getApiErrorMessage } from "@/lib/api/error";
import { Button } from "@/components/ui/button";
import {
  DeleteMenuItem,
  ItemActionsMenu,
} from "@/components/ui/item-actions-menu";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  HERO_BODY,
  HERO_CONTROL,
  MapHeroPageSkeleton,
  PAGE_COLUMN,
  PlainHero,
} from "@/components/ui/map-hero";
import { NotFoundState } from "@/components/ui/not-found-state";
import { LinkList } from "@/components/ui/link-list";
import { PageSpinner } from "@/components/ui/page-spinner";
import {
  BadgeCheck,
  Edit,
  FileText,
  Globe,
  Mail,
  Phone,
  Unlink,
  User,
} from "lucide-react";

// An icon set in the subtitle's line, at its text's size, before the value it
// marks; the link never breaks between them. A step lower than a site's facts
// set theirs: drawn to the capitals' height beside a lowercase address, the
// envelope reads as sitting above the line.
const SUBTITLE_LINK = "whitespace-nowrap hover:underline";
const SUBTITLE_ICON = "mr-1 inline-block size-[1em] align-[-0.2em]";

// The agency memberships of the account a person is connected to, read afresh each
// time - the API caches none, and a cut tie or a deleted account stops them at once.
// Keyed by the person it was read for, so a disconnect or another person never
// shows a previous read.
function useConnectedAgencyMemberships(
  person: Person | null,
): AgencyMembership[] {
  const key = person?.username ? person.uuid : null;
  const [read, setRead] = useState<{
    key: string;
    rows: AgencyMembership[];
  } | null>(null);

  useEffect(() => {
    if (!key) return;
    let active = true;
    peopleAPI.getPersonAgencyMemberships(key).then(
      (rows) => active && setRead({ key, rows }),
      // A side card: on a failed read the page shows the person without it.
      (error) => console.error("Failed to load agency memberships:", error),
    );
    return () => {
      active = false;
    };
  }, [key]);

  return key && read?.key === key ? read.rows : [];
}

// One person: what the diver keeps about them, and every dive that names them.
// The dives are the list's `person_uuid` filter, the same rows the People page's
// count counts, so the two always agree.
export function PersonDetailPageContent() {
  const router = useRouter();
  const { user, isAuthenticated, isLoading: isAuthLoading } = useAuthGuard();
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isDisconnectOpen, setIsDisconnectOpen] = useState(false);
  const [isDisconnecting, setIsDisconnecting] = useState(false);
  const { toast } = useToast();
  const back = useReturnTo({ href: "/people", label: "Back to people" });

  const {
    resource: person,
    setResource: setPerson,
    isLoading: isLoadingPerson,
  } = useResource<Person>(peopleAPI.getPerson, {
    enabled: !!user,
    errorMessage: "Failed to load this person. Please try again.",
    redirectTo: "/people",
  });
  useDocumentTitle(person?.name, "People");
  const memberships = useConnectedAgencyMemberships(person);

  const del = useDeleteResource(peopleAPI.deletePerson, {
    // A plain confirm, as on the People page: nothing that names a person is
    // lost with them but the name.
    confirmMessage:
      "Are you sure you want to delete this person? The dives, trips and courses they were on keep everything else, but will no longer name them, and the certifications they signed will name no instructor.",
    successMessage: "Person deleted successfully.",
    errorMessage: "Failed to delete person. Please try again.",
    onDeleted: () => router.push(back.href),
  });
  const isDeleting = del.deletingId !== null;

  const disconnect = async () => {
    if (!person) return;
    setIsDisconnecting(true);
    try {
      setPerson(await peopleAPI.disconnectPerson(person.uuid));
      setIsDisconnectOpen(false);
      toast({ title: `${person.name} is disconnected` });
    } catch (error) {
      console.error("Failed to disconnect this person:", error);
      toast({
        title: "Error",
        description: getApiErrorMessage(
          error,
          "Failed to disconnect this person. Please try again.",
        ),
        variant: "destructive",
      });
    } finally {
      setIsDisconnecting(false);
    }
  };

  if (isAuthLoading) {
    return <PageSpinner variant="inset" />;
  }

  if (!isAuthenticated) {
    return null; // Will redirect to signin
  }

  if (isLoadingPerson) {
    return (
      <MapHeroPageSkeleton
        plain
        figureless
        backHref={back.href}
        backLabel={back.label}
        icon={User}
      />
    );
  }

  if (!person) {
    return (
      <div className={PAGE_COLUMN}>
        <NotFoundState
          message="Person not found."
          backHref={back.href}
          backLabel={back.label}
        />
      </div>
    );
  }

  // The connected account's current username, and its picture in the icon's
  // place; the name is the diver's own for them.
  const subtitle = [
    person.username && `@${person.username}`,
    person.email && (
      <a href={`mailto:${person.email}`} className={SUBTITLE_LINK}>
        <Mail aria-hidden className={SUBTITLE_ICON} />
        {person.email}
      </a>
    ),
    person.phone && (
      <a
        href={`tel:${person.phone.replace(/[^\d+]/g, "")}`}
        className={SUBTITLE_LINK}
      >
        <Phone aria-hidden className={SUBTITLE_ICON} />
        {person.phone}
      </a>
    ),
  ].filter(Boolean);
  const links = person.links ?? [];

  return (
    <div>
      <PlainHero
        backHref={back.href}
        backLabel={back.label}
        icon={User}
        picture={
          person.avatar_sha256 ? (
            <PersonPicture person={person} className="size-full" />
          ) : undefined
        }
        title={person.name}
        subtitle={subtitle}
        figures={[]}
        actions={
          <>
            <Button
              variant="ghost"
              size="sm"
              className={HERO_CONTROL}
              onClick={() => setIsEditOpen(true)}
            >
              <Edit className="h-4 w-4 mr-2" />
              Edit
            </Button>
            <ItemActionsMenu variant="ghost" size="sm" className={HERO_CONTROL}>
              {person.username && (
                <DropdownMenuItem onClick={() => setIsDisconnectOpen(true)}>
                  <Unlink className="h-4 w-4 mr-2" />
                  Disconnect
                </DropdownMenuItem>
              )}
              <DeleteMenuItem
                onSelect={() => del.requestDelete(person.uuid)}
                disabled={isDeleting}
              />
            </ItemActionsMenu>
          </>
        }
      />

      <PersonDialog
        open={isEditOpen}
        onOpenChange={setIsEditOpen}
        person={person}
        onSaved={setPerson}
      />

      <ConfirmDialog
        open={isDisconnectOpen}
        onOpenChange={setIsDisconnectOpen}
        title="Disconnect"
        description={`${person.name} stays in your people, with the dives that name them, but without their account's picture and username. You leave the Added you of that account, which is not told.`}
        confirmText="Disconnect"
        isLoading={isDisconnecting}
        onConfirm={disconnect}
      />

      <ConfirmDialog
        open={del.pendingId !== null}
        onOpenChange={(open) => !open && del.cancelDelete()}
        title="Delete person"
        description={del.confirmMessage}
        confirmText="Delete"
        isLoading={isDeleting}
        onConfirm={del.confirmDelete}
      />

      <div
        className={cn(
          HERO_BODY,
          "grid grid-cols-1 lg:grid-cols-3 gap-6 max-sm:gap-2.5",
        )}
      >
        <div className="lg:col-span-2">
          <RecentDivesCard
            complete
            enabled={!!user}
            personId={person.uuid}
            title="Dives Together"
            description="Every dive that names them"
            viewAllHref={null}
            emptyTitle="No dives with them yet"
            emptyDescription="Add them to a dive's people to see it here."
            newDiveHref="/dives/new"
            newDiveLabel="Log a dive"
          />
        </div>

        {(person.notes || links.length > 0 || memberships.length > 0) && (
          <div className="space-y-6 max-sm:space-y-2.5">
            {memberships.length > 0 && (
              <Card>
                <CardHeader>
                  <CardTitle as="h2" className="flex items-center gap-2">
                    <BadgeCheck className="h-5 w-5" />
                    Agency Memberships
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {/* By position: the account's own order, duplicates and all. */}
                  <ul className="space-y-3">
                    {memberships.map((membership, index) => (
                      <li key={index} className="min-w-0 text-sm">
                        <p className="font-medium">{membership.agency}</p>
                        {membership.number && (
                          <p className="text-muted-foreground">
                            Member number {membership.number}
                          </p>
                        )}
                        {membership.website && (
                          <a
                            href={membership.website}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block truncate hover:underline"
                          >
                            {formatLinkAddress(membership.website)}
                          </a>
                        )}
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            )}
            {links.length > 0 && (
              <Card>
                <CardHeader>
                  <CardTitle as="h2" className="flex items-center gap-2">
                    <Globe className="h-5 w-5" />
                    Links
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <LinkList links={links} />
                </CardContent>
              </Card>
            )}
            {person.notes && (
              <Card>
                <CardHeader>
                  <CardTitle as="h2" className="flex items-center gap-2">
                    <FileText className="h-5 w-5" />
                    Notes
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="whitespace-pre-wrap text-muted-foreground leading-relaxed">
                    {person.notes}
                  </p>
                </CardContent>
              </Card>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
