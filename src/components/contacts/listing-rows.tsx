import { Badge } from "@/components/ui/badge";
import type { ComboboxItem } from "@/components/ui/creatable-combobox";
import type { ContactListing } from "@/lib/api/contacts";
import { formatContactPlace } from "@/lib/contact";

/** What marks a listing on a menu row, beside the diver's own contacts. */
export const LISTING_LABEL = "Listing";

export function ListingBadge() {
  return (
    <Badge variant="outline" className="font-medium">
      {LISTING_LABEL}
    </Badge>
  );
}

// A listing has no uuid, so its OpenStreetMap entry stands in, and the name and
// position where an API sends none. Prefixed, so no contact's uuid can collide.
export function listingRowId(listing: ContactListing): string {
  const entry = listing.external_ids?.[0];
  return entry
    ? `listing:${entry.registry}:${entry.identifier}`
    : `listing:${listing.latitude},${listing.longitude}:${listing.name}`;
}

/** A listing as a menu row: marked, placed by its town, and taken only by a pick. */
export function listingRow(listing: ContactListing): ComboboxItem {
  return {
    id: listingRowId(listing),
    name: listing.name,
    hint: formatContactPlace(listing.address),
    badge: <ListingBadge />,
    pickOnly: true,
  };
}

/** The listings' credits, each once - every one is OpenStreetMap's today. */
export function listingCredits(listings: readonly ContactListing[]): string[] {
  return [...new Set(listings.map((listing) => listing.attribution))];
}
