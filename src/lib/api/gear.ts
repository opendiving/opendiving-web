import { announceServiceDueChanged } from "@/lib/service-due";
import { apiClient, fetchAllPages, lookupFetcher } from "./client";
import { labelOrFallback } from "./labels";
import type { MessageResponse, PaginatedResponse } from "./client";
// Type-only, so it erases at compile time - `gear-service.ts` has no import back to
// here, but keeping this one type-only means the pair can never become a real cycle.
import type { GearServiceScheduleSummary } from "./gear-service";
import type { CustomProperty } from "@/lib/custom-properties";
import type { WebLink } from "./links";

/**
 * Broad category a gear item falls into. Mirrors the API's `GearType` enum -
 * a closed vocabulary rather than free text, so the same kind of kit is named
 * the same way across a diver's whole list and the UI can group by it.
 *
 * Declared in the order kit is normally listed rather than alphabetically:
 * `GEAR_TYPES` is what drives the picker's option order, so "Mask, Snorkel,
 * Fins..." reads the way a diver would lay their kit out rather than
 * "BCD, Boots, Camera...". Keep in sync with the API.
 */
export const GEAR_TYPES = [
  "mask",
  "snorkel",
  "fins",
  "wetsuit",
  "drysuit",
  "vest",
  "undergarment",
  "hood",
  "gloves",
  "boots",
  "tech_shorts",
  "bcd",
  "backplate",
  "wing",
  "regulator",
  "rebreather",
  "computer",
  "transmitter",
  "cylinder",
  "light",
  "scooter",
  "smb",
  "mirror",
  "whistle",
  "reel",
  "knife",
  "line_cutter",
  "shears",
  "compass",
  "slate",
  "camera",
  "other",
] as const;

export type GearType = (typeof GEAR_TYPES)[number];

// Display labels. Most are just the capitalized value, but the acronyms and
// multi-word ones (BCD, SMB, "Dive computer", "Line cutter") would read badly
// if derived.
const GEAR_TYPE_LABELS: Record<GearType, string> = {
  mask: "Mask",
  snorkel: "Snorkel",
  fins: "Fins",
  wetsuit: "Wetsuit",
  drysuit: "Drysuit",
  vest: "Vest",
  undergarment: "Undergarment",
  hood: "Hood",
  gloves: "Gloves",
  boots: "Boots",
  tech_shorts: "Tech shorts",
  bcd: "BCD",
  backplate: "Backplate",
  wing: "Wing",
  regulator: "Regulator",
  rebreather: "Rebreather",
  computer: "Dive computer",
  transmitter: "Transmitter",
  cylinder: "Cylinder",
  light: "Light",
  scooter: "Scooter",
  smb: "SMB",
  mirror: "Mirror",
  whistle: "Whistle",
  reel: "Reel",
  knife: "Knife",
  line_cutter: "Line cutter",
  shears: "Shears",
  compass: "Compass",
  slate: "Slate",
  camera: "Camera",
  other: "Other",
};

/** Label for a gear type, or `null` for none; an unknown one as `labelOrFallback` says. */
export function gearTypeLabel(type: string | null | undefined): string | null {
  if (!type) return null;
  return labelOrFallback(GEAR_TYPE_LABELS, type);
}

/**
 * What a cylinder is made of. Mirrors the API's `CylinderMaterial`, UDDF's
 * `tankmaterial` spellings in their order.
 */
export const CYLINDER_MATERIALS = ["steel", "aluminium", "carbon"] as const;

export type CylinderMaterial = (typeof CYLINDER_MATERIALS)[number];

const CYLINDER_MATERIAL_LABELS: Record<CylinderMaterial, string> = {
  steel: "Steel",
  aluminium: "Aluminium",
  carbon: "Carbon",
};

/** A material's label; an unknown one as `labelOrFallback` says. */
export function cylinderMaterialLabel(material: string): string {
  return labelOrFallback(CYLINDER_MATERIAL_LABELS, material);
}

/**
 * The vessel's own facts, recorded once on the gear item rather than on every dive
 * that used it. Allowed on any type and meaningful on a cylinder, which is the only
 * type the dialog shows them for. Every one is `null` when unrecorded.
 */
export interface VesselFacts {
  // Litres of water capacity - a manifolded twinset's combined.
  volume?: number | null;
  // Bar, what the vessel is rated to - never what was in it on a dive.
  working_pressure?: number | null;
  // A stored-vocabulary string on reads, so a value this build lacks still arrives.
  material?: string | null;
}

/**
 * A single piece of diving equipment (regulator, BCD, drysuit, computer, ...).
 */
