"use client";

import { useDialogApiError } from "@/hooks/useDialogApiError";
import { FormApiError } from "@/components/ui/form-api-error";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  tripFormSchema,
  TripFormInput,
  emptyTripPart,
  normalizeTripParts,
} from "@/lib/validations/trip";
import { tripsAPI, Trip } from "@/lib/api/trips";
import { linksFromForm, linksToForm } from "@/lib/validations/links";
import { getApiDuplicateError, getApiErrorMessage } from "@/lib/api/error";
import { dialogFormSubmit } from "@/lib/dialog-form";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { DialogSubmitButton } from "@/components/ui/dialog-submit-button";
import { CustomPropertiesField } from "@/components/ui/custom-properties-field";
import { customPropertiesUpdate } from "@/lib/custom-properties";
import { LinksFormField } from "@/components/ui/links-field";
import {
  TripPartsField,
  tripPartErrors,
} from "@/components/trips/trip-parts-field";
import { LocationsMap } from "@/components/map/locations-map-lazy";
import { PeopleMultiSelect } from "@/components/people/people-multi-select";
import { useEffectOnChange } from "@/hooks/useEffectOnChange";
import { tripSpan } from "@/lib/trip-parts";

interface TripDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Pass an existing trip to edit it; omit to create a new one.
  trip?: Trip | null;
  // Called with the created/updated trip so the caller can refresh whatever
  // list it's showing - and, in the dive form, select it straight away.
  onSaved: (trip: Trip) => void;
}

