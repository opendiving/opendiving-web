import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ContactDialog } from "./contact-dialog";
import { ContactCombobox } from "./contact-combobox";
import type { Contact, ContactListing } from "@/lib/api/contacts";

vi.mock("@/lib/api/contacts", async (importOriginal) => ({
  // The role vocabulary and its labels are real: the boxes come from them.
  ...(await importOriginal<typeof import("@/lib/api/contacts")>()),
  contactsAPI: {
    createContact: vi.fn(),
    updateContact: vi.fn(),
    lookupContacts: vi.fn(),
    getContact: vi.fn(),
  },
}));

// The map is WebGL and `map-picker.browser.test.tsx`'s; here it is a stand-in
// that says it was drawn, with the subject it was given, and can hand a pick
// over the way the real one does - as the form's strings.
const mapField = vi.fn();
vi.mock("@/components/map/map-field", () => ({
  MapField: (props: {
    subject: string;
    onPick: (position: { latitude: string; longitude: string }) => void;
  }) => {
    mapField(props);
    return (
      <button
        type="button"
        onClick={() =>
          props.onPick({ latitude: "28.5717", longitude: "34.5372" })
        }
      >
        place {props.subject}
      </button>
    );
  },
}));

const { contactsAPI } = await import("@/lib/api/contacts");
const createContact = vi.mocked(contactsAPI.createContact);
const updateContact = vi.mocked(contactsAPI.updateContact);
const lookupContacts = vi.mocked(contactsAPI.lookupContacts);
const getContact = vi.mocked(contactsAPI.getContact);

const EXISTING: Contact = {
  uuid: "contact-1",
  name: "Blue Ocean",
  roles: ["dive_center", "accommodation"],
  phone: "+20 69 364 0000",
  email: "info@blueocean.example",
  links: [{ url: "https://blueocean.example", label: "Booking" }],
  address: {
    street: null,
    city: "Dahab",
    postcode: null,
    region: "South Sinai",
    country: "Egypt",
  },
  notes: "Ask for Ahmed.",
  user_uuid: "user-1",
  created_at: "2026-03-01T09:00:00Z",
};

beforeEach(() => {
  vi.clearAllMocks();
  createContact.mockImplementation(async (body) => ({
    ...EXISTING,
    ...body,
    uuid: "contact-new",
    roles: body.roles ?? [],
    notes: body.notes ?? "",
  }));
  updateContact.mockResolvedValue({ message: "Contact updated" });
  lookupContacts.mockResolvedValue({
    data: [EXISTING],
    total_count: 1,
    has_more: false,
    page: 1,
    items_per_page: 25,
  });
  getContact.mockResolvedValue(EXISTING);
});

function open(props: Partial<Parameters<typeof ContactDialog>[0]> = {}) {
  const onSaved = vi.fn();
  render(
    <ContactDialog open onOpenChange={vi.fn()} onSaved={onSaved} {...props} />,
  );
  return onSaved;
}

const ticked = () =>
  screen
    .getAllByRole("checkbox")
    .filter((box) => (box as HTMLInputElement).checked)
    .map((box) => box.closest("label")?.textContent);

const create = () =>
  userEvent.click(screen.getByRole("button", { name: "Create contact" }));