export interface GearItem extends VesselFacts {
  // The diver's own key-value pairs, in their order (`lib/custom-properties.ts`).
  // Optional because a response cached before they existed carries none.
  custom_properties?: CustomProperty[];
  uuid: string;
  name: string;
  brand?: string | null;
  type?: GearType | null;
  // In the diver's order. Optional because a response cached before links existed
  // carries none.
  links?: WebLink[];
  notes?: string;
  rented: boolean;
  // Archived gear stays on past dives and in sets, but is hidden from the dive
  // form's picker - the non-destructive way to retire gear you no longer use.
  is_archived: boolean;
  archived_at?: string | null;
  // Number of the owner's dives this item was used on, maintained by the API
  // after every dive create/update/delete.
  dive_count: number;
  // Seconds: the summed dive time of those same dives, which an hours-based service
  // rule counts against. Derived by the API alongside `dive_count`.
  dive_time: number;
  // This item's servicing rules, embedded by the API so the gear list can badge
  // "service due" without a request per row. Optional so a client built against an
  // older API (or a cached response predating the field) still type-checks.
  //
  // Carries due dates and thresholds only - status is derived in the browser, see
  // `lib/gear-service.ts`.
  service?: GearServiceScheduleSummary[];
  user_uuid: string;
  created_at: string;
}

/** The summary shape embedded in a `Dive` or a `GearSet`. */
export interface GearItemSummary {
  uuid: string;
  name: string;
  brand?: string | null;
  type?: GearType | null;
  rented: boolean;
  is_archived: boolean;
}

/**
 * A gear item as a dive's cylinder carries it (the API's `GearItemInfo`): the summary
 * plus the vessel facts, so the tank picker and the Tanks card read the vessel off the
 * row they hold rather than fetching it.
 */
export interface GearItemInfo extends GearItemSummary, VesselFacts {}

export interface GearItemCreate {
  // Replaces the list whole; omitted, a write leaves it.
  custom_properties?: CustomProperty[];
  name: string;
  brand?: string;
  type?: GearType;
  // Replaces the links whole; omitting it leaves them alone. Never null.
  links?: WebLink[];
  notes?: string;
  rented?: boolean;
  volume?: number | null;
  working_pressure?: number | null;
  material?: CylinderMaterial | null;
}

export interface GearItemUpdate {
  // Replaces the list whole; omitted, a write leaves it.
  custom_properties?: CustomProperty[];
  name?: string;
  brand?: string | null;
  type?: GearType | null;
  // Replaces the links whole; omitting it leaves them alone. Never null.
  links?: WebLink[];
  notes?: string;
  rented?: boolean;
  is_archived?: boolean;
  // `null` clears each of the three.
  volume?: number | null;
  working_pressure?: number | null;
  material?: CylinderMaterial | null;
}

/**
 * A named, reusable grouping of gear items ("Sidemount", "Tech - trimix", ...).
 * Sets are a form-filling shortcut only: a dive stores the resulting items, never
 * the set, so editing or deleting a set never rewrites logged dives.
 */
export interface GearSet {
  // The diver's own key-value pairs, in their order (`lib/custom-properties.ts`).
  // Optional because a response cached before they existed carries none.
  custom_properties?: CustomProperty[];
  uuid: string;
  name: string;
  // Ballast normally carried with this configuration, in kilograms. Prefills
  // the dive form's `weight` when the set is loaded - the dive keeps its own
  // copy from then on, exactly like the item list.
  weight?: number;
  gear_items: GearItemSummary[];
  user_uuid: string;
  created_at: string;
}

export interface GearSetCreate {
  // Replaces the list whole; omitted, a write leaves it.
  custom_properties?: CustomProperty[];
  name: string;
  weight?: number | null;
  gear_item_uuids: string[];
}

export interface GearSetUpdate {
  // Replaces the list whole; omitted, a write leaves it.
  custom_properties?: CustomProperty[];
  name?: string;
  weight?: number | null;
  gear_item_uuids?: string[];
}

/**
 * One row of `GET /gear-items/lookup`: the members of `GearItemSummary`, which a
 * picker stores for its label and its Rented and Archived badges, and the vessel
 * facts, which the tank picker copies its capacity from.
 */
export type GearItemLookupItem = GearItemInfo;

/** What narrows the gear list. */
export interface GearItemFilters {
  /** Archived items are left out unless this is true. */
  includeArchived?: boolean;
}

/**
 * Gear item and gear set CRUD. Sets are named bundles of items, carrying an optional
 * default weight the dive form pre-fills.
 */
