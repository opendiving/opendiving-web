"use client";

import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useDialogApiError } from "@/hooks/useDialogApiError";
import { useEffectOnChange } from "@/hooks/useEffectOnChange";
import { FormApiError } from "@/components/ui/form-api-error";
import {
  contactSchema,
  contactAddressFromForm,
  contactAddressToForm,
  EMPTY_CONTACT_ADDRESS,
  type ContactInput,
} from "@/lib/validations/contact";
import { linksFromForm, linksToForm } from "@/lib/validations/links";
import {
  formatCoordinateForForm,
  parseFormCoordinate,
} from "@/lib/validations/coordinates";
import {
  contactsAPI,
  CONTACT_ROLES,
  CONTACT_ROLE_LABELS,
  type Contact,
  type ContactListing,
  type ContactRole,
} from "@/lib/api/contacts";
import type { ExternalId } from "@/lib/api/dive-sites";
import { formatContactAddress } from "@/lib/contact";
import { sameExternalId } from "@/lib/external-ids";
import type { GeoPoint } from "@/lib/geo-distance";
import { getApiErrorMessage } from "@/lib/api/error";
import { dialogFormSubmit } from "@/lib/dialog-form";
import { cn } from "@/lib/utils";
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
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { DialogSubmitButton } from "@/components/ui/dialog-submit-button";
import { CustomPropertiesField } from "@/components/ui/custom-properties-field";
import { customPropertiesUpdate } from "@/lib/custom-properties";
import { LinksFormField } from "@/components/ui/links-field";
import { ContactPositionField } from "@/components/contacts/contact-position-field";
import { ContactNameField } from "@/components/contacts/contact-name-field";
import { ExternalIdsField } from "@/components/sites/external-ids-field";

interface ContactDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Pass an existing contact to edit it; omit to create a new one.
  contact?: Contact | null;
  // Called with the created/updated contact so the caller can refresh whatever
  // list it's showing - and, in the pickers, select it straight away.
  onSaved: (contact: Contact) => void;
  // Prefills the name with whatever was typed into the picker before "Add...".
  initialName?: string;
  // The roles a new contact starts with, from the host it is created on - a
  // course's is a school, a trip part's a place to stay. A suggestion only: the
  // row means what the diver leaves ticked. Ignored when editing.
  initialRoles?: readonly ContactRole[];
  // Where the host's record is, for the name field's listings when the form
  // holds no position of its own.
  position?: GeoPoint | null;
}

function sameEntries(first: ExternalId[], second: ExternalId[]): boolean {
  return (
    first.length === second.length &&
    first.every((entry, index) => sameExternalId(entry, second[index]))
  );
}

// The address's parts in the order a postal address is written, with the label
// each one shows. `street` is the whole first line - number, building, unit - so it
// is labelled for that rather than for the street alone. `country` is last and the
// one an address cannot go without.
const ADDRESS_PARTS = [
  { name: "street", label: "Address" },
  { name: "city", label: "City" },
  { name: "postcode", label: "Postcode" },
  { name: "region", label: "Region" },
  { name: "country", label: "Country" },
] as const;

