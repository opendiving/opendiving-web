import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import DiveDetailLayout from "./layout";
import { useDiveDetail } from "@/components/dives/dive-detail-context";
import type { Dive } from "@/lib/api/dives";
import type { Trip } from "@/lib/api/trips";

// The layout resolves the dive's trip and course, and it is the one piece of this
// page that outlives a step. That is what these cover: held plainly, the resolved
// trip would survive into the *next* dive's render, and the sidebar draws it as a
// live `<Link>` - so a step across a trip boundary would offer a click through to
// the trip of the dive you just left, with nothing dimmed to say the page was
// still settling. See "`dives/(detail)/layout.tsx` owns the dive fetch, so a step
// keeps the page mounted" in DECISIONS.md.

const dive = vi.hoisted(() => ({
  current: null as Dive | null,
  isLoading: false,
}));

vi.mock("@/hooks/useResource", () => ({
  useResource: () => ({
    resource: dive.current,
    isLoading: dive.isLoading,
    refetch: vi.fn(),
    setResource: vi.fn(),
    id: dive.current?.uuid ?? "",
  }),
}));

vi.mock("@/hooks/useAuthGuard", () => ({
  useAuthGuard: () => ({
    user: { uuid: "user-1" },
    isAuthenticated: true,
    isLoading: false,
  }),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useParams: () => ({ id: dive.current?.uuid ?? "" }),
  usePathname: () => `/dives/${dive.current?.uuid ?? ""}`,
  useSearchParams: () => new URLSearchParams(),
}));

// The hero's figures read the diver's units, and its map is covered where it
// lives.
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { uuid: "user-1" } }),
}));
vi.mock("@/components/map/map-backdrop", () => ({
  MapBackdrop: () => null,
  useMapTiles: () => true,
}));

// Rendered inside the hero; its own behaviour belongs to
// `dive-neighbor-nav.render.test.tsx`. The token it is handed is this file's
// business, though - see the reload test below.
const navTokens = vi.hoisted(() => ({ seen: [] as (number | undefined)[] }));

// `Array.prototype.at` is outside this project's `lib` target, so `tsc` refuses
// it even though every runtime here has it. Indexing is the portable spelling.
function last(values: (number | undefined)[]): number | undefined {
  return values[values.length - 1];
}
vi.mock("@/components/dives/dive-neighbor-nav", () => ({
  DiveNeighborNav: ({ reloadToken }: { reloadToken?: number }) => {
    navTokens.seen.push(reloadToken);
    return null;
  },
}));

// Same: the merge action's own behaviour is its file's. What belongs here is
// that the page answers its `onMerged` by moving the token both components read.
const merge = vi.hoisted(() => ({
  onMerged: null as null | (() => void),
  tokens: [] as (number | undefined)[],
}));
vi.mock("@/components/dives/dive-merge-action", () => ({
  DiveMergeAction: ({
    onMerged,
    reloadToken,
    children,
  }: {
    onMerged: () => void;
    reloadToken?: number;
    children: (merge: { openMerge: null; suggestion: null }) => React.ReactNode;
  }) => {
    merge.onMerged = onMerged;
    merge.tokens.push(reloadToken);
    return children({ openMerge: null, suggestion: null });
  },
}));

const getTrip = vi.fn();
vi.mock("@/lib/api/trips", () => ({
  tripsAPI: { getTrip: (...a: string[]) => getTrip(...a) },
}));
vi.mock("@/lib/api/courses", () => ({ coursesAPI: { getCourse: vi.fn() } }));

function makeDive(overrides: Partial<Dive> = {}): Dive {
  return {
    uuid: "dive-a",
    dive_number: 458,
    start_time: "2025-10-25T10:04:47+02:00",
    submerged_time: 2700,
    created_at: "2025-10-26T08:00:00+02:00",
    user_uuid: "user-1",
    notes: "",
    dive_sites: [],
    gear_items: [],
    mixtures: [],
    ...overrides,
  };
}

function trip(uuid: string, name: string): Trip {
  return { uuid, name } as Trip;
}

// Reports what the layout is currently handing down, which is the whole contract
// between it and the page.
function Probe() {
  const { dive: shown, trip: shownTrip } = useDiveDetail();
  return (
    <div
      data-testid="probe"
      data-dive={shown.uuid}
      data-trip={shownTrip?.uuid ?? ""}
    />
  );
}

function probe() {
  return screen.getByTestId("probe");
}

