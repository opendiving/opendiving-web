import { ReactNode, useState } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DiveMergeAction } from "./dive-merge-action";
import type {
  Dive,
  DiveMergeCandidate,
  DiveMergeCandidates,
  DiveMergeResult,
  Recording,
} from "@/lib/api/dives";
import { dive as baseDive } from "@/test/dive-fixtures";

vi.mock("@/lib/api/dives", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/dives")>()),
  divesAPI: {
    getDiveMergeCandidates: vi.fn(),
    keepDivesSeparate: vi.fn(),
    mergeDives: vi.fn(),
  },
}));

const auth = vi.hoisted(() => ({
  unit_preferences: {} as { depth?: "metric" | "imperial" },
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { uuid: "user-1", ...auth } }),
}));

// One `toast` for the file, so a test can read what it was handed.
const toast = vi.hoisted(() => vi.fn());
vi.mock("@/components/ui/use-toast", () => ({
  useToast: () => ({ toast }),
}));

const router = { push: vi.fn() };
// Opened from a trip, which the dive a merge keeps should still lead back to.
const searchParams = new URLSearchParams("from=/trips/trip-1");
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useSearchParams: () => searchParams,
}));

const { divesAPI } = await import("@/lib/api/dives");

function recording(overrides: Partial<Recording> = {}): Recording {
  return { uuid: "r1", ordinal: 0, clock_ahead: 0, files: [], ...overrides };
}

const MINUTE = 60_000;

// A training dive one computer logged in pieces, the 10:54 piece on the page:
// dives at 10:41, 10:49, 10:54, 11:06, 11:13 and 11:26 with a few minutes at
// the surface between them, then 12:06, 35 minutes after the sixth ends.
const SESSION: [string, number, number, number][] = [
  ["10:41", 6, 5, 0],
  ["10:49", 4, 6.2, 2],
  ["10:54", 9, 8, 1],
  ["11:06", 3, 5, 3],
  ["11:13", 11, 9.1, 4],
  ["11:26", 5, 6, 2],
  ["12:06", 24, 12, 35],
];

function row(
  index: number,
  overrides: Partial<DiveMergeCandidate> = {},
): DiveMergeCandidate {
  const [clock, minutes, depth, surface] = SESSION[index];
  const [hour, minute] = clock.split(":").map(Number);
  const start = (hour * 60 + minute - (10 * 60 + 41)) * MINUTE;
  return {
    uuid: `d${210 + index}`,
    dive_number: 210 + index,
    start_time: `2026-12-03T${clock}:00+02:00`,
    max_depth: depth,
    submerged_time: minutes * 60,
    likely_same_dive: index < 6,
    surface_time_before: index === 0 ? null : surface * 60,
    start_on_axis: start,
    end_on_axis: start + minutes * MINUTE,
    clock_ahead: 0,
    device: { brand: "Shearwater", model: "Perdix 2" },
    depth_outline: { span: minutes * MINUTE, values: [100, depth * 100, 100] },
    ...overrides,
  };
}

function session(
  overrides: Partial<DiveMergeCandidates> = {},
): DiveMergeCandidates {
  return {
    dives: SESSION.map((_, index) => row(index)),
    merge_suggested: true,
    ...overrides,
  };
}

const dive = (overrides: Partial<Dive> = {}) =>
  baseDive({
    uuid: "d212",
    dive_number: 212,
    start_time: "2026-12-03T10:54:00+02:00",
    submerged_time: 540,
    recordings: [recording()],
    ...overrides,
  });

function mergeResult(
  overrides: Partial<DiveMergeResult> = {},
): DiveMergeResult {
  return {
    dive: dive({ uuid: "d210", dive_number: 210 }),
    removed_dive_uuids: ["d211", "d212", "d213", "d214", "d215"],
    ...overrides,
  };
}

// The page hands the opener to a menu item and puts the suggestion below the
// hero; a plain button and the suggestion beside it are the same thing without
// a page around them.
function page({
  openMerge,
  suggestion,
}: {
  openMerge: (() => void) | null;
  suggestion: ReactNode;
}) {
  return (
    <>
      {openMerge && <button onClick={openMerge}>Merge</button>}
      {suggestion}
    </>
  );
}

