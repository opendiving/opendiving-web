import { z } from "zod";
import { maxLength } from "./fields";
import { customPropertiesField } from "./custom-properties";
import { notesField } from "./notes";
import { requiredName } from "./name";
import { linksField } from "./links";
import { CYLINDER_MATERIALS, GEAR_TYPES } from "@/lib/api/gear";
import { MAX_PRESSURE_BAR, PRESSURE_CEILING_CLAUSE } from "./dive";

export const gearItemSchema = z.object({
  name: requiredName("Gear name", 255),
  brand: maxLength("Brand", 255).optional(),
  // Optional: gear logged before types existed has none, and forcing a diver to
  // categorize a one-off piece of kit before saving it would be friction for no
  // gain. `""` is what the select holds for "no type" while editing.
  type: z.union([z.literal(""), z.enum(GEAR_TYPES)]).optional(),
  links: linksField().optional(),
  notes: notesField().optional(),
  custom_properties: customPropertiesField().optional(),
  rented: z.boolean().optional(),
  // The vessel facts, mirroring `GearItemCreate`'s bounds: a capacity above zero, and
  // a working pressure under the same 350 bar ceiling a dive's cylinder pressures
  // carry, which is a unit check rather than an opinion. `""` is the cleared volume and
  // material, as on a dive's cylinder; the pressure box clears to `null`.
  volume: z
    .union([z.literal(""), z.number().positive("Volume must be positive")])
    .optional(),
  working_pressure: z
    .number()
    .positive("Working pressure must be positive")
    .max(MAX_PRESSURE_BAR, `Working pressure ${PRESSURE_CEILING_CLAUSE}`)
    .nullable()
    .optional(),
  material: z.union([z.literal(""), z.enum(CYLINDER_MATERIALS)]).optional(),
});

export const gearSetSchema = z.object({
  name: requiredName("Set name", 255),
  // Optional default ballast in kg, carried into the dive form when the set is
  // loaded. `min(0)` matches `dive.weight` - zero is a real configuration, and a
  // set that simply doesn't record a weight leaves the dive's own value alone.
  weight: z
    .number()
    .min(0, "Weight must be zero or positive")
    .nullable()
    .optional(),
  gear_item_uuids: z.array(z.string()).default([]),
  custom_properties: customPropertiesField().default([]),
});

export type GearItemInput = z.input<typeof gearItemSchema>;
export type GearSetInput = z.input<typeof gearSetSchema>;
