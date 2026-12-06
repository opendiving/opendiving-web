"use client";

import { Fragment, useEffect, useId, useState, type Ref } from "react";
import { Attribution } from "@/components/attribution";
import { Input } from "@/components/ui/input";
import type { FormControlA11yProps } from "@/components/ui/form";
import {
  clampActiveIndex,
  nextActiveIndex,
  searchDelayMs,
} from "@/components/ui/creatable-combobox";
import { pickerMenuClassName } from "@/components/ui/picker-sheet";
import {
  ListingBadge,
  listingCredits,
  listingRowId,
} from "@/components/contacts/listing-rows";
import {
  contactsAPI,
  MIN_LISTING_SEARCH_LENGTH,
  type ContactListing,
} from "@/lib/api/contacts";
import { formatContactPlace } from "@/lib/contact";
import type { GeoPoint } from "@/lib/geo-distance";
import { cn } from "@/lib/utils";

// The page size the lookup is asked for. `listings_only` answers no contacts and
// listings are not paged, so any valid size will do.
const CONTACTS_PAGE_SIZE = 1;

export interface ContactNameFieldProps extends FormControlA11yProps {
  value: string;
  onChange: (name: string) => void;
  onBlur?: () => void;
  name?: string;
  ref?: Ref<HTMLInputElement>;
  // Puts the listings near it first.
  position?: GeoPoint | null;
  // A listing picked from the offers. The field never takes one any other way.
  onPickListing: (listing: ContactListing) => void;
  autoFocus?: boolean;
  disabled?: boolean;
}

// The contact form's name: free text, with the listings that match what the diver
// typed offered under it. Only a pick of a row takes one - typing a listing's name
// out in full, Enter on nothing highlighted and leaving the field all keep the
// text as typed, so a name the diver means is always the one saved.
//
// Not `CreatableCombobox`, whose value is a row's id and whose text is reset from
// it: here the text is the value and a row is a suggestion. The form is always a
// dialog, where that control's touch sheet never opens either.
export function ContactNameField({
  value,
  onChange,
  onBlur,
  name,
  ref,
  position,
  onPickListing,
  autoFocus,
  disabled,
  id,
  "aria-describedby": ariaDescribedBy,
  "aria-invalid": ariaInvalid,
}: ContactNameFieldProps) {
  const listId = useId();
  const optionId = (index: number) => `${listId}-option-${index}`;
  // Whether the text is the diver's own typing rather than what the form opened
  // on or a pick wrote: only typed text is a search.
  const [typed, setTyped] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [answer, setAnswer] = useState<{
    query: string;
    listings: ContactListing[];
  }>({ query: "", listings: [] });

  const query = typed ? value.trim() : "";
  const searchable = query.length >= MIN_LISTING_SEARCH_LENGTH;
  const latitude = position?.latitude;
  const longitude = position?.longitude;

  useEffect(() => {
    if (!searchable) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const page = await contactsAPI.lookupContacts(1, CONTACTS_PAGE_SIZE, {
          search: query,
          listingsOnly: true,
          position:
            latitude !== undefined && longitude !== undefined
              ? { latitude, longitude }
              : null,
        });
        if (!cancelled) setAnswer({ query, listings: page.listings ?? [] });
      } catch (error) {
        // An offer is a convenience on a field that works without it.
        console.error("Failed to search listings:", error);
        if (!cancelled) setAnswer({ query, listings: [] });
      }
    }, searchDelayMs(query));
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, searchable, latitude, longitude]);

  // Only an answer to the text in the field is offered.
  const listings = searchable && answer.query === query ? answer.listings : [];
  const shown = isOpen && listings.length > 0;
  const activeOption = clampActiveIndex(activeIndex, listings.length);

  const close = () => {
    setIsOpen(false);
    setActiveIndex(-1);
  };

  const pick = (listing: ContactListing) => {
    close();
    setTyped(false);
    onPickListing(listing);
  };

  return (
    <div className="relative">
      <Input
        ref={ref}
        id={id}
        name={name}
        aria-describedby={ariaDescribedBy}
        aria-invalid={ariaInvalid}
        role="combobox"
        aria-expanded={shown}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={
          shown && activeOption >= 0 ? optionId(activeOption) : undefined
        }
        autoComplete="off"
        autoFocus={autoFocus}
        disabled={disabled}
        placeholder="e.g. Blue Ocean Dive Center"
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
          setTyped(true);
          setIsOpen(true);
          setActiveIndex(-1);
        }}
        onBlur={() => {
          close();
          onBlur?.();
        }}
        onKeyDown={(event) => {
          if (!shown) return;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setActiveIndex((current) =>
              nextActiveIndex(
                clampActiveIndex(current, listings.length),
                event.key === "ArrowDown" ? 1 : -1,
                listings.length,
              ),
            );
          } else if (event.key === "Enter" && activeOption >= 0) {
            // Otherwise Enter submits the form, as it does in any of its fields.
            event.preventDefault();
            pick(listings[activeOption]);
          } else if (event.key === "Escape") {
            // Shuts the offers and leaves the dialog open.
            event.preventDefault();
            event.stopPropagation();
            close();
          }
        }}
      />
      {shown && (
        <div id={listId} role="listbox" className={pickerMenuClassName(false)}>
          {listings.map((listing, index) => (
            <button
              key={listingRowId(listing)}
              type="button"
              id={optionId(index)}
              role="option"
              aria-selected={index === activeOption}
              tabIndex={-1}
              className={cn(
                "w-full text-left px-3 py-2 touch:py-3 text-sm hover:bg-accent hover:text-accent-foreground",
                index === activeOption && "bg-accent text-accent-foreground",
              )}
              // Keeps the field focused, so its blur does not shut the menu
              // before the click lands.
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => pick(listing)}
            >
              {listing.name}
              {formatContactPlace(listing.address) && (
                <span className="text-muted-foreground">
                  , {formatContactPlace(listing.address)}
                </span>
              )}
              <span className="ml-2 inline-flex align-middle">
                <ListingBadge />
              </span>
            </button>
          ))}
          <div
            className="border-t px-3 py-1.5 text-[10px] leading-4 text-muted-foreground"
            onMouseDown={(event) => event.preventDefault()}
          >
            {listingCredits(listings).map((credit, index) => (
              <Fragment key={credit}>
                {index > 0 && " · "}
                <Attribution value={credit} />
              </Fragment>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
