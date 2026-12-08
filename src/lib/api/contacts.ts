import { apiClient, fetchAllPages, lookupRequest } from "./client";
import { labelOrFallback } from "./labels";
import type {
  MessageResponse,
  PaginatedResponse,
  SearchFilters,
} from "./client";
import type { CustomProperty } from "@/lib/custom-properties";
import type { ExternalId } from "./dive-sites";
import type { WebLink } from "./links";

/**
 * What a contact is to the diver. Mirrors the API's `ContactRole`, value for value
 * and in its order, which is the order the API stores a set in and the order the
 * dialog offers them. Keep in sync with the API.
 *
 * A set rather than a type: a resort is `dive_center` + `accommodation`, a school
 * that sells gear is `school` + `shop`, and there is no `resort` value for exactly
 * that reason. `other` stops a forced lie - an aquarium, a navy school.
 */
export const CONTACT_ROLES = [
  "dive_center",
  "school",
  "shop",
  "accommodation",
  "liveaboard",
  "club",
  "other",
] as const;

export type ContactRole = (typeof CONTACT_ROLES)[number];

/** Display labels for `CONTACT_ROLES`, in the dialog's wording. */
export const CONTACT_ROLE_LABELS: Record<ContactRole, string> = {
  dive_center: "Dive center",
  school: "School",
  shop: "Shop",
  accommodation: "Accommodation",
  liveaboard: "Liveaboard",
  club: "Club",
  other: "Other",
};

/**
 * A role's display name. The API reads its roles back as plain strings, so one
 * this build has never heard of falls back as `labelOrFallback` says.
 */
export function contactRoleLabel(role: string): string {
  return labelOrFallback(CONTACT_ROLE_LABELS, role);
}

/**
 * A postal address. `country` is the one member it cannot go without, in the
 * API as in DiveJSON and UDDF: an address with no country is no anchor.
 */
export interface ContactAddress {
  street?: string | null;
  city?: string | null;
  postcode?: string | null;
  region?: string | null;
  country: string;
}

/**
 * A party the diver dealt with - a dive center, a school, a shop, the place they
 * stayed - kept once and picked from a list wherever a dive, a course, a
 * certification, a gear service or a trip part names it.
 */
export interface Contact {
  // The diver's own key-value pairs, in their order (`lib/custom-properties.ts`).
  // Optional because a response cached before they existed carries none.
  custom_properties?: CustomProperty[];
  uuid: string;
  name: string;
  // Plain strings rather than `ContactRole`: the API reads a stored vocabulary back
  // as the string it is, so a newer value arrives here before this build knows it.
  roles: string[];
  phone?: string | null;
  email?: string | null;
  // In the diver's order. Optional because a response cached before links existed
  // carries none.
  links?: WebLink[];
  address?: ContactAddress | null;
  // Where it is on a map, in decimal degrees: both or neither.
  latitude?: number | null;
  longitude?: number | null;
  // The listing it was saved from, under `openstreetmap`. Optional because an
  // API older than the member sends none.
  external_ids?: ExternalId[];
  notes: string;
  user_uuid: string;
  created_at: string;
}

export interface ContactCreate {
  // Replaces the list whole; omitted, a write leaves it.
  custom_properties?: CustomProperty[];
  name: string;
  // Strings for the reason `Contact.roles` is: an edit sends back a role this build
  // has no checkbox for rather than dropping it. The API validates the set.
  roles?: string[];
  phone?: string | null;
  email?: string | null;
  // Replaces the links whole; omitting it leaves them alone. Never null.
  links?: WebLink[];
  address?: ContactAddress | null;
  latitude?: number | null;
  longitude?: number | null;
  // Replaces the entries whole; never null. Sent only when there is something to
  // say, so an API that takes no such member never receives it.
  external_ids?: ExternalId[];
  notes?: string;
}

/**
 * The `PATCH /contact/{uuid}` body. An explicit `null` clears the phone, the
 * email or the address, and naming `address` or `links` replaces it whole;
 * `latitude` and `longitude` go as a pair, both `null` clearing it and half of
 * one a 422; `name`, `roles`, `links` and `notes` take no null.
 */
export type ContactUpdate = Partial<ContactCreate>;

/** One row of `GET /contacts/lookup`: the name, and the address the picker's hint reads. */
export interface ContactLookupItem {
  uuid: string;
  name: string;
  address?: ContactAddress | null;
}

/**
 * A dive centre, shop or club as OpenStreetMap publishes it, offered after the
 * diver's own contacts. No uuid, being nobody's record: its members are a
 * contact's create body plus the credit, so a contact is made by copying them.
 */
export interface ContactListing {
  name: string;
  roles: string[];
  phone?: string | null;
  email?: string | null;
  links?: WebLink[];
  address?: ContactAddress | null;
  latitude: number;
  longitude: number;
  external_ids?: ExternalId[];
  // `[text](url)`, as `Attribution` takes it.
  attribution: string;
}

