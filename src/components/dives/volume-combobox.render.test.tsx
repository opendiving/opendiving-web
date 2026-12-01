import { describe, it, expect, vi, beforeEach } from "vitest";
import { useState } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { VolumeCombobox } from "./volume-combobox";
import { VOLUME_GROUPS, type VolumeOption } from "@/lib/cylinder-presets";
import { toCommittedMetric, unitPreset, type UnitSystem } from "@/lib/units";
import { divesAPI } from "@/lib/api/dives";

// `vi.hoisted` because a `vi.mock` factory is lifted above every other statement
// in the file, so it cannot close over a plain `let` declared here. The box is
// what lets a test set the diver's system before rendering.
const account = vi.hoisted(() => ({ units: "metric" as UnitSystem }));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { uuid: "user-1", unit_preferences: unitPreset(account.units) },
  }),
}));

vi.mock("@/lib/api/dives", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api/dives")>();
  return {
    ...actual,
    divesAPI: { ...actual.divesAPI, getRecentVolumes: vi.fn() },
  };
});
const getRecentVolumes = vi.mocked(divesAPI.getRecentVolumes);

beforeEach(() => {
  account.units = "metric";
  getRecentVolumes.mockReset();
  getRecentVolumes.mockResolvedValue([]);
});

// The field is a text input wearing `role="combobox"`, not a number input: ARIA
// does not allow that role on a `spinbutton`. A draft string sits between the
// keystrokes and the `number` the form holds, so that is what these pin: a decimal
// has to survive being typed, and the committed value has to win once typing stops.

function Harness({
  initial,
  until,
}: {
  initial?: number | "";
  until?: string;
}) {
  // `number | ""`, which is what the mixture form field holds: `""` is the cleared
  // state a cylinder with no recorded size sits in, and `undefined` is the one
  // spelling that cannot be used - react-hook-form re-displays a field's default the
  // moment its value resolves to it.
  const [value, setValue] = useState<number | "" | undefined>(initial);
  return (
    <>
      <VolumeCombobox value={value} onChange={setValue} until={until} />
      <button type="button">elsewhere</button>
      <output data-testid="committed">
        {typeof value === "number" ? value : "-"}
      </output>
      <output data-testid="cleared-as">
        {value === "" ? "empty string" : ""}
      </output>
    </>
  );
}

const field = () => screen.getByRole("combobox");
const committed = () => screen.getByTestId("committed").textContent;
const optionNames = () =>
  screen.getAllByRole("option").map((option) => option.textContent);
// Each group is named by `aria-label`; the visible heading is `aria-hidden`, so
// the accessible name is the only place the heading text is queryable.
const groupNames = () =>
  screen.getAllByRole("group").map((group) => group.getAttribute("aria-label"));

