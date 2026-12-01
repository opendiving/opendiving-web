import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Header } from "./header";
import type { User } from "@/lib/api/auth";
import { unitPreset } from "@/lib/units";
import { PARTNER_APPS } from "@/lib/partners";

// Returned by identity rather than rebuilt per call - the real `AuthContext`
// holds this in state, and a fresh object per render is the shape that has
// looped page tests here before. See "A shared mock response object hides a
// render loop" in DECISIONS.md.
const stable = vi.hoisted(() => ({
  auth: {
    user: null as User | null,
    isAuthenticated: true,
    isLoading: false,
    signOut: vi.fn(),
  },
  instanceConfig: {
    config: { project_operated: true } as { project_operated: boolean } | null,
    isLoading: false,
  },
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => stable.auth,
}));

// The project's own instance by default, the one copy that lists partner apps.
vi.mock("@/hooks/useInstanceConfig", () => ({
  useInstanceConfig: () => stable.instanceConfig,
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/home",
  useSearchParams: () => new URLSearchParams(),
}));

// The header only asks this context for the "+" menu's opener, and nothing in
// these tests presses it.
vi.mock("@/components/layout/quick-create", () => ({
  useQuickCreate: () => vi.fn(),
}));

// The bell's own reads are `notifications-menu.render.test.tsx`'s subject; here it
// only has to be in its place.
vi.mock("@/hooks/useNotifications", () => ({
  useNotifications: () => ({
    isLoaded: true,
    serviceDue: { rows: [], truncated: false, failed: false },
    renewals: { rows: [], truncated: false, failed: false },
    policiesFailed: false,
    count: 0,
    reload: vi.fn(),
  }),
}));

const diver = (overrides: Partial<User> = {}): User => ({
  uuid: "user-1",
  name: "Sam Reef",
  username: "samreef",
  email: "sam@example.com",
  unit_preferences: unitPreset("metric"),
  dive_form_hidden_fields: [],
  dive_form_preset_uuid: null,
  ...overrides,
});

// Opens the account dropdown and returns its menu.
const openAccountMenu = async () => {
  render(<Header />);
  await userEvent.click(screen.getByRole("button", { name: "Account menu" }));
  return screen.findByRole("menu");
};

// Every row of an open menu, with each separator as "---".
const menuRows = (menu: HTMLElement) =>
  Array.from(
    menu.querySelectorAll('[role="menuitem"], [role="separator"]'),
  ).map((row) =>
    row.getAttribute("role") === "separator" ? "---" : (row.textContent ?? ""),
  );

// The burger's panel stays mounted while shut, hidden by the stylesheet this
// file does not load, so it is found by id rather than by role.
const burger = () => document.getElementById("mobile-menu")!;
const burgerRows = () =>
  Array.from(burger().querySelectorAll("a, hr")).map((row) =>
    row.tagName === "HR" ? "---" : (row.textContent ?? ""),
  );
// The partner rows' text, name then description, as `textContent` reads them.
const partnerRows = PARTNER_APPS.map((p) => `${p.name}${p.description}`);

const barNav = () =>
  screen.getAllByRole("navigation").find((nav) => !burger().contains(nav))!;

beforeEach(() => {
  stable.auth.isAuthenticated = true;
  stable.auth.user = diver();
  stable.instanceConfig.config = { project_operated: true };
});

describe("the notifications bell", () => {
  it("sits directly left of the account avatar", () => {
    render(<Header />);

    const names = screen
      .getAllByRole("button")
      .map((button) => button.getAttribute("aria-label"));
    expect(names.indexOf("Account menu")).toBe(
      names.indexOf("Notifications") + 1,
    );
  });

  it("is not offered to a signed-out visitor", () => {
    stable.auth.isAuthenticated = false;
    stable.auth.user = null;

    render(<Header />);

    expect(
      screen.queryByRole("button", { name: /^Notifications/ }),
    ).not.toBeInTheDocument();
  });
});