/**
 * A page of `GET /contacts/lookup`. `listings` is optional because an API older
 * than it sends none, which reads as offering nothing.
 */
export interface ContactLookupPage extends PaginatedResponse<ContactLookupItem> {
  listings?: ContactListing[];
}

/** The shortest search the lookup answers listings for. */
export const MIN_LISTING_SEARCH_LENGTH = 2;

/**
 * What `lookupContacts` sends besides the page. `position` puts the listings near
 * it first, and goes whole; `listingsOnly` answers the listings alone and needs a
 * search.
 */
export interface ContactLookupQuery {
  search?: string;
  until?: string;
  position?: { latitude: number; longitude: number } | null;
  listingsOnly?: boolean;
}

/**
 * A listing as a contact's create body: every member but the credit, with
 * `extraRoles` joined to its own in the vocabulary's order. An empty member is
 * left off, so an API that takes no `external_ids` never receives one.
 */
export function listingToContactCreate(
  listing: ContactListing,
  extraRoles: readonly string[] = [],
): ContactCreate {
  const roles = [...new Set([...listing.roles, ...extraRoles])];
  return {
    name: listing.name,
    roles: [
      ...CONTACT_ROLES.filter((role) => roles.includes(role)),
      ...roles.filter(
        (role) => !(CONTACT_ROLES as readonly string[]).includes(role),
      ),
    ],
    ...(listing.phone ? { phone: listing.phone } : {}),
    ...(listing.email ? { email: listing.email } : {}),
    ...(listing.links?.length ? { links: listing.links } : {}),
    ...(listing.address ? { address: listing.address } : {}),
    latitude: listing.latitude,
    longitude: listing.longitude,
    ...(listing.external_ids?.length
      ? { external_ids: listing.external_ids }
      : {}),
  };
}

/** Contact CRUD. Every call is scoped to the signed-in user by the API. */
export const contactsAPI = {
  /** Create a contact. Two contacts may share a name. */
  async createContact(data: ContactCreate): Promise<Contact> {
    const response = await apiClient.post<Contact>(`/contact`, data);
    return response.data;
  },

  /**
   * A page of the diver's contacts, by name. `search` narrows server-side to
   * contacts whose name or city contains it, case-insensitively - the API caps
   * `items_per_page` at 100, so this is a page of matches, never the whole set.
   */
  async getContacts(
    page: number = 1,
    items_per_page: number = 10,
    { search }: SearchFilters = {},
  ): Promise<PaginatedResponse<Contact>> {
    const response = await apiClient.get<PaginatedResponse<Contact>>(
      `/contacts`,
      {
        params: {
          page,
          items_per_page,
          ...(search ? { search } : {}),
        },
      },
    );
    return response.data;
  },

  /**
   * A page of the diver's contacts as a picker lists them, the one a dive at or
   * before `until` last named first, then contacts no such dive names, newest
   * first. `search` matches what `getContacts` matches, and finds the listings
   * that follow the last page, in the order the API sends them.
   */
  async lookupContacts(
    page: number,
    items_per_page: number,
    { search, until, position, listingsOnly }: ContactLookupQuery = {},
  ): Promise<ContactLookupPage> {
    const response = await apiClient.get<ContactLookupPage>(
      `/contacts/lookup`,
      {
        params: {
          ...lookupRequest(page, items_per_page, { search, until }).params,
          ...(position
            ? { latitude: position.latitude, longitude: position.longitude }
            : {}),
          ...(listingsOnly ? { listings_only: true } : {}),
        },
      },
    );
    return response.data;
  },

  /** One contact by uuid. */
  async getContact(contactUuid: string): Promise<Contact> {
    const response = await apiClient.get<Contact>(`/contact/${contactUuid}`);
    return response.data;
  },

  /** Update a contact. The API answers with a status message, not the contact. */
  async updateContact(
    contactUuid: string,
    data: ContactUpdate,
  ): Promise<MessageResponse> {
    const response = await apiClient.patch<MessageResponse>(
      `/contact/${contactUuid}`,
      data,
    );
    return response.data;
  },

  /**
   * Delete a contact. Everything that named it - dives, courses, certifications,
   * service records, trip parts - survives with the link gone, so there is no
   * reassign option to pass. A second delete on the same uuid is a 404.
   */
  async deleteContact(contactUuid: string): Promise<MessageResponse> {
    const response = await apiClient.delete<MessageResponse>(
      `/contact/${contactUuid}`,
    );
    return response.data;
  },
};

/**
 * Every contact the diver has, for a surface that names several at once - a
 * diver keeps tens, so this is one request for anyone realistic, where a lookup
 * per uuid would be one per name on screen.
 */
export async function fetchAllContacts(
  signal?: AbortSignal,
): Promise<Contact[]> {
  return fetchAllPages(
    (page, itemsPerPage) => contactsAPI.getContacts(page, itemsPerPage),
    { signal, label: "contacts", keyOf: (contact) => contact.uuid },
  );
}