describe("ContactDialog", () => {
  it("starts a new contact on the roles its host hands it, and no others", () => {
    open({ initialRoles: ["school"] });

    expect(ticked()).toEqual(["School"]);
  });

  it("starts a contact made from the contacts page on no role at all", () => {
    open();

    expect(ticked()).toEqual([]);
  });

  it("sends a bare host with its scheme, and every empty field as null", async () => {
    const onSaved = open({ initialRoles: ["dive_center"] });

    await userEvent.type(screen.getByLabelText("Name *"), "Sea Dragon");
    await userEvent.click(screen.getByRole("button", { name: "Add a link" }));
    await userEvent.type(
      screen.getByLabelText("Web address link 1 of 1"),
      "seadragon.example",
    );
    // A row left blank is no link, and is dropped rather than refused.
    await userEvent.click(screen.getByRole("button", { name: "Add a link" }));
    await create();

    await waitFor(() => expect(createContact).toHaveBeenCalled());
    expect(createContact.mock.calls[0][0]).toEqual({
      name: "Sea Dragon",
      roles: ["dive_center"],
      phone: null,
      email: null,
      links: [{ url: "https://seadragon.example", label: null }],
      address: null,
      latitude: null,
      longitude: null,
      notes: "",
    });
    expect(onSaved).toHaveBeenCalledWith(
      expect.objectContaining({ uuid: "contact-new" }),
    );
  });

  it("refuses a name of spaces alone, and sends a name without its padding", async () => {
    open();

    await userEvent.type(screen.getByLabelText("Name *"), "   ");
    await create();

    expect(await screen.findByText("Name is required")).toBeVisible();
    expect(createContact).not.toHaveBeenCalled();

    await userEvent.type(screen.getByLabelText("Name *"), "Sea Dragon  ");
    await create();

    await waitFor(() => expect(createContact).toHaveBeenCalled());
    expect(createContact.mock.calls[0][0].name).toBe("Sea Dragon");
  });

  it("refuses an address without its country, and focuses the box", async () => {
    open();

    await userEvent.type(screen.getByLabelText("Name *"), "Grandma's house");
    await userEvent.type(screen.getByLabelText("Address"), "12 Harbour Road");
    await create();

    expect(
      await screen.findByText("An address needs its country"),
    ).toBeVisible();
    await waitFor(() =>
      expect(screen.getByLabelText("Country *")).toHaveFocus(),
    );
    expect(createContact).not.toHaveBeenCalled();
  });

  it("opens an existing contact with its address showing, and saves every field", async () => {
    const onSaved = open({ contact: EXISTING });

    await waitFor(() =>
      expect(screen.getByLabelText("Name *")).toHaveValue("Blue Ocean"),
    );
    expect(screen.getByLabelText("City")).toBeVisible();
    expect(ticked()).toEqual(["Dive center", "Accommodation"]);

    // Clearing a field is sending null for it: the update leaves an absent key
    // alone, so an omitted phone would survive a save that reported success.
    await userEvent.clear(screen.getByLabelText("Phone"));
    await userEvent.click(screen.getByLabelText("Shop"));
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(updateContact).toHaveBeenCalled());
    expect(updateContact.mock.calls[0]).toEqual([
      "contact-1",
      {
        name: "Blue Ocean",
        roles: ["dive_center", "accommodation", "shop"],
        phone: null,
        email: "info@blueocean.example",
        links: [{ url: "https://blueocean.example", label: "Booking" }],
        address: {
          street: null,
          city: "Dahab",
          postcode: null,
          region: "South Sinai",
          country: "Egypt",
        },
        latitude: null,
        longitude: null,
        notes: "Ask for Ahmed.",
      },
    ]);
    // Handed back in the vocabulary's order, which is how the API stores them.
    expect(onSaved.mock.calls[0][0].roles).toEqual([
      "dive_center",
      "shop",
      "accommodation",
    ]);
  });

  it("refuses an address the API would refuse, on its row, and a label with no address", async () => {
    open();

    await userEvent.type(screen.getByLabelText("Name *"), "Sea Dragon");
    await userEvent.click(screen.getByRole("button", { name: "Add a link" }));
    await userEvent.type(
      screen.getByLabelText("Web address link 1 of 1"),
      "seadragon.example/a b",
    );
    await userEvent.click(screen.getByRole("button", { name: "Add a link" }));
    await userEvent.type(screen.getByLabelText("Label link 2 of 2"), "Booking");
    await create();

    expect(
      await screen.findByText("Use a web address, e.g. blueocean.com"),
    ).toBeVisible();
    expect(
      screen.getByText("Add the address, or clear the label"),
    ).toBeVisible();
    expect(createContact).not.toHaveBeenCalled();
  });

  it("stops adding links at twenty", async () => {
    open({
      contact: {
        ...EXISTING,
        links: Array.from({ length: 19 }, (_, index) => ({
          url: `https://blueocean.example/${index}`,
          label: null,
        })),
      },
    });
    const add = await screen.findByRole("button", { name: "Add a link" });
    await waitFor(() => expect(add).toBeEnabled());

    await userEvent.click(add);

    expect(add).toBeDisabled();
    expect(screen.getByText(/20 links at most/)).toBeVisible();
  });

  it("hands back the links as the API stores them, reordered, with a duplicate folded", async () => {
    const onSaved = open({ contact: EXISTING });
    await waitFor(() =>
      expect(screen.getByLabelText("Web address link 1 of 1")).toHaveValue(
        "https://blueocean.example",
      ),
    );

    await userEvent.click(screen.getByRole("button", { name: "Add a link" }));
    await userEvent.type(
      screen.getByLabelText("Web address link 2 of 2"),
      "seadragon.example",
    );
    await userEvent.click(screen.getByRole("button", { name: "Add a link" }));
    await userEvent.type(
      screen.getByLabelText("Web address link 3 of 3"),
      "https://blueocean.example",
    );
    // The handle answers Up/Down, so the second row is moved above the first.
    screen
      .getByRole("button", { name: /^Reorder seadragon\.example, position 2/ })
      .focus();
    await userEvent.keyboard("{ArrowUp}");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(updateContact).toHaveBeenCalled());
    const links = [
      { url: "https://seadragon.example", label: null },
      { url: "https://blueocean.example", label: "Booking" },
    ];
    expect(updateContact.mock.calls[0][1].links).toEqual(links);
    expect(updateContact.mock.calls[0][1]).not.toHaveProperty("website");
    expect(onSaved.mock.calls[0][0].links).toEqual(links);
  });

  it("clears a stored address with an explicit null", async () => {
    open({ contact: EXISTING });
    await waitFor(() =>
      expect(screen.getByLabelText("City")).toHaveValue("Dahab"),
    );

    await userEvent.clear(screen.getByLabelText("City"));
    await userEvent.clear(screen.getByLabelText("Region"));
    await userEvent.clear(screen.getByLabelText(/^Country/));
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(updateContact).toHaveBeenCalled());
    expect(updateContact.mock.calls[0][1]).toMatchObject({ address: null });
  });
});