describe("the Admin entry", () => {
  it("ends the app's pages in More and the burger for a superuser, ruled off from the rest", async () => {
    stable.auth.user = diver({ is_superuser: true });
    render(<Header />);

    expect(burgerRows().slice(-5)).toEqual([
      "---",
      "Admin",
      "---",
      ...partnerRows,
    ]);
    expect(
      within(burger()).getByRole("link", { name: "Admin" }),
    ).toHaveAttribute("href", "/admin");

    await userEvent.click(screen.getByRole("button", { name: "More" }));
    const menu = await screen.findByRole("menu");
    expect(menuRows(menu).slice(-4)).toEqual(["Admin", "---", ...partnerRows]);
  });

  it("is not offered to an ordinary diver", () => {
    stable.auth.user = diver({ is_superuser: false });
    render(<Header />);

    expect(burgerRows()).not.toContain("Admin");
  });

  it("is not offered when the API never sent the field", () => {
    // An instance one version behind omits `is_superuser` entirely, and an
    // absent field must not read as a yes - this is the entry that opens a door.
    stable.auth.user = diver();
    render(<Header />);

    expect(burgerRows()).not.toContain("Admin");
    expect(burgerRows()).toContain("Contacts");
  });
});

describe("the account menu's Check-in entry", () => {
  it("comes first, ruled off from the rest", async () => {
    const menu = await openAccountMenu();

    expect(menuRows(menu).slice(0, 4)).toEqual([
      "---",
      "Check-in",
      "---",
      "Import",
    ]);
    expect(
      within(menu).getByRole("menuitem", { name: "Check-in" }),
    ).toHaveAttribute("href", "/checkin");
  });
});

describe("the account menu's Settings entry", () => {
  it("links to the first section rather than through the redirect", async () => {
    await openAccountMenu();

    expect(screen.getByRole("menuitem", { name: /Settings/ })).toHaveAttribute(
      "href",
      "/settings/account",
    );
  });
});

describe("Import", () => {
  it("puts Import last in the create menu and above Settings in the account menu", async () => {
    render(<Header />);
    await userEvent.click(screen.getByRole("button", { name: "Create new" }));
    const createMenu = await screen.findByRole("menu");

    const createRows = menuRows(createMenu);
    expect(createRows.slice(-2)).toEqual(["---", "Import dives"]);
    expect(
      within(createMenu).getByRole("menuitem", { name: "Import dives" }),
    ).toHaveAttribute("href", expect.stringMatching(/^\/import/));

    await userEvent.keyboard("{Escape}");
    await userEvent.click(screen.getByRole("button", { name: "Account menu" }));
    const accountMenu = await screen.findByRole("menu");

    expect(
      within(accountMenu).getByRole("menuitem", { name: "Import" }),
    ).toHaveAttribute("href", expect.stringMatching(/^\/import/));
    expect(
      within(accountMenu).queryByRole("menuitem", { name: "Export" }),
    ).not.toBeInTheDocument();
  });
});

describe("the account menu's grouping", () => {
  it("holds the account and none of the record pages", async () => {
    const menu = await openAccountMenu();

    const rows = menuRows(menu);
    expect(rows.slice(0, rows.indexOf("Settings") + 1)).toEqual([
      "---",
      "Check-in",
      "---",
      "Import",
      "Settings",
    ]);
    for (const page of [
      "Home",
      "Trips",
      "Dives",
      "Dive Sites",
      "Aquatic Life",
      "Gear",
      "Certifications",
      "Courses",
      "People",
      "Contacts",
    ]) {
      expect(rows).not.toContain(page);
    }
  });
});

describe("the bar", () => {
  it("lists the most used pages in order, then More", () => {
    render(<Header />);

    const nav = barNav();
    const links = within(nav).getAllByRole("link");
    expect(links.map((link) => link.textContent)).toEqual([
      "Home",
      "Trips",
      "Dives",
      "Dive Sites",
      "Aquatic Life",
      "Gear",
      "Certifications",
    ]);
    // Gear and Certifications join the bar from `lg` only.
    for (const link of links.slice(0, 5))
      expect(link).not.toHaveClass("hidden");
    for (const link of links.slice(5)) expect(link).toHaveClass("hidden");
    expect(
      within(nav).getByRole("button", { name: "More" }),
    ).toBeInTheDocument();
  });

  it("marks the current page", () => {
    render(<Header />);

    // The mocked path is /home, which the bar holds, so More stays plain.
    const nav = barNav();
    const home = within(nav).getByRole("link", { name: "Home" });
    expect(home).toHaveAttribute("aria-current", "page");
    expect(home).toHaveClass("text-coral");
    expect(within(nav).getByRole("button", { name: "More" })).toHaveClass(
      "text-foreground",
    );
  });
});