describe("VolumeCombobox", () => {
  it("carries the combobox role on a type ARIA allows it on", () => {
    // `input[type=number]` is a spinbutton, and `role="combobox"` on one is the
    // `aria-allowed-role` failure this replaced.
    render(<Harness />);

    expect(field()).toHaveAttribute("type", "text");
    expect(field()).toHaveAttribute("inputmode", "decimal");
  });

  it("lets a decimal be typed all the way through", async () => {
    // The regression this guards: parsing "11." to 11 and rendering it back used
    // to delete the "." as soon as it was pressed, so 11.1 could not be entered
    // at all.
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(field());
    await user.keyboard("11.1");

    expect(field()).toHaveValue("11.1");
    expect(committed()).toBe("11.1");
  });

  it("holds the half-typed number on screen while it is incomplete", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(field());
    await user.keyboard("11.");

    // Shown as typed, committed as the number it parses to so far.
    expect(field()).toHaveValue("11.");
    expect(committed()).toBe("11");
  });

  it("settles back to the committed value when the field is left", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(field());
    await user.keyboard("11.");
    await user.click(screen.getByRole("button", { name: "elsewhere" }));

    expect(field()).toHaveValue("11");
  });

  it("shows a picked preset rather than the query that opened the menu", async () => {
    // The draft has to be dropped on select, or the input keeps rendering what
    // was typed and the preset only lands in the form state.
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(field());
    await user.keyboard("9");
    await user.click(screen.getByRole("option", { name: /11\.1 L \(AL80\)/ }));

    expect(field()).toHaveValue("11.1");
    expect(committed()).toBe("11.1");
  });

  it("empties the committed value when the text stops being a number", async () => {
    const user = userEvent.setup();
    render(<Harness initial={12} />);

    await user.clear(field());

    expect(committed()).toBe("-");
    // And spells it `""`, not `undefined`. A cylinder may record a mix with no
    // vessel, so clearing this box is a value the form has to submit rather than a
    // field it never filled - and `undefined` is the one spelling react-hook-form
    // reads as "show the default", which would fill the box straight back in.
    expect(screen.getByTestId("cleared-as")).toHaveTextContent("empty string");
  });

  it("shows an empty box for a cylinder whose size was never recorded", async () => {
    render(<Harness initial="" />);

    expect(field()).toHaveValue("");
  });

  // Both lists below are every preset, in full - the point of the change they
  // guard is that membership does not depend on the unit system, only the order
  // the groups come in. They are written out rather than derived from
  // `VOLUME_GROUPS` so that a preset filed in the wrong group fails here instead
  // of agreeing with itself.
  it("offers every preset in metric, with the metric singles first", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(field());

    expect(groupNames()).toEqual([
      "Metric singles",
      "US aluminium",
      "US steel",
      "Twin sets",
    ]);
    expect(optionNames()).toEqual([
      "3 L",
      "5 L",
      "7 L",
      "10 L",
      "12 L",
      "15 L",
      "18 L",
      "20 L",
      "5.7 L (AL40)",
      "7.1 L (AL50)",
      "9 L (AL63)",
      "10 L (AL72)",
      "11.1 L (AL80)",
      "13.2 L (AL100)",
      "10.2 L (HP80)",
      "12.9 L (HP100)",
      "15 L (HP117)",
      "15.3 L (HP120)",
      "16 L (HP130)",
      "13 L (LP85)",
      "15 L (LP95)",
      "17 L (LP108)",
      "19 L (LP121)",
      "14 L (2x7 L)",
      "22.2 L (2x AL80)",
      "24 L (2x12 L)",
      "30 L (2x15 L)",
    ]);
  });

  it("offers every preset in imperial, with the US groups first", async () => {
    // Same set, each US row led by its name, and the twin sets last in both
    // systems - they belong to neither family, so neither reader's own groups
    // sit under them. The two 15 L steels
    // are the case a value-keyed list could not render: the HP117 and the LP95
    // differ by a working pressure the mixture does not record, so they share a
    // litre figure and nothing else.
    account.units = "imperial";
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(field());

    expect(groupNames()).toEqual([
      "US aluminium",
      "US steel",
      "Metric singles",
      "Twin sets",
    ]);
    expect(optionNames()).toEqual([
      "AL40 (5.7 L)",
      "AL50 (7.1 L)",
      "AL63 (9 L)",
      "AL72 (10 L)",
      "AL80 (11.1 L)",
      "AL100 (13.2 L)",
      "HP80 (10.2 L)",
      "HP100 (12.9 L)",
      "HP117 (15 L)",
      "HP120 (15.3 L)",
      "HP130 (16 L)",
      "LP85 (13 L)",
      "LP95 (15 L)",
      "LP108 (17 L)",
      "LP121 (19 L)",
      "3 L",
      "5 L",
      "7 L",
      "10 L",
      "12 L",
      "15 L",
      "18 L",
      "20 L",
      "14 L (2x7 L)",
      "2x AL80 (22.2 L)",
      "24 L (2x12 L)",
      "30 L (2x15 L)",
    ]);
  });

  it("lets a metric diver pick a US steel they have just been handed", async () => {
    // The whole reason membership stopped depending on the unit system. A metric
    // diver on a US boat is the one person who cannot work out what an HP100
    // holds, so hiding the row that says 12.9 L failed exactly the diver it was
    // written for.
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(field());
    await user.click(screen.getByRole("option", { name: "12.9 L (HP100)" }));

    expect(field()).toHaveValue("12.9");
    expect(committed()).toBe("12.9");
  });

  it("commits the litres of an imperial preset picked by its cu-ft name", async () => {
    // The name leads the row and the litres are what lands in the form: there is
    // no cu-ft value anywhere in this field, only a cu-ft *label*.
    account.units = "imperial";
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(field());
    await user.click(screen.getByRole("option", { name: "HP80 (10.2 L)" }));

    expect(field()).toHaveValue("10.2");
    expect(committed()).toBe("10.2");
  });

  it("steps the arrow keys over a group heading rather than onto it", async () => {
    // Headings are not options and hold no index, so the ninth press has to clear
    // the eight Metric singles and land on the first US aluminium row. A heading
    // that took an index of its own would leave the highlight one row short.
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(field());
    for (let press = 0; press < 9; press += 1) {
      await user.keyboard("{ArrowDown}");
    }

    expect(screen.getByRole("option", { selected: true })).toHaveTextContent(
      "5.7 L (AL40)",
    );
  });

  it("lists the diver's recent volumes first, and still under their presets", async () => {
    getRecentVolumes.mockResolvedValue([11.1, 12, 15]);
    const user = userEvent.setup();
    render(<Harness until="2026-10-01T09:00:00+02:00" />);

    await user.click(field());

    await waitFor(() => expect(groupNames()[0]).toBe("Recently used"));
    expect(getRecentVolumes).toHaveBeenCalledWith("2026-10-01T09:00:00+02:00");
    const recent = screen.getByRole("group", { name: "Recently used" });
    expect(
      Array.from(recent.querySelectorAll('[role="option"]')).map(
        (option) => option.textContent,
      ),
    ).toEqual(["11.1 L", "12 L", "15 L"]);
    // Not moved out of their own groups, only repeated above them.
    expect(optionNames()).toContain("11.1 L (AL80)");
    expect(optionNames()).toContain("12 L");
    expect(optionNames()).toContain("15 L (HP117)");
    expect(optionNames()).toHaveLength(27 + 3);
  });

  it("commits a recent volume picked from its group", async () => {
    getRecentVolumes.mockResolvedValue([13.5]);
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(field());
    await user.click(await screen.findByRole("option", { name: "13.5 L" }));

    expect(field()).toHaveValue("13.5");
    expect(committed()).toBe("13.5");
  });

  it("puts the recent volumes first under the arrow keys too", async () => {
    getRecentVolumes.mockResolvedValue([13.5]);
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(field());
    await screen.findByRole("option", { name: "13.5 L" });
    await user.keyboard("{ArrowDown}{ArrowDown}");

    expect(screen.getByRole("option", { selected: true })).toHaveTextContent(
      "3 L",
    );
  });

  it("offers the presets alone when the recent volumes cannot be fetched", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    getRecentVolumes.mockRejectedValue(new Error("404"));
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(field());

    await waitFor(() => expect(error).toHaveBeenCalled());
    expect(groupNames()).not.toContain("Recently used");
    expect(optionNames()).toHaveLength(27);
    error.mockRestore();
  });
});