function renderAction(props: { onMerged?: () => void; dive?: Dive } = {}) {
  return render(
    <DiveMergeAction
      dive={props.dive ?? dive()}
      onMerged={props.onMerged ?? vi.fn()}
    >
      {page}
    </DiveMergeAction>,
  );
}

async function openDialog() {
  await userEvent.click(await screen.findByRole("button", { name: "Merge" }));
  return screen.getByRole("dialog");
}

// Each row's checkbox, by its start's clock time.
function box(clock: string) {
  return screen.getByRole("checkbox", { name: new RegExp(`, ${clock}, `) });
}

function checkedClocks() {
  return SESSION.map(([clock]) => clock).filter(
    (clock) => (box(clock) as HTMLInputElement).checked,
  );
}

beforeEach(() => {
  auth.unit_preferences = {};
  vi.clearAllMocks();
  vi.mocked(divesAPI.getDiveMergeCandidates).mockResolvedValue(session());
});

describe("DiveMergeAction: the menu item and the suggestion", () => {
  it("offers nothing on a dive logged by hand", async () => {
    // The API refuses a merge of a dive with no recording - Subsurface's own
    // rule - and lists none for one, so there is nothing to ask it.
    const { container } = renderAction({ dive: dive({ recordings: [] }) });

    expect(container).toBeEmptyDOMElement();
    expect(divesAPI.getDiveMergeCandidates).not.toHaveBeenCalled();
  });

  it("offers nothing when no other dive is close enough in time", async () => {
    vi.mocked(divesAPI.getDiveMergeCandidates).mockResolvedValue({
      dives: [row(2, { likely_same_dive: true, surface_time_before: null })],
      merge_suggested: false,
    });

    renderAction();

    await waitFor(() =>
      expect(divesAPI.getDiveMergeCandidates).toHaveBeenCalledWith("d212"),
    );
    expect(
      screen.queryByRole("button", { name: "Merge" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/look like one dive/)).not.toBeInTheDocument();
  });

  it("stays silent when the list cannot be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(divesAPI.getDiveMergeCandidates).mockRejectedValue(
      new Error("offline"),
    );

    const { container } = renderAction();

    await waitFor(() =>
      expect(divesAPI.getDiveMergeCandidates).toHaveBeenCalled(),
    );
    expect(container).toBeEmptyDOMElement();
    expect(toast).not.toHaveBeenCalled();
  });

  it("suggests the merge, counting the dives likely one dive", async () => {
    renderAction();

    expect(
      await screen.findByText("This dive and 5 others look like one dive"),
    ).toBeVisible();
    expect(screen.getByText("6 dives between 10:41 and 11:31.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Merge" })).toBeVisible();
  });

  it("says 1 other for a dive in two pieces", async () => {
    vi.mocked(divesAPI.getDiveMergeCandidates).mockResolvedValue({
      dives: [row(1), row(2)],
      merge_suggested: true,
    });

    renderAction();

    expect(
      await screen.findByText("This dive and 1 other look like one dive"),
    ).toBeVisible();
    expect(screen.getByText("2 dives between 10:49 and 11:03.")).toBeVisible();
  });

  it("offers Merge without suggesting it where the API does not", async () => {
    vi.mocked(divesAPI.getDiveMergeCandidates).mockResolvedValue(
      session({ merge_suggested: false }),
    );

    renderAction();

    expect(await screen.findByRole("button", { name: "Merge" })).toBeVisible();
    expect(screen.queryByText(/look like one dive/)).not.toBeInTheDocument();
  });

  it("opens the same dialog from Review and merge", async () => {
    renderAction();

    await userEvent.click(
      await screen.findByRole("button", { name: "Review and merge" }),
    );
    expect(
      within(screen.getByRole("dialog")).getByText("Merge dives"),
    ).toBeVisible();
  });

  it("takes the suggestion away once the dives are kept separate", async () => {
    vi.mocked(divesAPI.keepDivesSeparate).mockResolvedValue(
      session({ merge_suggested: false }),
    );
    renderAction();

    await userEvent.click(
      await screen.findByRole("button", { name: "Keep them separate" }),
    );

    expect(divesAPI.keepDivesSeparate).toHaveBeenCalledWith("d212");
    await waitFor(() =>
      expect(screen.queryByText(/look like one dive/)).not.toBeInTheDocument(),
    );
    expect(toast).toHaveBeenCalledWith({
      title: "Kept separate",
      description: "These dives will not be suggested for merging again.",
    });
    // Keeping them separate is about the suggestion, not the merge.
    expect(screen.getByRole("button", { name: "Merge" })).toBeVisible();
  });

  it("keeps the suggestion when keeping them separate fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(divesAPI.keepDivesSeparate).mockRejectedValue(
      new Error("offline"),
    );
    renderAction();

    await userEvent.click(
      await screen.findByRole("button", { name: "Keep them separate" }),
    );

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Error", variant: "destructive" }),
      ),
    );
    expect(
      screen.getByText("This dive and 5 others look like one dive"),
    ).toBeVisible();
  });

  it("re-reads the list when the page bumps its reload token", async () => {
    // Nothing else can re-run that read: the dive's uuid is the same string
    // after a merge it survived, and it still has recordings, so a refetched
    // dive is a new object with identical effect dependencies. Left stale, the
    // dialog goes on offering the dives it just absorbed - deleted, and a
    // second merge onto one fails - while a dive now within the hour never
    // appears.
    //
    // The token is the page's, not this component's, because the pager beside
    // it goes stale on the same event. `Harness` below is the layout's half of
    // that contract.
    vi.mocked(divesAPI.mergeDives).mockResolvedValue(
      mergeResult({
        dive: dive(),
        removed_dive_uuids: ["d213"],
      }),
    );
    vi.mocked(divesAPI.getDiveMergeCandidates).mockResolvedValueOnce({
      dives: [row(2), row(3)],
      merge_suggested: false,
    });
    // What the server says once 11:06 is gone: 12:06 is now within the hour.
    vi.mocked(divesAPI.getDiveMergeCandidates).mockResolvedValue({
      dives: [row(2), row(6, { likely_same_dive: false })],
      merge_suggested: false,
    });

    function Harness() {
      const [token, setToken] = useState(0);
      return (
        <DiveMergeAction
          dive={dive()}
          reloadToken={token}
          onMerged={() => setToken((count) => count + 1)}
        >
          {page}
        </DiveMergeAction>
      );
    }

    render(<Harness />);

    await openDialog();
    await userEvent.click(
      screen.getByRole("button", { name: "Merge 2 dives" }),
    );

    await waitFor(() =>
      expect(divesAPI.getDiveMergeCandidates).toHaveBeenCalledTimes(2),
    );

    await openDialog();
    expect(box("12:06")).toBeInTheDocument();
    expect(
      screen.queryByRole("checkbox", { name: /, 11:06, / }),
    ).not.toBeInTheDocument();
  });
});