describe("ContactDialog's position", () => {
  const POSITIONED: Contact = {
    ...EXISTING,
    latitude: 28.4939,
    longitude: 34.5131,
  };
  const latitude = () => screen.getByLabelText("Latitude");
  const longitude = () => screen.getByLabelText("Longitude");
  const showMap = () =>
    userEvent.click(screen.getByRole("button", { name: "Show map" }));

  // The map's tiles come from the basemap host, and this dialog opens from the
  // dive form and every other picker of a contact: drawing it on open would
  // contact that host for a diver who never asked for a map.
  it("opens a positioned contact with its pair, and no map until asked", async () => {
    open({ contact: POSITIONED });

    await waitFor(() => expect(latitude()).toHaveValue("28.4939"));
    expect(longitude()).toHaveValue("34.5131");
    expect(mapField).not.toHaveBeenCalled();

    await showMap();

    expect(mapField).toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "place the contact" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Show map" }),
    ).not.toBeInTheDocument();
  });

  it("keeps the pair through a save that never opened the map", async () => {
    open({ contact: POSITIONED });
    await waitFor(() => expect(latitude()).toHaveValue("28.4939"));

    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(updateContact).toHaveBeenCalled());
    expect(updateContact.mock.calls[0][1]).toMatchObject({
      latitude: 28.4939,
      longitude: 34.5131,
    });
    expect(mapField).not.toHaveBeenCalled();
  });

  it("fills both inputs from a pin placed on the map, and sends the pair", async () => {
    open();
    await userEvent.type(screen.getByLabelText("Name *"), "Sea Dragon");

    await showMap();
    await userEvent.click(
      screen.getByRole("button", { name: "place the contact" }),
    );

    expect(latitude()).toHaveValue("28.5717");
    expect(longitude()).toHaveValue("34.5372");
    await create();
    await waitFor(() => expect(createContact).toHaveBeenCalled());
    expect(createContact.mock.calls[0][0]).toMatchObject({
      latitude: 28.5717,
      longitude: 34.5372,
    });
  });

  it("fills both inputs from a pair pasted into either", async () => {
    open();

    await userEvent.click(longitude());
    await userEvent.paste("27.8506, 34.3136");

    expect(latitude()).toHaveValue("27.8506");
    expect(longitude()).toHaveValue("34.3136");
    expect(mapField).not.toHaveBeenCalled();
  });

  it.each([
    ["Latitude", "27.7", "Longitude is required when latitude is given"],
    ["Longitude", "34.3", "Latitude is required when longitude is given"],
  ])(
    "refuses half a pair typed into %s, naming the missing half",
    async (label, value, message) => {
      open();
      await userEvent.type(screen.getByLabelText("Name *"), "Sea Dragon");

      await userEvent.type(screen.getByLabelText(label), value);
      await create();

      expect(await screen.findByText(message)).toBeVisible();
      expect(createContact).not.toHaveBeenCalled();
    },
  );

  it("clears a stored pair with an explicit null for each half", async () => {
    open({ contact: POSITIONED });
    await waitFor(() => expect(latitude()).toHaveValue("28.4939"));

    await userEvent.clear(latitude());
    await userEvent.clear(longitude());
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(updateContact).toHaveBeenCalled());
    expect(updateContact.mock.calls[0][1]).toMatchObject({
      latitude: null,
      longitude: null,
    });
  });
});