describe("VOLUME_GROUPS' vessel facts", () => {
  const options = VOLUME_GROUPS.flatMap((group) => group.options);

  // The rating each family is named at, in stamped psi.
  function expectedVessel(name: string) {
    if (name === "AL100") return { psi: 3300, material: "aluminium" };
    if (/^(2x )?AL\d+$/.test(name)) return { psi: 3000, material: "aluminium" };
    if (/^HP\d+$/.test(name)) return { psi: 3442, material: "steel" };
    if (/^LP\d+$/.test(name)) return { psi: 2640, material: "steel" };
    throw new Error(`No rating family for ${name}`);
  }

  it.each(options.filter((option) => option.imperialName))(
    "$label carries the rating and material its name pins down",
    (option) => {
      const { psi, material } = expectedVessel(option.imperialName!);
      // What the working-pressure box stores for the stamp typed in psi.
      expect(option.vessel).toEqual({
        working_pressure: toCommittedMetric(psi, "pressure", "imperial"),
        material,
      });
    },
  );

  it("carries none on a row the litres alone name", () => {
    const unnamed = options.filter((option) => !option.imperialName);
    expect(unnamed.length).toBeGreaterThan(0);
    for (const option of unnamed) expect(option.vessel).toBeUndefined();
  });
});

describe("VolumeCombobox's onPick", () => {
  it("reports the picked row after its litres, and nothing for a typed number", async () => {
    const onChange = vi.fn();
    const onPick = vi.fn((option: VolumeOption) => {
      expect(onChange).toHaveBeenLastCalledWith(option.value);
    });
    render(<VolumeCombobox value="" onChange={onChange} onPick={onPick} />);

    await userEvent.type(field(), "11.1");
    expect(onPick).not.toHaveBeenCalled();

    await userEvent.click(
      await screen.findByRole("option", { name: "11.1 L (AL80)" }),
    );
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick.mock.calls[0][0]).toMatchObject({ imperialName: "AL80" });
  });
});
