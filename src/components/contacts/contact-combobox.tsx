"use client";

import { useCallback, useRef, useState } from "react";
import {
  ComboboxItem,
  ComboboxSearchResult,
  CreatableCombobox,
} from "@/components/ui/creatable-combobox";
import type { FormControlA11yProps } from "@/components/ui/form";
import {
  contactsAPI,
  listingToContactCreate,
  type Contact,
  type ContactListing,
  type ContactLookupItem,
  type ContactRole,
} from "@/lib/api/contacts";
import { getApiErrorMessage } from "@/lib/api/error";
import { formatContactPlace } from "@/lib/contact";
import type { GeoPoint } from "@/lib/geo-distance";
import { ContactDialog } from "@/components/contacts/contact-dialog";
import { listingCredits, listingRow } from "@/components/contacts/listing-rows";
import { readEach, useLookupLabels } from "@/hooks/useLookupLabels";

// How many contacts the dropdown asks for at a time. Enough to scroll through
// before typing, far short of the API's 100 cap.
const CONTACTS_PER_SEARCH = 25;

// One read per contact: the contact lookup cannot be narrowed to uuids.
const readContacts = readEach((uuid: string) => contactsAPI.getContact(uuid));

export interface ContactComboboxProps extends FormControlA11yProps {
  value?: string | null;
  // `null`, not `undefined`, for "no contact", for the reason `TripCombobox`
  // gives: an edit form skips `undefined` fields when it builds its PATCH, so a
  // cleared picker has to be a value the diver chose or the link survives the save.
  onChange: (contactId: string | null) => void;
  // The date of the record being edited - see `TripCombobox.until`.
  until?: string;
  // Contacts listed ahead of the lookup's rows, in this order - the dive form's
  // course's contact. Each is read by uuid, and shown while its name contains
  // the query.
  pinnedUuids?: readonly string[];
  // What a contact made from here starts as - see `ContactDialog.initialRoles`.
  // The list itself is never filtered by role: a dive center that also has rooms
  // is still the one the diver slept at.
  initialRoles?: readonly ContactRole[];
  // Where the record being edited is, when its form already holds a position -
  // the dive's first site, a trip part's place. The listings near it come first.
  position?: GeoPoint | null;
  // The host's own words for what it picks - a dive form says "dive center", a
  // trip part "accommodation" - while the record behind them is a contact.
  placeholder?: string;
  addNewLabel?: string;
  disabled?: boolean;
}

// Picks (or creates) one of the diver's contacts. The dropdown searches the
// contact lookup server-side, over name and city, rather than fetching every
// contact.
//
// No inline create-on-Enter: a name-only contact would be filed with no role, so
// "Add..." opens the dialog instead, carrying the typed name and the host's role.
export function ContactCombobox({
  value,
  onChange,
  until,
  pinnedUuids,
  initialRoles,
  position,
  placeholder = "Select a contact...",
  addNewLabel = "Add contact...",
  disabled,
  ...slotProps
}: ContactComboboxProps) {
  const [showNewDialog, setShowNewDialog] = useState(false);
  // What the field held when "Add..." was pressed, frozen for the dialog: the
  // field's own text moves on as it loses focus, and a dialog seeded from a live
  // value would reset itself under the diver's typing.
  const [newName, setNewName] = useState("");
  const textRef = useRef("");
  const trackText = useCallback((text: string) => {
    textRef.current = text;
  }, []);
  // A read for a `value` that arrived from the form, and for each pin.
  const { records: contacts, remember } = useLookupLabels<ContactLookupItem>(
    readContacts,
    [value, ...(pinnedUuids ?? [])],
  );
  const pinnedKey = (pinnedUuids ?? []).join(",");
  // What each listing row would make, by row id: the combobox hands back a row.
  const listingsRef = useRef<Map<string, ContactListing>>(new Map());
  // Destructured so a host building the point inline does not rebuild the search.
  const latitude = position?.latitude;
  const longitude = position?.longitude;

  const searchContacts = useCallback(
    async (query: string): Promise<ComboboxSearchResult> => {
      const response = await contactsAPI.lookupContacts(
        1,
        CONTACTS_PER_SEARCH,
        {
          search: query,
          until,
          position:
            latitude !== undefined && longitude !== undefined
              ? { latitude, longitude }
              : null,
        },
      );
      const listings = response.listings ?? [];
      const listingRows = listings.map((listing) => {
        const row = listingRow(listing);
        listingsRef.current.set(row.id, listing);
        return row;
      });
      remember(...response.data);
      // The pins whose name holds the query go first; a pin the lookup found by
      // its city alone stays where the lookup put it.
      const needle = query.trim().toLowerCase();
      const pinned = [...new Set(pinnedKey ? pinnedKey.split(",") : [])]
        .map((uuid) => contacts[uuid])
        .filter(
          (contact): contact is ContactLookupItem =>
            !!contact && contact.name.toLowerCase().includes(needle),
        );
      const shown = new Set(pinned.map((contact) => contact.uuid));
      return {
        // Where the contact is as the hint, as a dive site's location is in
        // its picker: what tells two branches of one shop apart.
        items: [
          ...[
            ...pinned,
            ...response.data.filter((contact) => !shown.has(contact.uuid)),
          ].map((contact) => ({
            id: contact.uuid,
            name: contact.name,
            hint: formatContactPlace(contact.address),
          })),
          // After the diver's own, in the API's order: it ranks them.
          ...listingRows,
        ],
        hasMore: response.has_more,
        credits: listingCredits(listings),
      };
    },
    [remember, until, pinnedKey, contacts, latitude, longitude],
  );

  const handleCreated = (created: Contact) => {
    remember(created);
    onChange(created.uuid);
  };

  // A picked listing is the diver's contact at once, with no form and no look at
  // the contacts they have: one of the same name stays as it is. The host's role
  // goes with the listing's, being what the diver was picking for.
  const createFromListing = async (row: ComboboxItem) => {
    const listing = listingsRef.current.get(row.id);
    if (!listing) return { refusal: "That listing is no longer offered." };
    try {
      const created = await contactsAPI.createContact(
        listingToContactCreate(listing, initialRoles),
      );
      remember(created);
      return { id: created.uuid, name: created.name };
    } catch (error) {
      return {
        refusal: getApiErrorMessage(
          error,
          "Couldn't add that listing to your contacts. Please try again.",
        ),
      };
    }
  };

  const selected = value ? contacts[value] : undefined;

  return (
    <>
      <CreatableCombobox
        {...slotProps}
        onSearch={searchContacts}
        value={value ?? undefined}
        selectedItem={
          value && selected ? { id: value, name: selected.name } : undefined
        }
        onChange={(contactId) => onChange(contactId ?? null)}
        onPickOnly={createFromListing}
        onTextChange={trackText}
        disabled={disabled}
        placeholder={placeholder}
        noItemsLabel="No contacts yet."
        noMatchesLabel="No contacts match."
        addNewLabel={addNewLabel}
        onAddNew={() => {
          // The field's text is a name only when the diver typed it; the label
          // of the contact already picked is not one to file again.
          const text = textRef.current.trim();
          setNewName(text && text !== selected?.name ? text : "");
          setShowNewDialog(true);
        }}
      />

      {/* Its own mount, as the other pickers keep theirs: the created contact has
          to come back here to be selected. Inside the certification dialog's
          course dialog that is a third dialog deep - see DECISIONS.md. */}
      <ContactDialog
        open={showNewDialog}
        onOpenChange={setShowNewDialog}
        onSaved={handleCreated}
        initialName={newName}
        initialRoles={initialRoles}
        position={position}
      />
    </>
  );
}