describe("the More menu", () => {
  it("lists the record pages the bar leaves out, unruled", async () => {
    render(<Header />);
    await userEvent.click(screen.getByRole("button", { name: "More" }));
    const menu = await screen.findByRole("menu");

    expect(menuRows(menu)).toEqual([
      "Gear",
      "Certifications",
      "Courses",
      "People",
      "Contacts",
      "---",
      ...partnerRows,
    ]);
    // Gear and Certifications are in the bar from `lg`, so More drops them there.
    expect(within(menu).getByRole("menuitem", { name: "Gear" })).toHaveClass(
      "lg:hidden",
    );
    expect(
      within(menu).getByRole("menuitem", { name: "Courses" }),
    ).not.toHaveClass("lg:hidden");
  });
});

describe("the partner apps", () => {
  it("close More, DiveCalc first, each opening the partner's site in a new tab", async () => {
    render(<Header />);
    await userEvent.click(screen.getByRole("button", { name: "More" }));
    const menu = await screen.findByRole("menu");

    expect(within(menu).getByText("Partner apps")).toBeInTheDocument();
    const divecalc = within(menu).getByRole("menuitem", { name: /^DiveCalc/ });
    expect(divecalc).toHaveAttribute(
      "href",
      "https://www.divecalc.app/?utm_source=opendiving&utm_medium=referral&utm_campaign=partner_apps",
    );
    expect(divecalc).toHaveAttribute("target", "_blank");
    expect(divecalc.querySelector("img")).toHaveAttribute(
      "src",
      "/partners/divecalc.svg",
    );
    expect(
      within(menu).getByRole("menuitem", { name: /^marola/ }),
    ).toHaveAttribute("href", "https://marola.dev/");
  });

  it("close the burger, after a rule", () => {
    render(<Header />);

    expect(burgerRows().slice(-3)).toEqual(["---", ...partnerRows]);
    expect(within(burger()).getByText("Partner apps")).toBeInTheDocument();
  });

  it.each([
    ["a self-hoster's instance", { project_operated: false }],
    ["an instance whose config is unknown", null],
  ])("are not listed on %s", async (_, config) => {
    stable.instanceConfig.config = config;
    render(<Header />);

    expect(burgerRows().slice(-1)).toEqual(["Contacts"]);
    expect(within(burger()).queryByText("Partner apps")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "More" }));
    const menu = await screen.findByRole("menu");
    expect(menuRows(menu).slice(-1)).toEqual(["Contacts"]);
    expect(within(menu).queryByText("Partner apps")).toBeNull();
  });
});

describe("the brand link", () => {
  it("goes to the Home page when signed in", () => {
    render(<Header />);

    expect(screen.getByRole("link", { name: "OpenDiving" })).toHaveAttribute(
      "href",
      "/home",
    );
  });

  it("goes to the landing page when signed out", () => {
    stable.auth.isAuthenticated = false;
    stable.auth.user = null;

    render(<Header />);

    expect(screen.getByRole("link", { name: "OpenDiving" })).toHaveAttribute(
      "href",
      "/",
    );
  });
});

describe("the mobile menu", () => {
  it("lists every destination, grouped", () => {
    render(<Header />);

    expect(burgerRows()).toEqual([
      "Home",
      "---",
      "Trips",
      "Dives",
      "Dive Sites",
      "Aquatic Life",
      "---",
      "Gear",
      "Certifications",
      "Courses",
      "People",
      "Contacts",
      "---",
      ...partnerRows,
    ]);
    expect(
      within(burger()).getByRole("link", { name: "Home" }),
    ).toHaveAttribute("aria-current", "page");
  });

  it("opens and closes on the burger", async () => {
    render(<Header />);
    const toggle = screen.getByRole("button", { name: "Open menu" });

    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(burger()).toHaveClass("visible");

    await userEvent.click(screen.getByRole("button", { name: "Close menu" }));
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(burger()).toHaveClass("invisible");
  });

  it("locks the page behind it while open", async () => {
    render(<Header />);
    const toggle = screen.getByRole("button", { name: "Open menu" });

    await userEvent.click(toggle);
    expect(document.documentElement.style.overflow).toBe("hidden");

    await userEvent.click(toggle);
    expect(document.documentElement.style.overflow).toBe("");
  });

  it("lets a choice in the header's own menus through while it is open", async () => {
    render(<Header />);
    const toggle = screen.getByRole("button", { name: "Open menu" });
    await userEvent.click(toggle);
    await userEvent.click(screen.getByRole("button", { name: "Account menu" }));
    const accountMenu = await screen.findByRole("menu");

    await userEvent.click(
      within(accountMenu).getByRole("menuitem", { name: "Sign out" }),
    );

    expect(stable.auth.signOut).toHaveBeenCalled();
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  });
});
