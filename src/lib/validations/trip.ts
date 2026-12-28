import { z } from "zod";
import { optionalDateField } from "./fields";
import { customPropertiesField } from "./custom-properties";
import { notesField } from "./notes";
import { requiredName } from "./name";
import { locationSchema } from "./location";
import { personReferenceSchema } from "./person";
import { linksField } from "./links";

// Date fields use a plain "YYYY-MM-DD" string (the native value format of
// `<input type="date">`) rather than the "" placeholder trick used for
// numeric fields elsewhere, but the same rule applies: we keep "" as the
// live "empty" value (never `undefined`) so react-hook-form doesn't fall
// back to re-displaying the field's default value. `normalizeTripParts`
// converts "" to `undefined` right before sending data to the API.

export const MAX_TRIP_PARTS = 20;

// One stretch of a trip. Both halves optional: a transit day is dates with no
// place, and a stop whose timing is not filled in yet is a place with no dates.
//
// The range check is per part rather than per trip, with the issue on the part's
// own `end_date`, so `FormMessage` puts the message under the row that is wrong
// instead of under the first one.
const tripPartSchema = z
  .object({
    location: locationSchema.nullish(),
    start_date: optionalDateField().optional(),
    end_date: optionalDateField().optional(),
    // Where the diver slept during the part - a contact, picked like a course.
    accommodation_uuid: z.string().nullable().optional(),
  })
  .refine(
    (part) =>
      !part.start_date || !part.end_date || part.end_date >= part.start_date,
    {
      message: "End date must be on or after start date",
      path: ["end_date"],
    },
  );

// One part as the form holds it.
export type TripPartFormValue = z.input<typeof tripPartSchema>;

// What "Add a part" appends, and what a new trip opens with.
export function emptyTripPart(): TripPartFormValue {
  return {
    location: null,
    start_date: "",
    end_date: "",
    accommodation_uuid: null,
  };
}

// One schema for both creating and editing a trip: `TripDialog` is the only
// form for either, and it always shows every field, so an update never sends a
// partial object.
export const tripFormSchema = z.object({
  name: requiredName("Trip name", 255),
  // Where the trip went and when, in the order the diver arranged it. The trip
  // itself carries no dates: its span is the span of these.
  parts: z
    .array(tripPartSchema)
    .max(MAX_TRIP_PARTS, `A trip cannot have more than ${MAX_TRIP_PARTS} parts`)
    .optional(),
  // Who came along, in the diver's order.
  people: z.array(personReferenceSchema).optional(),
  links: linksField().optional(),
  notes: notesField().optional(),
  custom_properties: customPropertiesField().optional(),
});

/**
 * Converts each part's "" date placeholders into `undefined` before sending a
 * trip to the API.
 *
 * The placeholder is what a cleared date field holds while editing - see the
 * note at the top of this file - and the API wants the member absent rather than
 * empty. Per part rather than per trip now that the dates live there; a part
 * whose location or accommodation is `undefined` sends `null`, which is how the
 * API reads "this stretch has none" as opposed to "leave it alone".
 *
 * Every member is named: the API replaces the parts wholesale, so one left out
 * here is cleared on every save. A part holding nothing at all is dropped - the
 * one a new trip opens with, left untouched, records nothing.
 */
export function normalizeTripParts(parts?: TripPartFormValue[] | null) {
  return (parts ?? []).filter(hasContent).map((part) => ({
    start_date: part.start_date ? part.start_date : undefined,
    end_date: part.end_date ? part.end_date : undefined,
    location: part.location ?? null,
    accommodation_uuid: part.accommodation_uuid ?? null,
  }));
}

function hasContent(part: TripPartFormValue): boolean {
  return Boolean(
    part.location ||
    part.start_date ||
    part.end_date ||
    part.accommodation_uuid,
  );
}

export type TripFormInput = z.input<typeof tripFormSchema>;