describe("DiveMergeAction: the dialog's list", () => {
  it("lists every row, the likely pieces checked and this dive fixed", async () => {
    renderAction();
    const dialog = await openDialog();

    expect(within(dialog).getAllByRole("checkbox")).toHaveLength(7);
    expect(checkedClocks()).toEqual([
      "10:41",
      "10:49",
      "10:54",
      "11:06",
      "11:13",
      "11:26",
    ]);
    expect(box("10:54")).toBeDisabled();
    expect(within(dialog).getByText("This dive")).toBeVisible();
    expect(within(dialog).getByText("Dec 3, 2026")).toBeVisible();
  });

  it.each([
    ["metric", "8 m"],
    ["imperial", "26 ft"],
  ] as const)(
    "names a row by number, start, time in the water and a %s depth",
    async (depth, expectedDepth) => {
      auth.unit_preferences = { depth };
      renderAction();
      await openDialog();

      expect(
        screen.getByRole("checkbox", {
          name: `#212, Dec 3, 2026, 10:54, 9min · ${expectedDepth}`,
        }),
      ).toBeInTheDocument();
    },
  );

  it("leaves out a depth the dive has none of", async () => {
    vi.mocked(divesAPI.getDiveMergeCandidates).mockResolvedValue({
      dives: [row(1, { max_depth: null }), row(2)],
      merge_suggested: true,
    });
    renderAction();
    await openDialog();

    expect(
      screen.getByRole("checkbox", { name: "#211, Dec 3, 2026, 10:49, 4min" }),
    ).toBeInTheDocument();
  });

  it("states the surface time between rows, and marks where the group ends", async () => {
    renderAction();
    const dialog = await openDialog();

    expect(within(dialog).getByText("4min at the surface")).toBeVisible();
    const boundary = within(dialog).getByText("35min at the surface");
    expect(boundary.closest("[data-boundary]")).not.toBeNull();
    expect(dialog.querySelectorAll("[data-boundary]")).toHaveLength(1);
  });

  it("says less than a minute, and nothing at all for an overlap", async () => {
    vi.mocked(divesAPI.getDiveMergeCandidates).mockResolvedValue({
      dives: [
        row(1),
        row(2, { surface_time_before: 40 }),
        row(3, { surface_time_before: 0 }),
      ],
      merge_suggested: true,
    });
    renderAction();
    const dialog = await openDialog();

    expect(
      within(dialog).getByText("Less than a minute at the surface"),
    ).toBeVisible();
    expect(within(dialog).queryByText(/0min at the surface/)).toBeNull();
  });

  it("dates a row on another day than the first", async () => {
    vi.mocked(divesAPI.getDiveMergeCandidates).mockResolvedValue({
      dives: [
        row(2, { start_time: "2026-12-03T23:50:00+02:00" }),
        row(3, { start_time: "2026-12-04T00:05:00+02:00" }),
      ],
      merge_suggested: true,
    });
    renderAction();
    const dialog = await openDialog();

    const list = within(dialog).getByRole("list", { name: "Dives to merge" });
    expect(within(list).getByText("#213 · Dec 4, 2026, 00:05")).toBeVisible();
    expect(within(list).getByText("#212 · 23:50")).toBeVisible();
  });

  it("says how far a row placed by its depth line has its clock, on this dive's clock", async () => {
    // Another computer's record of this dive, its clock three days and an hour
    // ahead: laid over this dive on the axis, its own start on its own clock.
    vi.mocked(divesAPI.getDiveMergeCandidates).mockResolvedValue({
      dives: [
        row(2, {
          uuid: "d300",
          dive_number: 300,
          start_time: "2026-12-06T11:54:20+02:00",
          clock_ahead: (3 * 24 * 60 + 60) * 60 + 20,
          device: { brand: "Suunto", model: "Ocean" },
        }),
        row(2, { surface_time_before: 0 }),
      ],
      merge_suggested: true,
    });
    renderAction();

    expect(
      await screen.findByText("2 dives between 10:54 and 11:03."),
    ).toBeVisible();
    const dialog = await openDialog();
    const list = within(dialog).getByRole("list", { name: "Dives to merge" });
    expect(within(dialog).getByText("Dec 3, 2026")).toBeVisible();
    expect(within(list).getByText("#300 · Dec 6, 2026, 11:54")).toBeVisible();
    expect(within(list).getByText("#212 · 10:54")).toBeVisible();
    expect(within(list).getAllByText("9min · 8 m")).toHaveLength(2);
    expect(
      within(list).getByText("Suunto Ocean · clock 3 days and 1 hour ahead"),
    ).toBeVisible();
    expect(within(list).getByText("Shearwater Perdix 2")).toBeVisible();
    expect(
      within(dialog).getByRole("img", {
        name: "The checked dives on one time axis, 10:54 to 11:03",
      }),
    ).toBeInTheDocument();
  });

  it("labels each row with its computer where they differ", async () => {
    vi.mocked(divesAPI.getDiveMergeCandidates).mockResolvedValue({
      dives: [
        row(0),
        row(1, { device: { brand: "Suunto", model: "Ocean" } }),
        row(2),
      ],
      merge_suggested: true,
    });
    renderAction();
    const dialog = await openDialog();

    const list = within(dialog).getByRole("list", { name: "Dives to merge" });
    expect(within(list).getAllByText("Shearwater Perdix 2")).toHaveLength(2);
    expect(within(list).getByText("Suunto Ocean")).toBeVisible();
  });

  it("names no computer where every row has the same one", async () => {
    renderAction();
    const dialog = await openDialog();

    expect(within(dialog).queryByText(/Perdix/)).toBeNull();
  });
});

