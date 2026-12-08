import { z } from "zod";
import { maxLength, optionalDateField } from "./fields";
import { customPropertiesField } from "./custom-properties";
import { notesField } from "./notes";
import { requiredName } from "./name";
import { personReferenceSchema } from "./person";
import { linksField } from "./links";
import { CERTIFICATION_AGENCIES } from "@/lib/api/certifications";
import { COURSE_STATUSES } from "@/lib/api/courses";

// One schema for both creating and editing a course: `CourseDialog` is the only
// form for either and always shows every field, so an update never sends a
// partial object. Lengths mirror the API's columns, so an over-long value is
// caught before the round trip rather than as a 422.
export const courseSchema = z
  .object({
    name: requiredName("Course name", 255),
    // `null` is this field's "not set", mirroring the API's own `agency: None`
    // rather than the `""` the text fields use: the picker holds a value or it
    // holds nothing, the way `course_uuid` does on a certification.
    agency: z.enum(CERTIFICATION_AGENCIES).nullable(),
    // Only meaningful alongside `agency: "other"`, which the refine below
    // enforces - the same pairing rule the API applies to both models.
    agency_other: maxLength("Agency name", 64).optional(),
    status: z.enum(COURSE_STATUSES),
    start_date: optionalDateField().optional(),
    end_date: optionalDateField().optional(),
    // A picker, so `null` is "no instructor". Held apart from `people` while the
    // form is open and written back onto it, as the first reference, on save -
    // see `joinCourseInstructor`.
    instructor_uuid: z.string().nullable().optional(),
    instructor_number: maxLength("Instructor number", 64).optional(),
    // A picker, so `null` rather than `""` is "no contact" - the shape
    // `course_uuid` has on a certification.
    contact_uuid: z.string().nullable().optional(),
    // Everyone on the course but the instructor above.
    people: z.array(personReferenceSchema).optional(),
    links: linksField().optional(),
    notes: notesField().optional(),
    custom_properties: customPropertiesField().optional(),
  })
  // Mirrors the API's `validate_agency_pairing`. An object-level refine, unlike a
  // field-level transform, leaves `z.input<>` untouched.
  .refine((data) => data.agency !== "other" || !!data.agency_other?.trim(), {
    message: "Tell us which agency ran this course",
    path: ["agency_other"],
  })
  // The API refuses this outright (`ck_course_date_range` behind a 422), so this
  // is about saying so beside the field rather than after a round trip. Compared
  // as strings, which is exact for "YYYY-MM-DD" and avoids `new Date()` on a
  // date-only value - see DECISIONS.md.
  .refine(
    (data) =>
      !data.start_date || !data.end_date || data.end_date >= data.start_date,
    {
      message: "End date must be on or after start date",
      path: ["end_date"],
    },
  );

export type CourseInput = z.input<typeof courseSchema>;