describe("ContactCombobox", () => {
  it("hands what was typed to the dialog as the new contact's name", async () => {
    render(
      <ContactCombobox
        aria-label="Dive center"
        value={null}
        onChange={vi.fn()}
        addNewLabel="Add dive center..."
      />,
    );

    await userEvent.click(screen.getByRole("combobox"));
    await userEvent.type(screen.getByRole("combobox"), "Sea Dragon");
    await userEvent.click(
      await screen.findByRole("option", { name: "Add dive center..." }),
    );

    const dialog = await screen.findByRole("dialog", { name: "New Contact" });
    expect(within(dialog).getByLabelText("Name *")).toHaveValue("Sea Dragon");
  });

  it("does not file the contact already picked as a new one's name", async () => {
    render(
      <ContactCombobox
        aria-label="Dive center"
        value={EXISTING.uuid}
        onChange={vi.fn()}
        addNewLabel="Add dive center..."
      />,
    );
    await waitFor(() =>
      expect(screen.getByRole("combobox")).toHaveValue("Blue Ocean"),
    );

    await userEvent.click(screen.getByRole("combobox"));
    await userEvent.click(
      await screen.findByRole("option", { name: "Add dive center..." }),
    );

    const dialog = await screen.findByRole("dialog", { name: "New Contact" });
    expect(within(dialog).getByLabelText("Name *")).toHaveValue("");
  });

  it("selects the contact the dialog made", async () => {
    const onChange = vi.fn();
    render(
      <ContactCombobox
        aria-label="Dive center"
        value={null}
        onChange={onChange}
        initialRoles={["dive_center"]}
        addNewLabel="Add dive center..."
      />,
    );

    await userEvent.click(screen.getByRole("combobox"));
    await userEvent.click(
      await screen.findByRole("option", { name: "Add dive center..." }),
    );
    const dialog = await screen.findByRole("dialog", { name: "New Contact" });
    await userEvent.type(within(dialog).getByLabelText("Name *"), "Sea Dragon");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Create contact" }),
    );

    await waitFor(() => expect(onChange).toHaveBeenCalledWith("contact-new"));
  });

  it("asks the lookup at the record's date, and lists a pin first", async () => {
    const pinned: Contact = {
      ...EXISTING,
      uuid: "contact-pin",
      name: "Sea Dragon",
    };
    getContact.mockResolvedValue(pinned);
    lookupContacts.mockResolvedValue({
      data: [EXISTING, pinned],
      total_count: 2,
      has_more: false,
      page: 1,
      items_per_page: 25,
    });
    render(
      <ContactCombobox
        aria-label="Dive center"
        value={null}
        onChange={vi.fn()}
        until="2024-05-01"
        pinnedUuids={[pinned.uuid]}
      />,
    );
    await waitFor(() => expect(getContact).toHaveBeenCalledWith(pinned.uuid));

    await userEvent.click(screen.getByRole("combobox"));

    await screen.findByRole("option", { name: /Blue Ocean/ });
    expect(lookupContacts).toHaveBeenCalledWith(1, 25, {
      search: "",
      until: "2024-05-01",
      position: null,
    });
    expect(
      within(screen.getByRole("listbox"))
        .getAllByRole("option")
        .map((option) => option.textContent)
        .filter((text) => !text?.startsWith("Add ")),
    ).toEqual(["Sea Dragon, Dahab, Egypt", "Blue Ocean, Dahab, Egypt"]);
  });
});