// The one create/edit form for a trip, used by the trips list and detail pages,
// the header's quick-create menu and the dive form's trip picker. A trip is a
// name, a list of parts and some notes, so a dialog beats navigating away from
// wherever the diver was - which matters most in the dive form, where a page
// would mean abandoning a half-filled dive.
export function TripDialog({
  open,
  onOpenChange,
  trip,
  onSaved,
}: TripDialogProps) {
  const [apiError, setApiError, handleOpenChange] = useDialogApiError(
    open,
    onOpenChange,
  );
  const isEdit = !!trip;

  const form = useForm<TripFormInput>({
    resolver: zodResolver(tripFormSchema),
    defaultValues: {
      name: "",
      parts: [],
      people: [],
      links: [],
      notes: "",
      custom_properties: [],
    },
  });

  // `useWatch` rather than `form.watch()`: the map below the field is the only
  // thing that re-renders when a place is picked or a row dragged, and `watch()`
  // would re-render the whole dialog - every keystroke in the notes field
  // included.
  const parts = useWatch({ control: form.control, name: "parts" });
  // The people picker ranks by last use on a dive at or before the trip's first
  // dated day - parts sit in drag order and may carry no dates at all.
  const until = tripSpan(parts).start;

  // A part need not have a place at all, and a place typed in by hand has no
  // position, so only the geocoded ones reach the map - the rows themselves are
  // what account for the rest.
  const mappedLocations = (parts ?? [])
    .map((part) => part.location)
    .filter(
      (location): location is NonNullable<typeof location> =>
        location != null &&
        location.latitude != null &&
        location.longitude != null,
    );

  // Reload the form whenever the dialog is opened, so it shows the trip being
  // edited (or a clean slate) rather than whatever the previous invocation left
  // behind.
  const { reset, setError, setFocus } = form;
  useEffectOnChange(() => {
    if (!open) return;
    reset({
      name: trip?.name ?? "",
      // "" rather than `undefined` for a date a part does not carry: that is the
      // live "cleared" sentinel react-hook-form needs, and `normalizeTripParts`
      // is what turns it back into an absent member (DECISIONS.md).
      //
      // A new trip opens with one empty part to fill in rather than a button.
      parts: trip
        ? trip.parts.map((part) => ({
            location: part.location ?? null,
            start_date: part.start_date ?? "",
            end_date: part.end_date ?? "",
            // Named, like every member: the save sends each part whole, so one
            // left out here is an accommodation cleared by an edit that never
            // touched it.
            accommodation_uuid: part.accommodation_uuid ?? null,
          }))
        : [emptyTripPart()],
      people: trip?.people ?? [],
      links: linksToForm(trip?.links),
      notes: trip?.notes ?? "",
      custom_properties: trip?.custom_properties ?? [],
    });
  }, [open, trip, reset]);

  const onSubmit = async (data: TripFormInput) => {
    setApiError(null);
    try {
      // Parts are always sent, never omitted: the form shows the whole list and
      // the API replaces it wholesale, so an unchanged list costs a re-insert
      // while a missing key would make "remove them all" impossible to express.
      const parts = normalizeTripParts(data.parts);
      // Sent on every save for the same reason: the API replaces the list.
      const people = data.people ?? [];
      const custom_properties = customPropertiesUpdate(
        trip?.custom_properties,
        data.custom_properties,
      );
      const links = linksFromForm(data.links ?? []);

      if (trip) {
        // The API answers a PATCH with just a status message, so the updated
        // trip is assembled here for the caller.
        await tripsAPI.updateTrip(trip.uuid, {
          name: data.name.trim(),
          parts,
          people,
          links,
          notes: data.notes,
          custom_properties,
        });
        onSaved({
          ...trip,
          name: data.name.trim(),
          parts,
          people,
          links,
          notes: data.notes,
          custom_properties: custom_properties ?? trip.custom_properties,
        });
      } else {
        const created = await tripsAPI.createTrip({
          name: data.name.trim(),
          parts,
          people,
          links,
          notes: data.notes || undefined,
          custom_properties,
        });
        onSaved(created);
      }

      onOpenChange(false);
    } catch (error) {
      // A name already taken is shown on the name, beside what the diver typed.
      const duplicate = getApiDuplicateError(error);
      if (duplicate) {
        setError("name", { message: duplicate });
        setFocus("name");
        return;
      }
      setApiError(
        getApiErrorMessage(
          error,
          `Failed to ${isEdit ? "update" : "create"} trip. Please try again.`,
        ),
      );
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit Trip" : "New Trip"}</DialogTitle>
        </DialogHeader>

        <Form {...form}>
          {/* `dialogFormSubmit` keeps this submit from bubbling into the dive
              form this dialog can be opened from - see `lib/dialog-form.ts`. */}
          {/* `min-w-0` is load-bearing, and not where the problem looks like it
              is. `DialogContent` is a grid, this form is its item, and a grid
              item's default `min-width: auto` is its min-content - so one
              location row of "Ko Tao, Ko Tao, Ko Pha-ngan District, Surat Thani
              Province, Thailand", held on one line by `truncate`, widened the
              whole dialog to 888px and pushed every other field out past its
              edge. Truncating the row is necessary and does nothing on its own:
              only the grid item can decide it is allowed to be narrower than
              its contents. */}
          <form
            onSubmit={dialogFormSubmit(form.handleSubmit(onSubmit))}
            className="min-w-0 space-y-4"
          >
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Name *</FormLabel>
                  <FormControl
                    render={
                      <Input
                        placeholder="e.g. Red Sea Liveaboard 2024"
                        autoFocus
                        {...field}
                      />
                    }
                  />
                  <FormMessage />
                </FormItem>
              )}
            />

            {/* The dates live on the parts now, so there is no trip-level date
                row above this: a trip's span is the span of what is in here. */}
            <FormField
              control={form.control}
              name="parts"
              render={({ field, fieldState }) => (
                <FormItem>
                  <FormLabel>Parts</FormLabel>
                  {/* No `FormMessage` here, and the field renders the
                      messages instead. A schema error on a part makes
                      `errors.parts` an array with no `message` of its own,
                      which `FormMessage` would print as the word
                      "undefined" - and one line above twenty rows could not
                      say which of them was wrong anyway. */}
                  <FormControl
                    render={
                      <TripPartsField
                        value={field.value ?? []}
                        onChange={field.onChange}
                        errors={tripPartErrors(fieldState.error)}
                      />
                    }
                  />
                </FormItem>
              )}
            />

            {/* Confirmation only, and deliberately below the parts: the diver
                searched for a name, and this answers "yes, that is the place I
                meant" without asking them to do anything with it.

                On screen from the moment the dialog opens, empty world and all,
                like the dive site form's own map. A frame that appeared with
                the first place would shove the Notes field down the dialog
                mid-edit, and an empty one is what makes it obvious the field
                above it is asking for somewhere on a map. */}
            <LocationsMap
              locations={mappedLocations}
              subject="the trip's locations"
              showWhenEmpty
            />

            <FormField
              control={form.control}
              name="people"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>People</FormLabel>
                  {/* No role to start from: who comes on a trip is a buddy, a
                      partner who stays on the boat, a friend who never gets
                      wet - the diver says which, if anything. */}
                  <FormControl
                    render={
                      <PeopleMultiSelect
                        value={field.value ?? []}
                        onChange={field.onChange}
                        defaultRole={null}
                        until={until}
                      />
                    }
                  />
                  <FormMessage />
                </FormItem>
              )}
            />

            <LinksFormField control={form.control} />

            <FormField
              control={form.control}
              name="notes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Notes</FormLabel>
                  <FormControl
                    render={
                      <Textarea
                        placeholder="Any notes about this trip..."
                        className="min-h-[80px]"
                        {...field}
                      />
                    }
                  />
                  <FormMessage />
                </FormItem>
              )}
            />

            <CustomPropertiesField />

            <FormApiError error={apiError} />

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => handleOpenChange(false)}
              >
                Cancel
              </Button>
              <DialogSubmitButton isEdit={isEdit} createLabel="Create trip" />
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