describe("the dive detail layout's trip lookup", () => {
  beforeEach(() => {
    getTrip.mockReset();
    dive.isLoading = false;
  });

  it("hands the page the trip once it resolves", async () => {
    dive.current = makeDive({ trip_uuid: "trip-dahab" });
    getTrip.mockResolvedValue(trip("trip-dahab", "Dahab 2025 (October)"));

    render(
      <DiveDetailLayout>
        <Probe />
      </DiveDetailLayout>,
    );

    await waitFor(() =>
      expect(probe()).toHaveAttribute("data-trip", "trip-dahab"),
    );
  });

  it("drops the previous dive's trip the instant the next dive lands", async () => {
    // The step that crosses a trip boundary. The new dive is on screen a whole
    // round trip before its own trip is known, and for that window the honest
    // answer is "no trip yet" - not the last one, which is a link somewhere the
    // diver is no longer looking.
    dive.current = makeDive({ uuid: "dive-a", trip_uuid: "trip-dahab" });
    getTrip.mockResolvedValue(trip("trip-dahab", "Dahab 2025 (October)"));

    const { rerender } = render(
      <DiveDetailLayout>
        <Probe />
      </DiveDetailLayout>,
    );
    await waitFor(() =>
      expect(probe()).toHaveAttribute("data-trip", "trip-dahab"),
    );

    // The next dive lands, in a different trip, whose name is not known yet.
    let resolveSecond: (value: Trip) => void = () => {};
    getTrip.mockReturnValue(
      new Promise<Trip>((resolve) => {
        resolveSecond = resolve;
      }),
    );
    dive.current = makeDive({
      uuid: "dive-b",
      dive_number: 460,
      trip_uuid: "trip-red-sea",
    });
    rerender(
      <DiveDetailLayout>
        <Probe />
      </DiveDetailLayout>,
    );

    expect(probe()).toHaveAttribute("data-dive", "dive-b");
    expect(probe()).toHaveAttribute("data-trip", "");

    resolveSecond(trip("trip-red-sea", "Red Sea 2025, MV Legend"));
    await waitFor(() =>
      expect(probe()).toHaveAttribute("data-trip", "trip-red-sea"),
    );
  });

  it("keeps the trip across a step that stays inside it", async () => {
    // The common case - a diver reading one trip front to back. The trip the
    // outgoing dive named is the one the incoming dive names, so the row it
    // already has is still correct: no blank, and no second lookup for an
    // answer that has not changed.
    dive.current = makeDive({ uuid: "dive-a", trip_uuid: "trip-dahab" });
    getTrip.mockResolvedValue(trip("trip-dahab", "Dahab 2026"));

    const { rerender } = render(
      <DiveDetailLayout>
        <Probe />
      </DiveDetailLayout>,
    );
    await waitFor(() =>
      expect(probe()).toHaveAttribute("data-trip", "trip-dahab"),
    );
    expect(getTrip).toHaveBeenCalledTimes(1);

    dive.current = makeDive({
      uuid: "dive-b",
      dive_number: 492,
      trip_uuid: "trip-dahab",
    });
    rerender(
      <DiveDetailLayout>
        <Probe />
      </DiveDetailLayout>,
    );

    expect(probe()).toHaveAttribute("data-dive", "dive-b");
    expect(probe()).toHaveAttribute("data-trip", "trip-dahab");
    expect(getTrip).toHaveBeenCalledTimes(1);
  });

  it("drops the trip when the next dive has none at all", async () => {
    dive.current = makeDive({ uuid: "dive-a", trip_uuid: "trip-dahab" });
    getTrip.mockResolvedValue(trip("trip-dahab", "Dahab 2026"));

    const { rerender } = render(
      <DiveDetailLayout>
        <Probe />
      </DiveDetailLayout>,
    );
    await waitFor(() =>
      expect(probe()).toHaveAttribute("data-trip", "trip-dahab"),
    );

    dive.current = makeDive({ uuid: "dive-b", dive_number: 12 });
    rerender(
      <DiveDetailLayout>
        <Probe />
      </DiveDetailLayout>,
    );

    expect(probe()).toHaveAttribute("data-trip", "");
  });
});

describe("DiveDetailLayout's neighbour reload token", () => {
  beforeEach(() => {
    navTokens.seen.length = 0;
    merge.tokens.length = 0;
    merge.onMerged = null;
  });

  it("moves one token that both neighbour readers see", async () => {
    // The two components on this page that read the dives around this one -
    // the pager's neighbours and the merge action's list - go stale on the
    // same event and cannot notice it themselves: a merge this
    // dive survived soft-deletes the dive it absorbed while leaving the uuid on
    // screen unchanged, so neither effect re-runs. The page is the only party
    // that knows, which is why the signal is owned here rather than in either
    // of them - and why it has to reach *both*. Reaching only the merge action
    // leaves the pager with a live arrow onto a dive that no longer resolves.
    dive.current = makeDive();
    render(
      <DiveDetailLayout>
        <div />
      </DiveDetailLayout>,
    );

    const before = last(navTokens.seen);
    expect(before).toBe(last(merge.tokens));

    await act(async () => {
      merge.onMerged?.();
    });

    await waitFor(() => expect(last(navTokens.seen)).not.toBe(before));
    expect(last(navTokens.seen)).toBe(last(merge.tokens));
  });
});

describe("the dive delete confirmation", () => {
  it("names the files that deleting the dive destroys", async () => {
    // The dive row is only soft-deleted, but its recordings and every stored
    // dive-computer file are hard-deleted and their blobs unlinked - so the
    // files are the part of this a diver cannot get back, and the prompt used
    // to say nothing but "This action cannot be undone". The claim is asserted
    // here rather than against the constant because what can regress is the
    // wiring: the string reaches the dialog through `useDeleteResource`'s
    // `confirmMessage`, and a page that stopped passing it would still render a
    // perfectly plausible dialog with no description at all.
    dive.current = makeDive();

    render(
      <DiveDetailLayout>
        <div />
      </DiveDetailLayout>,
    );

    await userEvent.click(screen.getByRole("button", { name: "More actions" }));
    await userEvent.click(
      await screen.findByRole("menuitem", { name: "Delete" }),
    );

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent(/dive-computer files you imported/);
    expect(dialog).toHaveTextContent(/permanently deleted/);
  });
});