const CREDIT =
  "[© OpenStreetMap contributors, ODbL 1.0](https://osm.org/copyright)";

const LISTING: ContactListing = {
  name: "Poseidon Divers",
  roles: ["dive_center", "school"],
  phone: "+20 69 364 1111",
  email: null,
  links: [{ url: "https://poseidon.example", label: null }],
  address: {
    street: "Mashraba 4",
    city: "Dahab",
    postcode: null,
    region: "South Sinai",
    country: "Egypt",
  },
  latitude: 28.4851,
  longitude: 34.5159,
  external_ids: [{ registry: "openstreetmap", identifier: "node/33755515" }],
  attribution: CREDIT,
};

const page = (
  data: Contact[],
  listings: ContactListing[] = [],
): Awaited<ReturnType<typeof lookupContacts>> => ({
  data,
  total_count: data.length,
  has_more: false,
  page: 1,
  items_per_page: 25,
  listings,
});

describe("ContactCombobox's listings", () => {
  // Holds what it is handed, as a form field does.
  function Host({ onChange }: { onChange: (uuid: string | null) => void }) {
    const [value, setValue] = useState<string | null>(null);
    return (
      <ContactCombobox
        aria-label="Dive center"
        value={value}
        onChange={(uuid) => {
          setValue(uuid);
          onChange(uuid);
        }}
        initialRoles={["accommodation"]}
        position={{ latitude: 28.5, longitude: 34.5 }}
      />
    );
  }

  function picker(onChange = vi.fn()) {
    render(<Host onChange={onChange} />);
    return onChange;
  }

  // The listings follow a search, never the list the menu opens on.
  beforeEach(() => {
    lookupContacts.mockImplementation(async (_page, _size, query) =>
      page([EXISTING], query?.search ? [LISTING] : []),
    );
  });

  const options = () =>
    within(screen.getByRole("listbox"))
      .getAllByRole("option")
      .map((option) => option.textContent)
      .filter((text) => !text?.startsWith("Add "));

  it("lists the listings after the diver's own, marked, with the credit, and sends the position", async () => {
    picker();

    await userEvent.type(screen.getByRole("combobox"), "Da");

    await screen.findByRole("option", { name: /Poseidon Divers/ });
    expect(options()).toEqual([
      "Blue Ocean, Dahab, Egypt",
      "Poseidon Divers, Dahab, EgyptListing",
    ]);
    expect(
      within(screen.getByRole("listbox")).getByRole("link", {
        name: /OpenStreetMap/,
      }),
    ).toHaveAttribute("href", "https://osm.org/copyright");
    expect(lookupContacts).toHaveBeenLastCalledWith(1, 25, {
      search: "Da",
      until: undefined,
      position: { latitude: 28.5, longitude: 34.5 },
    });
  });

  it("makes a contact of a picked listing at once, with the host's role, and selects it", async () => {
    const onChange = picker();

    await userEvent.type(screen.getByRole("combobox"), "Poseidon");
    await userEvent.click(
      await screen.findByRole("option", { name: /Poseidon Divers/ }),
    );

    await waitFor(() => expect(onChange).toHaveBeenCalledWith("contact-new"));
    expect(createContact).toHaveBeenCalledTimes(1);
    expect(createContact.mock.calls[0][0]).toEqual({
      name: "Poseidon Divers",
      roles: ["dive_center", "school", "accommodation"],
      phone: "+20 69 364 1111",
      links: [{ url: "https://poseidon.example", label: null }],
      address: LISTING.address,
      latitude: 28.4851,
      longitude: 34.5159,
      external_ids: LISTING.external_ids,
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("combobox")).toHaveValue("Poseidon Divers");
  });

  it("takes a listing by a pick alone: its name typed out and left selects nothing", async () => {
    const onChange = picker();

    await userEvent.type(screen.getByRole("combobox"), "Poseidon Divers");
    await screen.findByRole("option", { name: /Poseidon Divers/ });
    await userEvent.tab();

    expect(createContact).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalledWith(
      expect.stringContaining("listing"),
    );
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it("makes one contact of a listing picked twice while the first create is unanswered", async () => {
    let answer: (contact: Contact) => void = () => {};
    createContact.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const onChange = picker();

    await userEvent.type(screen.getByRole("combobox"), "Poseidon");
    await userEvent.keyboard("{ArrowDown}");
    await screen.findByRole("option", { name: /Poseidon Divers/ });
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    await userEvent.click(screen.getByRole("combobox"));
    const row = screen.queryByRole("option", { name: /Poseidon Divers/ });
    if (row) await userEvent.click(row);

    expect(createContact).toHaveBeenCalledTimes(1);
    answer({ ...EXISTING, uuid: "contact-made", name: "Poseidon Divers" });
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("contact-made"));
  });

  it("says why a create failed under the field, selects nothing, and keeps the text", async () => {
    createContact.mockRejectedValue({
      isAxiosError: true,
      response: { status: 500, data: { detail: "The server fell over" } },
    });
    const onChange = picker();

    await userEvent.type(screen.getByRole("combobox"), "Posei");
    await userEvent.click(
      await screen.findByRole("option", { name: /Poseidon Divers/ }),
    );

    expect(await screen.findByText("The server fell over")).toBeVisible();
    expect(screen.getByRole("combobox")).toHaveValue("Posei");
    expect(onChange).toHaveBeenLastCalledWith(null);
  });
});

describe("ContactDialog's name field", () => {
  const nameField = () => screen.getByLabelText("Name *");

  it("offers the listings for what is typed, alone, near the host's position", async () => {
    lookupContacts.mockResolvedValue(page([], [LISTING]));
    open({ position: { latitude: 28.5, longitude: 34.5 } });

    await userEvent.type(nameField(), "Pos");

    expect(
      await screen.findByRole("option", { name: /Poseidon Divers/ }),
    ).toBeVisible();
    expect(lookupContacts).toHaveBeenLastCalledWith(1, 1, {
      search: "Pos",
      listingsOnly: true,
      position: { latitude: 28.5, longitude: 34.5 },
    });
  });

  it("asks nothing for a single character, or for the name an edit opens on", async () => {
    open({ contact: EXISTING });
    await waitFor(() => expect(nameField()).toHaveValue("Blue Ocean"));

    await userEvent.clear(nameField());
    await userEvent.type(nameField(), "B");
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(lookupContacts).not.toHaveBeenCalled();
  });

  it("saves the typed name, a listing's included, when no row was picked", async () => {
    lookupContacts.mockResolvedValue(page([], [LISTING]));
    open();

    await userEvent.type(nameField(), "Poseidon Divers");
    await screen.findByRole("option", { name: /Poseidon Divers/ });
    await create();

    await waitFor(() => expect(createContact).toHaveBeenCalled());
    expect(createContact.mock.calls[0][0]).toMatchObject({
      name: "Poseidon Divers",
      phone: null,
      latitude: null,
    });
    expect(createContact.mock.calls[0][0]).not.toHaveProperty("external_ids");
  });

  it("replaces what the listing holds on a pick, keeps what it lacks, and updates the same contact", async () => {
    lookupContacts.mockResolvedValue(page([], [LISTING]));
    const onSaved = open({ contact: EXISTING });
    await waitFor(() => expect(nameField()).toHaveValue("Blue Ocean"));

    await userEvent.clear(nameField());
    await userEvent.type(nameField(), "Poseidon");
    await screen.findByRole("option", { name: /Poseidon Divers/ });
    await userEvent.keyboard("{ArrowDown}{Enter}");

    expect(nameField()).toHaveValue("Poseidon Divers");
    expect(ticked()).toEqual(["Dive center", "School"]);
    expect(screen.getByLabelText("Phone")).toHaveValue("+20 69 364 1111");
    // No email on the listing: the diver's stays.
    expect(screen.getByLabelText("Email")).toHaveValue(
      "info@blueocean.example",
    );
    expect(screen.getByLabelText("Address")).toHaveValue("Mashraba 4");
    expect(screen.getByRole("link", { name: /node\/33755515/ })).toBeVisible();

    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(updateContact).toHaveBeenCalled());
    expect(createContact).not.toHaveBeenCalled();
    expect(updateContact.mock.calls[0]).toEqual([
      "contact-1",
      {
        name: "Poseidon Divers",
        roles: ["dive_center", "school"],
        phone: "+20 69 364 1111",
        email: "info@blueocean.example",
        links: [{ url: "https://poseidon.example", label: null }],
        address: LISTING.address,
        latitude: 28.4851,
        longitude: 34.5159,
        notes: "Ask for Ahmed.",
        external_ids: LISTING.external_ids,
      },
    ]);
    expect(onSaved.mock.calls[0][0].external_ids).toEqual(LISTING.external_ids);
  });

  it("keeps the host's suggested role ticked beside a picked listing's", async () => {
    lookupContacts.mockResolvedValue(page([], [LISTING]));
    open({ initialRoles: ["accommodation"] });

    await userEvent.type(nameField(), "Poseidon");
    await userEvent.click(
      await screen.findByRole("option", { name: /Poseidon Divers/ }),
    );

    expect(ticked()).toEqual(["Dive center", "School", "Accommodation"]);
  });

  it("shuts the offers on Escape and leaves the dialog open", async () => {
    lookupContacts.mockResolvedValue(page([], [LISTING]));
    const onOpenChange = vi.fn();
    render(
      <ContactDialog open onOpenChange={onOpenChange} onSaved={vi.fn()} />,
    );

    await userEvent.type(nameField(), "Poseidon");
    await screen.findByRole("option", { name: /Poseidon Divers/ });
    await userEvent.keyboard("{Escape}");

    expect(
      screen.queryByRole("option", { name: /Poseidon Divers/ }),
    ).not.toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});

describe("ContactDialog's OpenStreetMap entry", () => {
  const SAVED: Contact = {
    ...EXISTING,
    external_ids: [{ registry: "openstreetmap", identifier: "node/33755515" }],
  };

  it("sends no entries on a save that did not change them", async () => {
    open({ contact: SAVED });
    await waitFor(() =>
      expect(screen.getByLabelText("Name *")).toHaveValue("Blue Ocean"),
    );

    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(updateContact).toHaveBeenCalled());
    expect(updateContact.mock.calls[0][1]).not.toHaveProperty("external_ids");
  });

  it("sends an emptied list once the entry is removed", async () => {
    open({ contact: SAVED });
    await userEvent.click(
      await screen.findByRole("button", {
        name: "Remove OpenStreetMap node/33755515",
      }),
    );

    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(updateContact).toHaveBeenCalled());
    expect(updateContact.mock.calls[0][1]).toMatchObject({ external_ids: [] });
  });
});