export const gearAPI = {
  /** Create a gear item, owned by the signed-in user. */
  async createGearItem(data: GearItemCreate): Promise<GearItem> {
    const response = await apiClient.post<GearItem>(`/gear-item`, data);
    return response.data;
  },

  /**
   * A page of the user's gear. `include_archived` is always sent, `false`
   * unless the filter says otherwise.
   */
  async getGearItems(
    page: number = 1,
    items_per_page: number = 10,
    { includeArchived = false }: GearItemFilters = {},
  ): Promise<PaginatedResponse<GearItem>> {
    const response = await apiClient.get<PaginatedResponse<GearItem>>(
      `/gear-items`,
      { params: { page, items_per_page, include_archived: includeArchived } },
    );
    return response.data;
  },

  /**
   * A page of the diver's gear as a picker lists it, the item last on a dive at or
   * before `until` first, then items on no such dive, newest first. Archived gear
   * is never listed. `search` matches an item's name *or* brand, case-insensitively.
   */
  lookupGearItems: lookupFetcher<GearItemLookupItem>(`/gear-items/lookup`),

  /** One gear item by uuid. */
  async getGearItem(gearItemUuid: string): Promise<GearItem> {
    const response = await apiClient.get<GearItem>(
      `/gear-item/${gearItemUuid}`,
    );
    return response.data;
  },

  /**
   * Update a gear item. Pass `is_archived` to archive/unarchive it - the API
   * derives the `archived_at` timestamp itself.
   */
  async updateGearItem(
    gearItemUuid: string,
    updateData: GearItemUpdate,
  ): Promise<MessageResponse> {
    const response = await apiClient.patch<MessageResponse>(
      `/gear-item/${gearItemUuid}`,
      updateData,
    );
    announceServiceDueChanged();
    return response.data;
  },

  /**
   * Delete a gear item: it drops off its dives and sets, and its service history
   * goes with it. Archiving is the way to retire kit and keep both.
   */
  async deleteGearItem(gearItemUuid: string): Promise<MessageResponse> {
    const response = await apiClient.delete<MessageResponse>(
      `/gear-item/${gearItemUuid}`,
    );
    announceServiceDueChanged();
    return response.data;
  },

  /** Create a gear set, owned by the signed-in user. */
  async createGearSet(data: GearSetCreate): Promise<GearSet> {
    const response = await apiClient.post<GearSet>(`/gear-set`, data);
    return response.data;
  },

  /** A page of the user's gear sets. */
  async getGearSets(
    page: number = 1,
    items_per_page: number = 10,
  ): Promise<PaginatedResponse<GearSet>> {
    const response = await apiClient.get<PaginatedResponse<GearSet>>(
      `/gear-sets`,
      { params: { page, items_per_page } },
    );
    return response.data;
  },

  /** One gear set by uuid. */
  async getGearSet(gearSetUuid: string): Promise<GearSet> {
    const response = await apiClient.get<GearSet>(`/gear-set/${gearSetUuid}`);
    return response.data;
  },

  /** Update a gear set. Passing `gear_item_uuids` replaces its members wholesale. */
  async updateGearSet(
    gearSetUuid: string,
    updateData: GearSetUpdate,
  ): Promise<MessageResponse> {
    const response = await apiClient.patch<MessageResponse>(
      `/gear-set/${gearSetUuid}`,
      updateData,
    );
    return response.data;
  },

  /** Delete a gear set. Its items, and the dives they were on, are untouched. */
  async deleteGearSet(gearSetUuid: string): Promise<MessageResponse> {
    const response = await apiClient.delete<MessageResponse>(
      `/gear-set/${gearSetUuid}`,
    );
    return response.data;
  },
};

/**
 * Fetches every page of a user's gear sets: the dive form's set switcher is a
 * client-side-filtered dropdown, not a list view, and sets are few enough per user
 * that this stays cheap. The gear *item* picker does not - it searches server-side
 * (see `GearItemMultiSelect`).
 */
export async function fetchAllGearSets(
  signal?: AbortSignal,
): Promise<GearSet[]> {
  return fetchAllPages(
    (page, itemsPerPage) => gearAPI.getGearSets(page, itemsPerPage),
    { signal, label: "gear sets", keyOf: (set) => set.uuid },
  );
}

/**
 * Human-readable label for a gear item, e.g. "Scubapro MK25 EVO" or just "Wing 17L".
 */
export function gearItemLabel(item: {
  name: string;
  brand?: string | null;
}): string {
  return item.brand ? `${item.brand} ${item.name}` : item.name;
}