// The one create/edit form for a contact, used by the contacts page and by every
// picker that names one - the dive, course, certification and service-record
// forms and a trip part's accommodation. A dialog for the reason `CourseDialog`
// is one: the flow that matters is adding a dive center from inside a half-filled
// form, and navigating away would lose it.
export function ContactDialog({
  open,
  onOpenChange,
  contact,
  onSaved,
  initialName,
  initialRoles,
  position,
}: ContactDialogProps) {
  const [apiError, setApiError, handleOpenChange] = useDialogApiError(
    open,
    onOpenChange,
  );
  const isEdit = !!contact;

  const form = useForm<ContactInput>({
    resolver: zodResolver(contactSchema),
    defaultValues: {
      name: "",
      roles: [],
      phone: "",
      email: "",
      links: [],
      address: EMPTY_CONTACT_ADDRESS,
      latitude: "",
      longitude: "",
      notes: "",
      custom_properties: [],
      external_ids: [],
    },
  });

  const address = useWatch({ control: form.control, name: "address" });
  const [formLatitude, formLongitude] = useWatch({
    control: form.control,
    name: ["latitude", "longitude"],
  });
  const ownLatitude = parseFormCoordinate(formLatitude);
  const ownLongitude = parseFormCoordinate(formLongitude);
  // The form's own pin when it has a whole one, as a listing near the contact is
  // the likelier one; otherwise the host's.
  const searchPosition =
    ownLatitude !== null &&
    ownLongitude !== null &&
    Math.abs(ownLatitude) <= 90 &&
    Math.abs(ownLongitude) <= 180
      ? { latitude: ownLatitude, longitude: ownLongitude }
      : position;
  const addressSummary = formatContactAddress(address);

  // Compared by value: a host passing `["school"]` inline hands over a new array
  // every render, and an identity in the deps below would reset the form under
  // the diver's typing on each one.
  const initialRolesKey = (initialRoles ?? []).join(",");

  // Reload the form whenever the dialog opens, so it shows the contact being
  // edited rather than whatever the previous invocation left behind.
  const { reset, setValue } = form;
  useEffectOnChange(() => {
    if (!open) return;
    reset({
      name: contact?.name ?? initialName ?? "",
      roles: contact
        ? contact.roles
        : initialRolesKey
          ? initialRolesKey.split(",")
          : [],
      phone: contact?.phone ?? "",
      email: contact?.email ?? "",
      links: linksToForm(contact?.links),
      address: contactAddressToForm(contact?.address),
      latitude: formatCoordinateForForm(contact?.latitude),
      longitude: formatCoordinateForForm(contact?.longitude),
      notes: contact?.notes ?? "",
      custom_properties: contact?.custom_properties ?? [],
      external_ids: contact?.external_ids ?? [],
    });
    // Same deliberate reset-on-open pattern as `course-dialog.tsx`.
  }, [open, contact, initialName, initialRolesKey, reset]);

  // A pick replaces each member the listing carries, whatever the form held, and
  // leaves alone the ones it does not - a phone the diver typed survives a listing
  // with none. An address and a position are one member each, replaced whole, so
  // one business's street never sits in another's town. The notes are the
  // diver's. The host's suggested roles stay ticked beside the listing's.
  const fillFromListing = (listing: ContactListing) => {
    const set = <K extends keyof ContactInput>(
      key: K,
      value: ContactInput[K],
    ) => setValue(key as never, value as never, { shouldDirty: true });
    set("name", listing.name);
    if (listing.roles.length > 0) {
      set("roles", [...new Set([...listing.roles, ...(initialRoles ?? [])])]);
    }
    if (listing.phone) set("phone", listing.phone);
    if (listing.email) set("email", listing.email);
    if (listing.links?.length) set("links", linksToForm(listing.links));
    if (listing.address) set("address", contactAddressToForm(listing.address));
    set("latitude", formatCoordinateForForm(listing.latitude));
    set("longitude", formatCoordinateForForm(listing.longitude));
    if (listing.external_ids?.length) set("external_ids", listing.external_ids);
    form.clearErrors();
  };

  const onSubmit = async (data: ContactInput) => {
    setApiError(null);
    try {
      // "" is the form's "not set" for every optional field. It goes as an
      // explicit null, which on an update is what clears a stored value; `notes`
      // is the exception, being a string the API never takes as null.
      const shared = {
        name: data.name.trim(),
        roles: data.roles,
        phone: data.phone.trim() || null,
        email: data.email.trim() || null,
        links: linksFromForm(data.links),
        address: contactAddressFromForm(data.address),
        latitude: parseFormCoordinate(data.latitude),
        longitude: parseFormCoordinate(data.longitude),
        notes: data.notes,
        custom_properties: customPropertiesUpdate(
          contact?.custom_properties,
          data.custom_properties,
        ),
      };

      if (contact) {
        // The entries go only when they changed, which only a pick or a removal
        // does, so an edit never sends a member an API without it would refuse.
        const entries = sameEntries(
          data.external_ids,
          contact.external_ids ?? [],
        )
          ? {}
          : { external_ids: data.external_ids };
        // The API answers a PATCH with a status message only, so the updated
        // contact is assembled here for the caller - with its roles in the
        // vocabulary's order, which is how the API stores them.
        await contactsAPI.updateContact(contact.uuid, {
          ...shared,
          ...entries,
        });
        onSaved({
          ...contact,
          ...shared,
          ...entries,
          roles: [
            ...CONTACT_ROLES.filter((role) => shared.roles.includes(role)),
            ...shared.roles.filter(
              (role) => !(CONTACT_ROLES as readonly string[]).includes(role),
            ),
          ],
        });
      } else {
        onSaved(
          await contactsAPI.createContact({
            ...shared,
            ...(data.external_ids.length > 0
              ? { external_ids: data.external_ids }
              : {}),
          }),
        );
      }

      onOpenChange(false);
    } catch (error) {
      setApiError(
        getApiErrorMessage(
          error,
          `Failed to ${isEdit ? "update" : "create"} contact. Please try again.`,
        ),
      );
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit Contact" : "New Contact"}</DialogTitle>
        </DialogHeader>

        <Form {...form}>
          {/* `dialogFormSubmit` keeps this submit from bubbling into the form
              this dialog is opened from - the dive form, or a dialog of its own
              such as the certification dialog's course dialog. See
              `lib/dialog-form.ts`. */}
          <form
            onSubmit={dialogFormSubmit(form.handleSubmit(onSubmit))}
            className="space-y-4"
          >
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Name *</FormLabel>
                  <FormControl
                    render={
                      <ContactNameField
                        autoFocus
                        {...field}
                        position={searchPosition}
                        onPickListing={fillFromListing}
                      />
                    }
                  />
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="roles"
              render={({ field }) => (
                <FormItem>
                  {/* A group of boxes rather than one select: a resort is a dive
                      center and a place to stay at once, and the set is what the
                      diver means. Each row is the label, so the whole 44px line
                      is the target rather than the 16px box. */}
                  <fieldset>
                    <legend className="text-sm font-medium leading-none">
                      Roles
                    </legend>
                    <div className="mt-2 grid grid-cols-2 gap-x-4 sm:grid-cols-3">
                      {CONTACT_ROLES.map((role) => (
                        <label
                          key={role}
                          className="flex min-h-11 cursor-pointer items-center gap-2 text-sm"
                        >
                          <Checkbox
                            checked={field.value.includes(role)}
                            onChange={(event) =>
                              field.onChange(
                                event.target.checked
                                  ? [...field.value, role]
                                  : field.value.filter(
                                      (value) => value !== role,
                                    ),
                              )
                            }
                          />
                          {CONTACT_ROLE_LABELS[role]}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                </FormItem>
              )}
            />

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="phone"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Phone</FormLabel>
                    <FormControl
                      render={
                        <Input type="tel" autoComplete="off" {...field} />
                      }
                    />
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Email</FormLabel>
                    <FormControl
                      render={
                        <Input type="email" autoComplete="off" {...field} />
                      }
                    />
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <LinksFormField control={form.control} />

            <div className="grid gap-4 sm:grid-cols-2">
              {ADDRESS_PARTS.map((part) => (
                <FormField
                  key={part.name}
                  control={form.control}
                  name={`address.${part.name}`}
                  render={({ field }) => (
                    <FormItem
                      className={cn(part.name === "street" && "sm:col-span-2")}
                    >
                      <FormLabel>
                        {part.label}
                        {/* Required only once the address holds anything - no
                            part filled in is no address at all. */}
                        {part.name === "country" && addressSummary && " *"}
                      </FormLabel>
                      <FormControl
                        render={
                          <Input
                            autoComplete="off"
                            placeholder={
                              part.name === "street"
                                ? "Street, number, building, unit"
                                : undefined
                            }
                            {...field}
                          />
                        }
                      />
                      <FormMessage />
                    </FormItem>
                  )}
                />
              ))}
            </div>

            <ContactPositionField form={form} />

            <FormField
              control={form.control}
              name="external_ids"
              render={({ field }) => (
                <ExternalIdsField
                  value={field.value}
                  onChange={field.onChange}
                />
              )}
            />

            <FormField
              control={form.control}
              name="notes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Notes</FormLabel>
                  <FormControl
                    render={
                      <Textarea
                        placeholder="Opening hours, who to ask for, what to bring..."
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
              <DialogSubmitButton
                isEdit={isEdit}
                createLabel="Create contact"
              />
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