describe("DiveMergeAction: the checked rows are a span", () => {
  it("unchecking a later row drops every row after it", async () => {
    renderAction();
    await openDialog();

    await userEvent.click(box("11:06"));

    expect(checkedClocks()).toEqual(["10:41", "10:49", "10:54"]);
    expect(screen.getByText("3 dives become dive #210")).toBeVisible();
  });

  it("unchecking an earlier row drops every row before it", async () => {
    renderAction();
    await openDialog();

    await userEvent.click(box("10:49"));

    expect(checkedClocks()).toEqual(["10:54", "11:06", "11:13", "11:26"]);
    expect(screen.getByText("4 dives become dive #212")).toBeVisible();
  });

  it("checking a row further out takes every row between", async () => {
    renderAction();
    await openDialog();

    await userEvent.click(box("11:06"));
    await userEvent.click(box("12:06"));

    expect(checkedClocks()).toHaveLength(7);
    expect(screen.getByText("7 dives become dive #210")).toBeVisible();
  });

  it("asks for one more dive with this one alone checked", async () => {
    renderAction();
    await openDialog();

    await userEvent.click(box("10:49"));
    await userEvent.click(box("11:06"));

    expect(checkedClocks()).toEqual(["10:54"]);
    expect(
      screen.getByText("Pick at least one more dive to merge."),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Merge dives" })).toBeDisabled();
  });

  it("opens with this dive alone checked where it is likely no other", async () => {
    // A freedive among scuba dives: listed and pickable, never picked for the
    // diver.
    vi.mocked(divesAPI.getDiveMergeCandidates).mockResolvedValue({
      dives: [
        row(1, { likely_same_dive: false }),
        row(2, { likely_same_dive: true }),
        row(3, { likely_same_dive: false }),
      ],
      merge_suggested: false,
    });
    renderAction();
    await openDialog();

    expect(
      screen
        .getAllByRole("checkbox")
        .filter((input) => (input as HTMLInputElement).checked),
    ).toHaveLength(1);
  });
});

describe("DiveMergeAction: the result and the merge", () => {
  it("adds up what the checked rows become", async () => {
    renderAction();
    const dialog = await openDialog();

    expect(within(dialog).getByText("6 dives become dive #210")).toBeVisible();
    expect(
      within(dialog).getByText(
        "38min in the water · 12min at the surface · 9 m",
      ),
    ).toBeVisible();
    expect(
      within(dialog).getByRole("img", {
        name: "The checked dives on one time axis, 10:41 to 11:31",
      }),
    ).toBeInTheDocument();
  });

  it("draws every checked dive the lane's full depth, on one depth scale", async () => {
    // As one chart with gaps: the 9.1 m dive's deepest slice reaches the
    // lane's foot and the 5 m dive's stops five-ninths of the way down, rather
    // than each curve filling a block of its own height.
    renderAction();
    const dialog = await openDialog();
    const line = (uuid: string) => {
      const block = dialog.querySelector<HTMLElement>(`[data-dive="${uuid}"]`);
      expect(block?.style.height).toBe("");
      return block?.querySelectorAll("path")[1]?.getAttribute("d");
    };

    expect(line("d214")).toContain(" 50,100 ");
    expect(line("d210")).toContain(" 50,54.95 ");
  });

  it("states the time in the water for each computer where there are several", async () => {
    vi.mocked(divesAPI.getDiveMergeCandidates).mockResolvedValue({
      dives: [
        row(1),
        row(2, {
          device: { brand: "Suunto", model: "Ocean" },
          surface_time_before: 0,
        }),
      ],
      merge_suggested: true,
    });
    renderAction();
    const dialog = await openDialog();

    expect(
      within(dialog).getByText(
        "4min in the water on Shearwater Perdix 2 · 9min in the water on Suunto Ocean · 8 m",
      ),
    ).toBeVisible();
  });

  it("says what moves and how many dives are deleted for good", async () => {
    // The natural reading of a merge is that everything comes along. CNS and OTU
    // are each device's own running accounting rather than a per-dive quantity
    // that can be added up, so every recording keeps its own.
    renderAction();
    const dialog = await openDialog();

    expect(
      within(dialog).getByText(
        "Recordings, cylinders, sites, gear, species, people, tags and notes all move to dive #210, the earliest. The other 5 dives are deleted for good. Each recording keeps its own oxygen-exposure readings rather than having them combined.",
      ),
    ).toBeVisible();

    await userEvent.click(box("10:49"));
    await userEvent.click(box("11:13"));
    expect(
      within(dialog).getByText(/The other dive is deleted for good\./),
    ).toBeVisible();
  });

  it("merges every checked dive in one request and goes to the survivor", async () => {
    // Which one survives is the server's answer - the earliest dive - and the
    // uuids merged away stop resolving, so a page that stayed put would 404 on
    // its next reload.
    vi.mocked(divesAPI.mergeDives).mockResolvedValue(mergeResult());
    const onMerged = vi.fn();
    renderAction({ onMerged });
    await openDialog();

    await userEvent.click(
      screen.getByRole("button", { name: "Merge 6 dives" }),
    );

    expect(divesAPI.mergeDives).toHaveBeenCalledWith([
      "d210",
      "d211",
      "d212",
      "d213",
      "d214",
      "d215",
    ]);
    await waitFor(() =>
      expect(router.push).toHaveBeenCalledWith(
        "/dives/d210?from=%2Ftrips%2Ftrip-1",
      ),
    );
    expect(toast).toHaveBeenCalledWith({
      title: "6 dives merged",
      description: "They are now dive #210.",
    });
    expect(onMerged).not.toHaveBeenCalled();
  });

  it("follows the answer where it differs from the forecast", async () => {
    // The first checked row is the page's forecast of the survivor; the
    // answer is the fact.
    vi.mocked(divesAPI.mergeDives).mockResolvedValue(
      mergeResult({
        dive: dive({ uuid: "d213", dive_number: 213 }),
        removed_dive_uuids: ["d210", "d211"],
      }),
    );
    renderAction();
    await openDialog();
    await userEvent.click(box("11:13"));

    await userEvent.click(
      screen.getByRole("button", { name: "Merge 4 dives" }),
    );

    await waitFor(() =>
      expect(router.push).toHaveBeenCalledWith(
        "/dives/d213?from=%2Ftrips%2Ftrip-1",
      ),
    );
    expect(toast).toHaveBeenCalledWith({
      title: "3 dives merged",
      description: "They are now dive #213.",
    });
  });

  it("re-reads in place when this dive is the one that survived", async () => {
    vi.mocked(divesAPI.mergeDives).mockResolvedValue(
      mergeResult({ dive: dive(), removed_dive_uuids: ["d213"] }),
    );
    const onMerged = vi.fn();
    renderAction({ onMerged });
    await openDialog();
    await userEvent.click(box("10:49"));
    await userEvent.click(box("11:13"));

    await userEvent.click(
      screen.getByRole("button", { name: "Merge 2 dives" }),
    );

    expect(divesAPI.mergeDives).toHaveBeenCalledWith(["d212", "d213"]);
    await waitFor(() => expect(onMerged).toHaveBeenCalled());
    expect(router.push).not.toHaveBeenCalled();
  });

  it("holds the rows still while the merge is in flight", async () => {
    let finish: (result: DiveMergeResult) => void = () => {};
    vi.mocked(divesAPI.mergeDives).mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    renderAction();
    const dialog = await openDialog();

    await userEvent.click(
      screen.getByRole("button", { name: "Merge 6 dives" }),
    );

    for (const input of within(dialog).getAllByRole("checkbox")) {
      expect(input).toBeDisabled();
    }
    expect(
      screen.getByRole("button", { name: "Merge 6 dives" }),
    ).toBeDisabled();
    finish(mergeResult());
    await waitFor(() => expect(router.push).toHaveBeenCalled());
  });

  it("stays open with its rows as they were when the merge fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(divesAPI.mergeDives).mockRejectedValue(new Error("offline"));
    renderAction();
    await openDialog();
    await userEvent.click(box("11:13"));

    await userEvent.click(
      screen.getByRole("button", { name: "Merge 4 dives" }),
    );

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Error", variant: "destructive" }),
      ),
    );
    expect(screen.getByRole("dialog")).toBeVisible();
    expect(checkedClocks()).toEqual(["10:41", "10:49", "10:54", "11:06"]);
    expect(router.push).not.toHaveBeenCalled();
  });
});
