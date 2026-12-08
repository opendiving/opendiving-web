import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import PrivacyPage from "./page";
import { PROJECT_OPERATOR } from "@/lib/operator";

// §10's counts are prose, and prose is what goes stale. `lib/storage-keys.test.ts`
// already guarantees that every key production code writes is *listed* here; what it
// cannot see is that the sentences above and below the list still agree with its
// length - "Nine entries", "Seven of those nine are covered", "Two are not covered".
// All three are spelled as words, which is how a sweep for numerals misses every one
// of them.
//
// The split below is the one the device-memory switch makes, and its "cannot" side
// is empty: §10.3 offers a control that reaches every covered key. The last test in
// this block is what holds that - a sentence claiming no control exists is the
// specific thing this section must not say.
//
// This is also where the section's conditional half is pinned. §4.14 and the Google
// storage key exist only where an instance has Google sign-in configured, so every
// count here has two correct answers rather than one, and an instance that has not
// turned Google on must not read as though it had.
//
// The other instance-dependent halves are the operator block, the join-link
// sentences and the map tiles, all mocked at the module that asks the API rather
// than at `fetch`: what the page branches on is the booleans that function returns,
// and staging a response body here would be testing `config.server.ts` a second time
// in the wrong file.
const { runtimeConfig, readLegalPageConfig } = vi.hoisted(() => ({
  runtimeConfig: vi.fn(),
  readLegalPageConfig: vi.fn(),
}));
vi.mock("@/lib/runtime-config", () => ({ runtimeConfig }));
vi.mock("@/lib/api/config.server", () => ({ readLegalPageConfig }));

// `await PrivacyPage()` rather than `render(<PrivacyPage />)`: the page is an async
// Server Component, and React Testing Library renders elements rather than awaiting
// them - handed the component directly it renders a promise and finds an empty page.
async function renderPage({
  google,
  projectOperated = false,
  joinLinks = false,
  mapTiles = false,
  diveConditions = false,
  commonsPrimary = false,
}: {
  google: boolean;
  projectOperated?: boolean;
  joinLinks?: boolean;
  mapTiles?: boolean;
  diveConditions?: boolean;
  commonsPrimary?: boolean;
}) {
  runtimeConfig.mockReturnValue({
    googleClientId: google ? "abc.apps.googleusercontent.com" : undefined,
  });
  readLegalPageConfig.mockResolvedValue({
    projectOperated,
    joinLinks,
    mapTiles,
    diveConditions,
    commonsPrimary,
  });
  render(await PrivacyPage());
}

// Every list on this page that a section's own prose counts or closes over sits
// two elements after its heading: the heading, the sentence introducing the list,
// then the list. §10.2's is the disclosure list; the rest are the ones below.
function listAfterHeading(heading: RegExp): string[] {
  const found = screen.getByText(heading);
  const list = found.nextElementSibling?.nextElementSibling;
  expect(list?.tagName).toBe("UL");
  return [...list!.querySelectorAll("li")].map((li) => li.textContent ?? "");
}

function storageEntries(): string[] {
  return listAfterHeading(/10\.2 Preferences Remembered on This Device/);
}

const NUMBER_WORDS = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
];

beforeEach(() => {
  vi.clearAllMocks();
});

describe.each([
  ["with Google sign-in configured", true],
  ["without Google sign-in", false],
])("§10 %s", (_label, google) => {
  it("counts the entries it actually lists", async () => {
    await renderPage({ google });

    const listed = storageEntries().length;
    expect(
      screen.getByText(
        new RegExp(`${NUMBER_WORDS[listed]} entries in your browser`, "i"),
      ),
    ).toBeInTheDocument();
  });

  // The other two counts have to add up to the same total: the ones the switch
  // clears and suppresses, plus the ones it deliberately leaves alone.
  it("splits that same total between what the switch covers and what it does not", async () => {
    await renderPage({ google });

    const listed = storageEntries().length;
    // One constant, spelled into both regexes below: the earlier shape wrote the
    // word out in the first and the numeral in the second, which is two places for
    // the same figure to be wrong in. It does not vary with the Google
    // configuration - the key that appears and disappears with it is an excluded
    // one - so the conditional half of the page lands entirely on the remainder.
    const covered = 7;
    expect(
      screen.getByText(
        new RegExp(
          `${NUMBER_WORDS[covered]} of those ${NUMBER_WORDS[listed]} are covered`,
          "i",
        ),
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        new RegExp(`^${NUMBER_WORDS[listed - covered]} are not covered`, "i"),
      ),
    ).toBeInTheDocument();
  });

  // The half no count can pin: each of these sentences denies a control §10.3
  // describes, and re-introducing any of them is the way this section goes wrong
  // about its own software.
  it.each([
    [/offers no control/i],
    [/does not yet give you one/i],
    [/cannot even be changed/i],
    [/separate piece of work already planned/i],
    [/which of these you can switch off, and which you cannot/i],
  ])("no longer says %s", async (claim) => {
    await renderPage({ google });

    expect(screen.queryByText(claim)).toBeNull();
  });

  // The switch itself, rather than the prose about it: §10.3 is the only surface
  // reachable without an account - `/settings` is auth-gated - so the control
  // being present here is what makes the objection available at all.
  it("renders the switch itself, not only a description of one", async () => {
    await renderPage({ google });

    expect(
      screen.getByRole("switch", {
        name: /^don’t remember display preferences$/i,
      }),
    ).toBeInTheDocument();
  });
});

// The counts and closure claims outside §10, which until server-side sessions
// arrived were pinned by nothing at all. Each of the three is a sentence that
// stops being true when a list under it grows, and each had already been written
// to be exhaustive - §2.2 counts what is recorded, §3 closes with "And nothing
// else.", §6.2 splits six rights into the ones that are buttons and the ones that
// are requests. Adding the session and audit records moved all three at once,
// which is what these pins exist to catch next time.
//
// Parameterised over both configurations like §10's, not because any of these
// sections has a Google-conditional half today, but so that one growing one is
// covered by construction rather than by somebody remembering.
describe.each([
  ["with Google sign-in configured", true],
  ["without Google sign-in", false],
])("the page's other closed lists %s", (_label, google) => {
  // §2.2 opens by counting itself, twice in one sentence: "Seven things are
  // recorded ... and all seven are ordinary machinery".
  it("§2.2 counts the things it says are recorded automatically", async () => {
    await renderPage({ google });

    const listed = listAfterHeading(
      /2\.2 Automatically Collected Information/,
    ).length;
    expect(
      screen.getByText(
        new RegExp(
          `${NUMBER_WORDS[listed]} things are recorded without you asking for them, and all ${NUMBER_WORDS[listed]} are`,
          "i",
        ),
      ),
    ).toBeInTheDocument();
  });

  // §3's closure has no number in it, so what can be pinned is the thing that
  // makes it false: something section 2.2 records with no use listed here. The
  // two records added alongside these pins are the case in point - both are
  // collected, so both owe §3 a purpose before "And nothing else." can stand.
  it("§3 closes over a list that names why the security records are kept", async () => {
    await renderPage({ google });

    const uses = listAfterHeading(/3\. How We Use Your Information/).join(" ");
    expect(uses).toMatch(/signed-in devices/i);
    expect(uses).toMatch(/account security events/i);
    // And the daily totals §2.2 counts two of those records into, which are kept
    // for a purpose of their own.
    expect(uses).toMatch(/Count how this copy is used:.*daily\s+totals/i);
    // And the one use that shows your entries to somebody else, which the closure
    // below would otherwise deny.
    expect(uses).toMatch(/whoever holds a check-in link you made/i);
    // And the retry records the app's creates leave behind.
    expect(uses).toMatch(/Create things once:.*retry records/i);
    expect(screen.getByText(/And nothing else\./)).toBeInTheDocument();
  });

  // A dive draft is the diver's own entry, so every list of what the account holds
  // and what deleting it destroys names one.
  it("§2.1, §3 and §7 name the dive drafts, and §6.2 says they are not read back", async () => {
    await renderPage({ google });

    expect(
      listAfterHeading(/2\.1 Information You Provide Directly/).some((entry) =>
        entry.startsWith("Dive Drafts:"),
      ),
    ).toBe(true);
    expect(listAfterHeading(/3\. How We Use Your Information/)[0]).toMatch(
      /^Provide the Service: Store your dives, dive\s+drafts,/,
    );
    expect(screen.getByText(/everything hanging off it/)).toHaveTextContent(
      /dives, dive drafts, sites/,
    );
    // The import leaves the archive's drafts alone, so the read-back is narrowed.
    expect(
      listAfterHeading(/6\.2 Data Rights/).find((entry) =>
        entry.startsWith("Portability:"),
      ),
    ).toMatch(/dive drafts ride in the full archive but are not read back/);
  });

  // §7 counts the §2.2 records that expire on their own timer, a number that
  // moves with §2.2's list but carries no list of its own to count against.
  it("§7 counts the records in section 2.2 that expire on their own, and names each", async () => {
    await renderPage({ google });

    const expiring = screen.getByText(
      /records in section 2\.2 expire on their own/,
    );
    expect(expiring).toHaveTextContent(
      /^Five of the records in section 2\.2 expire on their own/,
    );
    const named = [...expiring.querySelectorAll("strong")].map(
      (strong) => strong.textContent,
    );
    expect(named).toEqual([
      "signed-in device’s session",
      "account security events",
      "tool calls",
      "retry record",
      "list of this month’s active accounts",
    ]);
    expect(expiring).toHaveTextContent(/about three\s+months/);
  });

  // A Commons site is the one dive site that is not one account's: §4.2 says what is
  // shared and what stays the diver's, on every copy, and nothing may say otherwise.
  it("says a Commons site is shared and what a diver adds to it is not", async () => {
    await renderPage({ google });

    const text = document.body.textContent?.replace(/\s+/g, " ") ?? "";
    expect(text).toMatch(/A Commons site is one record every account can use/);
    expect(text).toMatch(
      /The notes, tags and dives you add to it are yours alone/,
    );
    expect(text).not.toMatch(/no way to make it so/);
    expect(text).not.toMatch(/The one thing every account/);
    expect(text).not.toMatch(/catalogue of named sites/);
    expect(text).not.toMatch(/Every dive, dive site, trip/);
  });

  // Terms §5 promises any feature that shows entries to someone else a section of
  // its own here, and the sentences in §4.1, §4.2 and §6.1 that rule sharing out have
  // to name it rather than stand as they were.
  it("gives the check-in link a section of its own, and names it where sharing is ruled out", async () => {
    await renderPage({ google });

    const heading = screen.getByText(/4\.9 Check-in Links/);
    expect(heading.tagName).toBe("H3");
    for (const pointer of [
      /no setting that makes any of it public/,
      /There are four exceptions\./,
      /nothing you log is public or shared, so\s+there is nothing to switch off/,
    ]) {
      expect(screen.getByText(pointer)).toHaveTextContent(/section 4\.9/i);
    }
    expect(screen.getByText(/nothing to switch off/)).toHaveTextContent(
      /Revoke/,
    );
  });

  // The link shows the address the diver entered for check-in, which is not the one
  // they sign in with, and every contact and policy rather than one of each.
  it("says a check-in link shows the check-in email, the contacts and the policies", async () => {
    await renderPage({ google });

    const shows = screen.getByText(/What a link shows:/).parentElement!;
    expect(shows).toHaveTextContent(
      /the email address you entered\s+for check-in/,
    );
    expect(shows).toHaveTextContent(
      /your insurance policies, your agency memberships,\s+your emergency contacts/,
    );
  });

  // A connection is the third thing shown across accounts, and it runs both ways.
  // It owes a section of its own, a line in the exceptions count, and the facts the
  // section exists to state: what each side sees, that the account sees the diver
  // under Added you, Hide and Disconnect, the identifier the export carries and what
  // it encodes, what an import can connect, and what a deletion request ends.
  it("gives connecting a person a section of its own, and counts it among the exceptions", async () => {
    await renderPage({ google });

    const heading = screen.getByText(/4\.10 Connecting a Person to an Account/);
    expect(heading.tagName).toBe("H3");
    expect(screen.getByText(/There are four exceptions\./)).toHaveTextContent(
      /section 4\.10/i,
    );
    expect(
      screen.getByText(/one of the four places in the software/),
    ).toHaveTextContent(/section 4\.10/);

    const section: string[] = [];
    for (
      let node = heading.nextElementSibling;
      node && node.tagName === "P";
      node = node.nextElementSibling
    ) {
      section.push(node.textContent ?? "");
    }
    const text = section.join(" ");
    expect(text).toMatch(/current\s+username and picture/);
    expect(text).toMatch(/the agency memberships it has entered/);
    expect(text).toMatch(
      /What the account is shown:\s*your name, username\s+and picture/,
    );
    expect(text).toMatch(/Hide/);
    expect(text).toMatch(/they are not\s+told/);
    expect(text).toMatch(/an import cannot connect them to you\s+again/);
    expect(text).toMatch(/identifier/);
    expect(text).toMatch(/when that account was\s+created/);
    expect(text).toMatch(/a file you import can\s+connect a person/);
    expect(text).toMatch(
      /its picture stops being\s+shown and its connect link stops working at once/,
    );
    expect(text).toMatch(
      /every person\s+connected to it is simply not connected/,
    );
    // Nothing on the page still says a person is linked by typing a username, or
    // that the account is told nothing.
    expect(document.body.textContent).not.toMatch(
      /typing its username|tells the account nothing|told nothing|a connection between two accounts\./,
    );
    // And the paragraph does not deny that dive buddies exist.
    expect(screen.queryByText(/There are no dive buddies/)).toBeNull();
  });

  // §6.1 is the list of what Settings can do without asking anyone, and the
  // sessions card is on it. It carries no count, so the pin is the entry.
  it("§6.1 lists signing a device out among what Settings can do", async () => {
    await renderPage({ google });

    expect(listAfterHeading(/6\.1 Account Control/).join(" ")).toMatch(
      /sign any of them out/i,
    );
  });

  // API keys are a credential a tool holds, so every closed list of the ways to act
  // on the account, the things Settings does, what it holds outside the export, the
  // security notices and the security events has to name them.
  it("gives API keys a section of their own, and names them in every list they join", async () => {
    await renderPage({ google });

    const heading = screen.getByText(/4\.11 API Keys/);
    expect(heading.tagName).toBe("H3");
    const section: string[] = [];
    for (
      let node = heading.nextElementSibling;
      node && node.tagName === "P";
      node = node.nextElementSibling
    ) {
      section.push(node.textContent ?? "");
    }
    const text = section.join(" ");
    expect(text).toMatch(/What a key can do:/);
    expect(text).toMatch(/For how long:.*leaves every key working/);
    expect(text).toMatch(/What this copy keeps:\s*a fingerprint of the key/);
    expect(text.replace(/\s+/g, " ")).toMatch(
      /what its permissions allow\. You pick them when you make the key.*Create & edit under Species is the one that lets a key propose a photo for a species.*A key made before permissions could be picked has one of two older scopes/,
    );

    expect(
      screen.getByText(/no setting that makes any of it public/),
    ).toHaveTextContent(/an API key you make.*section 4\.11/);
    expect(listAfterHeading(/6\.1 Account Control/).join(" ")).toMatch(
      /Make an API key.*and revoke it/,
    );
    expect(screen.getByText(/nothing to switch off/)).toHaveTextContent(
      /API keys card switches off at once/,
    );
    expect(screen.getByText(/The first \w+ need no request/)).toHaveTextContent(
      /signed-in devices, your API keys and your connected apps are in\s+Settings, the last where this copy lets apps connect, but are\s+not part of the export/,
    );
    expect(
      screen.getByText(/Security notices, which arrive/).closest("p"),
    ).toHaveTextContent(
      /when an API key is made for it, and when one is revoked/,
    );
    expect(
      listAfterHeading(/2\.2 Automatically Collected Information/).find(
        (entry) => entry.startsWith("Account security events:"),
      ),
    ).toMatch(/an API key made or revoked/);
    expect(
      screen.getByText(/is not swept either\. It is kept, expired or not/),
    ).toHaveTextContent(/API key.*until you revoke it or your account goes/);
  });

  // A read-and-write key can send a Commons proposal, so where that section exists
  // §4.11 counts it among what a key does outside the section; a key with picked
  // permissions never can.
  it.each([false, true])(
    "§4.11 counts the Commons proposal only where it exists: %s",
    async (commonsPrimary) => {
      await renderPage({ google, commonsPrimary });

      const intro = (
        screen.getByText(
          /In Settings, under Authentication, you can make an API key/,
        ).textContent ?? ""
      ).replace(/\s+/g, " ");
      const scopes = (
        screen.getByText(/what its permissions allow/).closest("p")
          ?.textContent ?? ""
      ).replace(/\s+/g, " ");
      if (commonsPrimary) {
        expect(intro).toMatch(
          /the whole of what a key does but two things: a key can be allowed to propose a photo for a species.*section 4\.12 says what; and a read-and-write key can send a proposal for OpenDiving Commons, which is public once accepted, as section 4\.1[45] says\./,
        );
        expect(scopes).toMatch(
          /propose a photo for a species, and send a proposal for OpenDiving Commons\. No key/,
        );
      } else {
        expect(intro).toMatch(
          /the whole of what a key does but one thing: a key can be allowed to propose a photo for a species, which shows something of yours to whoever runs this copy, and section 4\.12 says what\.$/,
        );
        expect(scopes).toMatch(/propose a photo for a species\. No key/);
        expect(intro + scopes).not.toMatch(/OpenDiving Commons/);
      }
    },
  );

  // §6.2 splits its rights into two groups by ordinal - "The first four",
  // "The last two" - and the two have to add up to the list. The sentence also
  // now carves out what the buttons do *not* reach, which is the half that made
  // "access ... and portability are all buttons in Settings" untrue.
  it("§6.2 splits its rights into groups that add up", async () => {
    await renderPage({ google });

    const rights = listAfterHeading(/6\.2 Data Rights/).length;
    const split = screen.getByText(
      /The first \w+ need no request/,
    ).textContent!;

    const first = NUMBER_WORDS.indexOf(
      /The first (\w+) need no request/.exec(split)![1].toLowerCase(),
    );
    const last = NUMBER_WORDS.indexOf(
      /The last (\w+),/.exec(split)![1].toLowerCase(),
    );

    expect(first).toBeGreaterThan(0);
    expect(last).toBeGreaterThan(0);
    expect(first + last).toBe(rights);
    // And the carve-out itself, which is what stops the first group being read
    // as covering everything this copy holds about you.
    expect(split).toMatch(/are not part of the export/i);
    expect(split).toMatch(/has to be asked for/i);
  });

  // §4.6 is a census of the outside services the *server* contacts on the
  // diver's behalf for species, and it had no pin at all until species photos
  // added the third one. The section is prose rather than a list, so there is no
  // length to count; what is pinned instead is the thing that makes the census
  // false - a service contacted with nothing said about it, which is exactly how
  // this section was wrong the moment photos shipped and before it was rewritten.
  //
  // The last two assertions are the ones that carry the disclosure rather than
  // the naming. Hotlinking was rejected *partly* to avoid telling divers their
  // browser talks to Wikimedia, so a page that named Commons and left out where
  // the bytes are served from would be a worse statement than the one it
  // replaced, not a better one.
  it("§4.6 names every outside service contacted for species, and who contacts it", async () => {
    await renderPage({ google });

    // The two registers the picker's search asks. Still exactly two - Commons is
    // asked for a file, never for the typed search string - which is why this
    // sentence keeps its count.
    expect(
      screen.getByText(/It asks two public registers/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/World Register of Marine Species/),
    ).toBeInTheDocument();

    // The third service, and the two facts that make naming it honest: the
    // bytes are stored here, and the browser never reaches Wikimedia itself.
    expect(
      screen.getByText(/a third\s+outside service, Wikimedia Commons/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /stored on this copy of OpenDiving and served from here/,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/your browser never contacts Wikimedia/),
    ).toBeInTheDocument();
  });

  // The *trigger* half of §4.6: the section must not tie every one of those
  // outside requests to the species picker, since import reaches all three
  // services with no picker involved. The test above asserts only *which*
  // services are named, so it cannot see *when* go wrong - the reason these are
  // separate assertions.
  it("§4.6 names importing as a second trigger for the species lookups", async () => {
    await renderPage({ google });

    // A logbook file reaching the registers without a picker.
    expect(
      screen.getByText(/without a picker being involved at all/i),
    ).toBeInTheDocument();

    // The Commons request has the same two triggers, not just the picker's one.
    expect(
      screen.getByText(
        /whether the species came from the\s+picker or from a file you imported/i,
      ),
    ).toBeInTheDocument();

    // And the "nothing is sent" promise now has to survive both doors being shut,
    // not only the picker's.
    const nothingSent = screen.getByText(
      /If you never open the species picker/i,
    ).textContent!;
    expect(nothingSent).toMatch(/never import a file naming aquatic life/i);
    expect(nothingSent).toMatch(/nothing is sent\s+at\s+all/i);
  });

  // §2.3 and §4.4 are closed enumerations of how coordinates arrive, and a
  // closed enumeration is exactly what an import falsifies quietly: a document
  // can carry positions with no dive-computer file and no pin-dropping involved.
  // §2.3 counts its ways in words, so the count and the list have to agree.
  it("§2.3 counts the ways location arrives, and the list agrees", async () => {
    await renderPage({ google });

    const sentence = screen.getByText(
      /Location reaches this server \w+ ways/,
    ).textContent!;
    const claimed = NUMBER_WORDS.indexOf(
      /Location reaches this server (\w+) ways/
        .exec(sentence)![1]
        .toLowerCase(),
    );

    expect(claimed).toBeGreaterThan(0);
    expect(listAfterHeading(/2\.3 Location Information/)).toHaveLength(claimed);
  });

  // A contact carries a position too, placed or typed in its form and carried
  // by a logbook, so the bullets that name where coordinates come from name it.
  it("§2.3 names a contact's position among the ways it lists", async () => {
    await renderPage({ google });

    const bullets = listAfterHeading(/2\.3 Location Information/);
    expect(bullets[0]).toMatch(
      /typed into a dive site, trip or contact\s+form/,
    );
    expect(bullets[2]).toMatch(/where a contact is/);
  });

  it("lists a contact's place on the map among what is stored about it", async () => {
    await renderPage({ google });

    expect(
      screen.getByText(/The dive centers, schools, shops/).closest("li"),
    ).toHaveTextContent(
      /postal address, where it is on a map, its entry in OpenStreetMap where you chose it from a listing, and your notes/,
    );
  });

  // The listings are matched on this server, and taken out on request by the
  // project that builds them, which no operator has to act on.
  it("says the listings are held here, what is typed goes nowhere, and who takes one out", async () => {
    await renderPage({ google });

    const paragraph = screen.getByText(/The third is the listings/);
    expect(paragraph).toHaveTextContent(
      /what you type is sent to nobody, OpenStreetMap included/,
    );
    expect(paragraph).toHaveTextContent(
      /whoever runs this copy has nothing to do/,
    );
    expect(
      within(paragraph).getByRole("link", { name: /support page/ }),
    ).toHaveAttribute("href", "https://opendiving.app/support");
    expect(
      screen.getByText(/Three things every account on this copy/),
    ).toBeVisible();
  });

  // §6.3 had no pin at all until the invitation email became its fourth
  // action-driven message, and the sentence that counts them - "Only the last of
  // those three is sent to your account's own address" - was exactly the kind of
  // prose `DECISIONS.md` §"§6.3 enumerates every email" warns about: a closed
  // count with nothing behind it, one repo away from the thing it counts.
  //
  // What is checkable from here is the correspondence *within* the section: the
  // group lists N messages and the sentence under it says N. Whether N is the
  // number of senders the API actually has still cannot be checked here, and the
  // rule in DECISIONS.md remains the guard for that half.
  it("§6.3's action-driven group and the sentence counting it agree", async () => {
    await renderPage({ google });

    const group = screen
      .getByText(/Emails that follow an action on this site/i)
      .closest("p")!;
    // The messages are semicolon-separated in one sentence, so the count is one
    // more than the separators. A pin, not a parser: a message description that
    // grew a semicolon of its own would fail this loudly, which is the right way
    // round for prose nobody else is watching.
    const listed = (group.textContent!.match(/;/g)?.length ?? 0) + 1;
    expect(
      screen.getByText(
        new RegExp(
          `Only one of those ${NUMBER_WORDS[listed]} is sent to your account`,
          "i",
        ),
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        new RegExp(`The other ${NUMBER_WORDS[listed - 1]}`, "i"),
      ),
    ).toBeInTheDocument();

    // And the section's opening counts *groups* - action-driven, security
    // notices, scheduled - not the messages in the first of them. It must not
    // follow the number above, which is the mistake that reading the two
    // sentences as one count would produce.
    expect(
      screen.getByText(/sends you three kinds of email/i),
    ).toBeInTheDocument();
  });

  // The scheduled group's twin: a paragraph per kind, each led by its name in
  // italics, between the sentence counting them and the one counting their
  // switches. A fourth reminder added to the API owes this group a paragraph, and
  // the moment it gets one both counts have to follow.
  it("§6.3's scheduled group, its paragraphs and its switches agree", async () => {
    await renderPage({ google });

    const opening = screen.getByText(/scheduled emails/i).closest("p")!;
    let listed = 0;
    for (
      let next = opening.nextElementSibling;
      next?.firstElementChild?.tagName === "EM";
      next = next.nextElementSibling
    ) {
      listed += 1;
    }
    expect(listed).toBeGreaterThan(1);
    expect(opening.textContent).toMatch(
      new RegExp(`^${NUMBER_WORDS[listed]} scheduled emails`, "i"),
    );
    expect(
      screen.getByText(
        new RegExp(`All ${NUMBER_WORDS[listed]} are on by default`, "i"),
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        new RegExp(`leaves the other ${NUMBER_WORDS[listed - 1]}`, "i"),
      ),
    ).toBeInTheDocument();
  });

  // §7's retention periods are facts about the API's own sweeps, and the page is
  // the only place a diver can read them. All four, and the asymmetries between
  // them, have to survive an edit to any of the paragraphs.
  //
  // Each assertion names its own sentence rather than matching a bare "after 90
  // days": there are two 90-day sweeps on this page now, and a regex that broad
  // would fail on finding both rather than pin either.
  it("§7 states every retention period and where the erasure stops", async () => {
    await renderPage({ google });

    // The two audit tiers, and the reason they differ.
    expect(
      screen.getByText(/entries tied to an account after 90 days/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/from before any account existed, after 7 days/i),
    ).toBeInTheDocument();
    // The two invitation-side sweeps, which hold an address belonging to
    // somebody who may have no account here at all. Read off the paragraph
    // rather than by `getByText` per sentence: both periods are 90 days and the
    // phrase appears in §2.1 as well, so only the paragraph itself is unique.
    const invitations = screen
      .getByText(/Two more expire on their own where this copy is invite-only/i)
      .closest("p")!;
    expect(invitations).toHaveTextContent(
      /request to be invited.{0,20}is kept for up to 90 days from when it was made/i,
    );
    expect(invitations).toHaveTextContent(
      /invitation nobody has used.{0,20}is kept for up to 90 days from when it was sent/i,
    );
    // And the one that is deliberately never swept, because it belongs to two
    // accounts by then.
    expect(invitations).toHaveTextContent(/was used is not swept/i);
    // A check-in link, swept hourly once it has stopped working, whichever way it
    // stopped.
    expect(
      screen.getByText(/is deleted by a sweep that runs\s+every hour/i),
    ).toHaveTextContent(
      /check-in link.*24 hours after you made it,\s+or sooner if you revoked it or made another/i,
    );
    // The honest partial claim: an address the account moved off is not reached
    // by the deletion and is bounded by the sweep alone.
    expect(
      screen.getByText(/an address you later moved off are not named/i),
    ).toBeInTheDocument();
  });
});

// The daily totals, which are the one counting this copy does over its records, and
// the sentences they would otherwise make false: §2.2's "none of the five above is
// counted", §7's session that goes "once it can no longer sign you in", the two
// waiting-list exits, and what an invitation records.
describe.each([
  ["with Google sign-in configured", true],
  ["without Google sign-in", false],
])("the daily totals %s", (_label, google) => {
  it("§2.2 says what is counted, that it names nobody, and where it does not hold", async () => {
    await renderPage({ google });

    expect(screen.queryByText(/No usage data is collected/)).toBeNull();
    expect(screen.queryByText(/none of the five above is counted/)).toBeNull();
    expect(
      screen.queryByText(/ordinary machinery rather than measurement/),
    ).toBeNull();

    const totals = screen.getByText(/What is counted is a set of/).textContent!;
    expect(totals).toMatch(/how many accounts\s+were created/);
    expect(totals).toMatch(/how many accounts\s+signed in/);
    expect(totals).toMatch(/how many were active/);
    expect(totals).toMatch(/how many were active in each\s+calendar month/);
    expect(totals).toMatch(/No account is named in any of them/);
    expect(totals).toMatch(/on a day when only one account was created/);

    // The two records it is counted from each say so where they are described.
    const records = listAfterHeading(
      /2\.2 Automatically Collected Information/,
    ).join(" ");
    expect(records).toMatch(/total of active accounts/);
    expect(records).toMatch(/total of accounts that signed in/);
  });

  it("§7 keeps the totals for as long as the copy runs, through a deletion", async () => {
    await renderPage({ google });

    expect(
      screen.getByText(/are kept for as long as this copy runs/),
    ).toHaveTextContent(/deleting an account does not lower them/);
  });

  // The session sweep keeps a signed-out session until its day has closed, so the
  // day's count of active accounts can include it.
  it("§7 keeps a signed-out session until the day it was last used is over", async () => {
    await renderPage({ google });

    expect(
      screen.queryByText(/deleted once it can no longer sign you in/),
    ).toBeNull();
    expect(
      screen.getByText(/stops being able to sign you in/),
    ).toHaveTextContent(/kept until the end of the day it was last\s+used/);
  });

  // A pending request has a third exit, an account created for its address, and
  // an unused invitation says whether it answered one.
  it("§2.1 and §7 name every way a pending request goes", async () => {
    await renderPage({ google });

    expect(
      screen.getByText(/stored while the request is pending/),
    ).toHaveTextContent(
      /or an account is created here with that address[\s\S]*until it is used, whether it answered a request to be\s+invited/,
    );
    expect(
      screen
        .getByText(
          /Two more expire on their own where this copy is invite-only/i,
        )
        .closest("p"),
    ).toHaveTextContent(/or if an account is created with that address/);
  });
});

// Join links exist only on a copy whose API says so, and a copy without them carries
// no word about them anywhere on this page - which is also what keeps the setting
// undocumented on a self-hosted copy.
describe.each([
  ["with Google sign-in configured", true],
  ["without Google sign-in", false],
])("join links %s", (_label, google) => {
  const joinParagraph = () => screen.queryByText(/This copy also has/);

  it("appear nowhere where the API said there are none", async () => {
    await renderPage({ google, joinLinks: false });

    expect(joinParagraph()).toBeNull();
    expect(document.body.textContent).not.toMatch(/join link/i);
  });

  it("have a paragraph in §4.8 where the API said there are some", async () => {
    await renderPage({ google, joinLinks: true });

    const paragraph = joinParagraph()!;
    expect(paragraph).toHaveTextContent(/without an\s+invitation/);
    expect(paragraph).toHaveTextContent(/deleted within about a week/);
    expect(paragraph).toHaveTextContent(/never written onto your account/);
    expect(paragraph).toHaveTextContent(
      /on a day\s+when only one account was created/,
    );
    // Inside §4.8, after its heading and before §4.9's.
    const heading = screen.getByText(/4\.8 Inviting Someone to This Copy/);
    const next = screen.getByText(/4\.9 Check-in Links/);
    expect(
      heading.compareDocumentPosition(paragraph) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      paragraph.compareDocumentPosition(next) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // It moves no section's number.
    expect(screen.getByText(/4\.10 Connecting a Person/)).toBeInTheDocument();
  });

  it("are counted as a door of their own in §2.2 and admitted under §3", async () => {
    await renderPage({ google, joinLinks: true });

    expect(screen.getByText(/What is counted is a set of/)).toHaveTextContent(
      /a join link, counted under where it was posted/,
    );
    expect(
      listAfterHeading(/3\. How We Use Your Information/).join(" "),
    ).toMatch(/let in whoever follows one of its join links/);
  });

  it("are named in the Google attempt's storage entry only where Google is", async () => {
    await renderPage({ google, joinLinks: true });

    const entry = storageEntries().find((row) =>
      row.includes("opendiving:google-sign-in-attempts"),
    );
    if (google) {
      expect(entry).toMatch(
        /if you came by a join link or a member’s connect link, which one/,
      );
      expect(joinParagraph()).toHaveTextContent(/section 10\.2/);
    } else {
      expect(entry).toBeUndefined();
      expect(joinParagraph()).not.toHaveTextContent(/Google/);
    }
  });
});

// Who fetches a card's or a page head's map depends on whether this copy's
// server draws it, which only the API knows. Either way the two forms still
// draw their maps in the browser, and §4.4 has to say both halves on both
// copies.
describe("the map tiles", () => {
  const section = (heading: RegExp, next: RegExp) => {
    const start = screen.getByText(heading);
    const end = screen.getByText(next);
    const text: string[] = [];
    for (
      let node = start.nextElementSibling;
      node && node !== end;
      node = node.nextElementSibling
    ) {
      text.push(node.textContent ?? "");
    }
    return text.join(" ").replace(/\s+/g, " ");
  };
  const mapSection = () => section(/4\.4 Map Tiles/, /4\.5 Place Names/);

  it.each([[false], [true]])(
    "leave the forms' maps, and only those, to the browser, map tiles: %s",
    async (mapTiles) => {
      await renderPage({ google: false, mapTiles });

      const text = mapSection();
      expect(text).toMatch(
        /your browser fetches the map’s tiles directly from a third-party basemap provider/,
      );
      expect(text).toMatch(
        /the Sites section, which loads its map of dive sites as soon as it opens; the form to add or edit a dive, whose site field opens that same map in Find a dive site when you ask for it; the form to add or edit a dive site and the form to add or edit a trip/,
      );
      expect(text).toMatch(
        /and the form to add or edit a contact, which loads one only when you ask it to show the map/,
      );
      expect(text).toMatch(
        /Apart from those five, no page has your browser contact the provider/,
      );
      expect(text).toMatch(
        /The provider learns it all the same: like every browser, yours names the languages it is set to in each request it makes/,
      );
    },
  );

  it("counts five browser maps on a copy that does not edit the Commons", async () => {
    await renderPage({ google: false, commonsPrimary: false });

    const text = mapSection();
    expect(text).toMatch(/Five places in the app show a map your browser/);
    expect(text).toMatch(
      /which loads one only when you ask it to show the map\. Apart from those five, no page has your browser contact the provider\./,
    );
    expect(text).toMatch(/draws a map of its own in six places:/);
    expect(text).not.toMatch(/proposal|OpenDiving Commons/);
  });

  // The review queue's map and the propose flow's, which only the copy that edits
  // the Commons has.
  it("counts the proposal maps where the Commons is edited", async () => {
    await renderPage({ google: false, commonsPrimary: true });

    const text = mapSection();
    expect(text).toMatch(/Seven places in the app show a map your browser/);
    expect(text).toMatch(
      /which loads one only when you ask it to show the map, the step that checks a site of yours before it is proposed, which loads one when it opens, and the screen where this copy’s operator reviews what divers propose for OpenDiving Commons, which loads one when a proposal is opened\. Apart from those seven, no page has your browser contact the provider\./,
    );
    expect(text).toMatch(
      /draws a map of its own in seven places:.*and the step that checks a site of yours before it is proposed\. It draws/,
    );
    expect(text).not.toMatch(/Five places|those five|six places|those six/i);
  });

  // Its own paragraph, on both copies: the browser's sentences say "the app"
  // of the web app, and the header's value here is what one capture showed.
  it.each([[false], [true]])(
    "say what the OpenDiving app's forms show the provider, map tiles: %s",
    async (mapTiles) => {
      await renderPage({ google: false, mapTiles });

      const paragraph = screen.getByText(
        /The paragraphs above describe a browser/,
      );
      expect(paragraph.tagName).toBe("P");
      const text = (paragraph.textContent ?? "").replace(/\s+/g, " ");
      expect(text).toMatch(
        /the Sites tab and the dive form’s Find a Dive Site, which load the map of dive sites as they open, the form to add a dive site and the search for a site’s location, the form to add a trip, and the form to add a contact, which loads one only when you ask it to show the map/,
      );
      expect(text).toMatch(
        /only where this server draws tiles, so on a copy that draws none those screens show no map/,
      );
      expect(text).toMatch(
        /the OpenDiving app names the phone’s language to this server when it asks for the map’s style, and fetches the map directly from the same basemap provider, which sees the phone’s IP address, the part of the world on screen, the OpenDiving app’s name and version and the iOS version that its requests’ User-Agent header names, and the language settings that their Accept-Language header names, and nothing of your account/,
      );
      expect(text).not.toMatch(/first language|\bonly the\b|languages it is/);
    },
  );

  it("say the cards and the page heads show no map where this copy draws none", async () => {
    await renderPage({ google: false, mapTiles: false });

    expect(mapSection()).toMatch(
      /The cards that list your dives and trips show no map on this copy, and nor does the head of the page of a dive, a trip or a dive site/,
    );
    expect(document.body.textContent).not.toMatch(
      /map pictures?|tiles this copy draws/i,
    );
    const rights = screen.getByText(/The first \w+ need no request/);
    expect(rights).toHaveTextContent(/Eleven things sit outside those buttons/);
    expect(rights).toHaveTextContent(
      /five records in section 2\.2 are in neither, the account security events, the connected apps’ tool calls, the retry records, the identifiers of replaced sites and the list of this month’s active accounts/,
    );
    expect(rights).toHaveTextContent(
      /The email address you sign in with, your username, the list of signed-in devices, your API keys and your connected apps are in Settings, the last where this copy lets apps connect, but are not part of the export/,
    );
  });

  it("say this server draws the cards' and the page heads' maps from shared tiles, and that they are nobody's, where it does", async () => {
    await renderPage({ google: false, mapTiles: true });

    const text = mapSection();
    expect(text).toMatch(
      /On this copy this server draws those maps rather than your browser, in tiles/,
    );
    expect(text).toMatch(
      /the provider sees this server’s address rather than yours, once for each tile rather than for each picture or each time you look/,
    );
    expect(text).toMatch(
      /in the list of your trips and Home’s recent trips; and the head/,
    );
    expect(text).not.toMatch(/in the list of your dive sites/);
    expect(text).toMatch(
      /the head of a dive’s, a trip’s and a dive site’s own page/,
    );
    expect(text).toMatch(
      /Each of those tile requests carries the language your browser is set to/,
    );
    expect(text).toMatch(
      /The language itself goes no further than this server, but the lettering a tile is drawn in comes from the provider/,
    );
    // What sharing them gives away, and what it does not.
    expect(text).toMatch(
      /another member of this copy who timed their own requests could tell that someone here was shown a region/,
    );
    expect(text).toMatch(
      /and that it was someone whose browser is set to a given language/,
    );
    expect(text).toMatch(/though not who, and nothing of what they logged/);
    expect(text).not.toMatch(/show no map on this copy/);

    // §6.2: outside the export, and outside the deletion, because not yours.
    const rights = screen.getByText(/The first \w+ need no request/);
    expect(rights).toHaveTextContent(/Twelve things sit outside those buttons/);
    expect(rights).toHaveTextContent(
      /The email address you sign in with, your username, the list of signed-in devices, your API keys and your connected apps are in Settings, the last where this copy lets apps connect, but are not part of the export/,
    );
    expect(rights).toHaveTextContent(
      /Nor are the map tiles section 4\.4 says this copy draws, and deleting your account leaves them too: they are not yours/,
    );
    expect(rights).toHaveTextContent(
      /kept while anyone on this copy is shown it and for 30 days after/,
    );

    // §7: how long they are kept, and that an account's deletion does not
    // touch them.
    const retention = section(
      /7\. Data Retention/,
      /8\. Where Your Data Lives/,
    );
    expect(retention).toMatch(
      /they belong to no account and are not deleted with one: a tile this server has not been asked for in 30 days is deleted/,
    );
    expect(retention).toMatch(
      /the files you uploaded are unlinked from disk with them/,
    );
    expect(retention).not.toMatch(/map pictures?/i);

    // §8: where they are.
    expect(
      screen.getByText(/one copy of OpenDiving is one database/),
    ).toHaveTextContent(
      /The files volume also holds the map tiles this copy draws, which are drawn from the map alone and are nobody’s/,
    );
    expect(document.body.textContent).not.toMatch(/map pictures?/i);
  });

  it("are named in the operator block's answers only where this copy draws them", async () => {
    const answers = () => {
      const block = screen
        .getByRole("heading", { name: /Who Runs This Copy/ })
        .closest("section")!;
      return (block.textContent ?? "").replace(/\s+/g, " ");
    };

    await renderPage({ google: false, projectOperated: true });
    expect(answers()).toMatch(
      /the app, the API, the background worker, the Postgres database/,
    );
    expect(answers()).toMatch(/the app, the API and the worker reach/);
    expect(answers()).not.toMatch(/map (renderer|tiles)/i);

    cleanup();
    await renderPage({
      google: false,
      projectOperated: true,
      mapTiles: true,
    });
    expect(answers()).toMatch(
      /the background worker, the map renderer §4\.4 describes, the Postgres database/,
    );
    expect(answers()).toMatch(
      /So are the map tiles §4\.4 says this copy draws, which are drawn from the map alone and are nobody’s/,
    );
    expect(answers()).toMatch(
      /the app, the API, the worker and the map renderer reach/,
    );
  });
});

describe("the Google half of the page", () => {
  it("discloses the sign-in attempt key only where Google is configured", async () => {
    await renderPage({ google: true });

    expect(
      storageEntries().some((entry) =>
        entry.includes("opendiving:google-sign-in-attempts"),
      ),
    ).toBe(true);
  });

  // Invariant: an instance that has not configured Google says nothing about
  // Google at all - no Google subsection, no numbering gap where it would have
  // been, and no link off to Google's own policy.
  //
  // These assertions are rewritten, not renumbered, each time an unconditional
  // section arrives before Google: after a shift the old ones would pass while
  // pinning nothing, since a query for Google under its old number finds nothing
  // whether or not the page is right. What is pinned is the set: §4.8 is the
  // invitations section, §4.9 the check-in links, §4.10 connecting a person, §4.11
  // API keys, §4.12 photo proposals and §4.13 connecting an app, all always here,
  // and Google is §4.14 and is here only when it is configured.
  it("ends section 4 at 4.13 with no gap when Google is unconfigured", async () => {
    await renderPage({ google: false });

    expect(screen.getByText(/4\.7 Legal Requirements/)).toBeInTheDocument();
    expect(
      screen.getByText(/4\.8 Inviting Someone to This Copy/),
    ).toBeInTheDocument();
    expect(screen.getByText(/4\.9 Check-in Links/)).toBeInTheDocument();
    expect(
      screen.getByText(/4\.10 Connecting a Person to an Account/),
    ).toBeInTheDocument();
    expect(screen.getByText(/4\.11 API Keys/)).toBeInTheDocument();
    expect(
      screen.getByText(/4\.12 Proposing a Photo for a Species/),
    ).toBeInTheDocument();
    expect(screen.getByText(/4\.13 Connecting an App/)).toBeInTheDocument();
    expect(screen.queryByText(/4\.14 Signing In with Google/)).toBeNull();
    expect(screen.queryByText(/^4\.1[4-9] /)).toBeNull();
    expect(document.querySelector('a[href*="policies.google.com"]')).toBeNull();
    expect(storageEntries().some((entry) => entry.includes("google"))).toBe(
      false,
    );
  });

  it("numbers Google 4.14, after the connecting-an-app section, where it is configured", async () => {
    await renderPage({ google: true });

    expect(
      screen.getByText(/4\.8 Inviting Someone to This Copy/),
    ).toBeInTheDocument();
    expect(screen.getByText(/4\.9 Check-in Links/)).toBeInTheDocument();
    expect(
      screen.getByText(/4\.10 Connecting a Person to an Account/),
    ).toBeInTheDocument();
    expect(screen.getByText(/4\.11 API Keys/)).toBeInTheDocument();
    expect(
      screen.getByText(/4\.12 Proposing a Photo for a Species/),
    ).toBeInTheDocument();
    expect(screen.getByText(/4\.13 Connecting an App/)).toBeInTheDocument();
    expect(
      screen.getByText(/4\.14 Signing In with Google/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/4\.13 Signing In with Google/)).toBeNull();
  });

  // §10.4 names one outside party acting on its own account, not two: Google sets
  // nothing in the visitor's browser on this site, and the sentence saying so has
  // to hold in both configurations.
  it.each([
    ["configured", true],
    ["unconfigured", false],
  ])(
    "names one outside party in §10.4 when Google is %s",
    async (_label, google) => {
      await renderPage({ google });

      expect(
        screen.getByText(/One outside party acts on its own account/i),
      ).toBeInTheDocument();
      // The sentence `lib/google-oauth.ts` chose `localStorage` to protect. It is an
      // affirmative negative claim, and the reason this flow does not use the
      // mechanism that would otherwise fit it better.
      expect(
        screen.getByText(/There is no session storage/i),
      ).toBeInTheDocument();
    },
  );
});

// The weather service is conditional like Google, and sits after it, so it takes
// whichever number follows the last section this copy has.
describe("the weather service", () => {
  it("is not named where this copy fetches no conditions", async () => {
    await renderPage({ google: true });

    expect(screen.queryByText(/Weather at Your Dives/)).toBeNull();
    expect(screen.queryByText(/Open-Meteo/)).toBeNull();
  });

  it.each([
    [false, "4.14"],
    [true, "4.15"],
  ])(
    "has a section of its own where it is asked, Google %s, numbered %s",
    async (google, number) => {
      await renderPage({ google, diveConditions: true });

      expect(
        screen.getByText(`${number} Weather at Your Dives`),
      ).toBeInTheDocument();
    },
  );

  it("says what is sent and what is not", async () => {
    await renderPage({ google: false, diveConditions: true });

    const heading = screen.getByText(/Weather at Your Dives/);
    const sent = heading.nextElementSibling?.textContent ?? "";
    expect(sent).toMatch(/rounded to about a kilometre/);
    expect(sent).toMatch(/at most three days and never an hour/);
    expect(sent).toMatch(/Nothing identifying you or the dive/);
    expect(sent).toMatch(/cached/);
    expect(
      document.querySelector('a[href="https://open-meteo.com/"]'),
    ).not.toBeNull();
  });
});

// The operator block, and the invariant that matters more than anything in it: a copy
// the OpenDiving project does not run must not grow a sentence about Render, a person's
// name, or an address. Both halves are asserted here because only one of them can be
// read off the page in front of you - the presence half is visible in a browser, the
// absence half is visible nowhere and is the one that would ship.
//
// The absence is asserted string by string rather than by a DOM snapshot. A snapshot of
// a page this size is 60 kB of committed HTML that every copy edit churns, which is a
// diff nobody reads and therefore a guard nobody keeps; this list fails with the name of
// the leaked string instead. Each entry is a word only the block can put on the page -
// the providers §4.3 leaves unnamed, the basemap and geocoders §4.4 and §4.5 leave
// unnamed, the operator's own three facts, and the block's heading.
const OPERATOR_ONLY = [
  "Who Runs This Copy",
  PROJECT_OPERATOR.name,
  PROJECT_OPERATOR.contactEmail,
  PROJECT_OPERATOR.jurisdiction,
  "Render",
  "Frankfurt",
  "Cloudflare",
  "Resend",
  "OpenFreeMap",
  "Nominatim",
  "Photon",
  "komoot",
  "AES-256",
  "Article 8",
  "Backblaze",
  "Data Privacy Framework",
  "2023/1795",
];

describe("the operator block", () => {
  it.each([
    ["with Google sign-in configured", true],
    ["without Google sign-in", false],
  ])(
    "says nothing of any operator's deployment on a copy the project does not run, %s",
    async (_label, google) => {
      await renderPage({ google, projectOperated: false });

      const text = document.body.textContent ?? "";
      for (const leaked of OPERATOR_ONLY) {
        expect(text).not.toContain(leaked);
      }
    },
  );

  // The other half of "iff": nothing short of the API answering `true` earns it, and a
  // failed read is `false` at the module this mocks, so that case renders as here.
  it("appears only where the API said the project operates this instance", async () => {
    await renderPage({ google: false, projectOperated: false });
    expect(
      screen.queryByRole("heading", { name: /Who Runs This Copy/ }),
    ).toBeNull();

    // Both renderings in one test on purpose - "iff" is a claim about the pair - which
    // means unmounting the first by hand rather than waiting for the automatic cleanup
    // between tests.
    cleanup();
    await renderPage({ google: false, projectOperated: true });
    expect(
      screen.getByRole("heading", { name: /Who Runs This Copy/ }),
    ).toBeInTheDocument();
  });

  it("names the operator, an address that reaches them, and their jurisdiction", async () => {
    await renderPage({ google: false, projectOperated: true });

    expect(screen.getByText(PROJECT_OPERATOR.name)).toBeInTheDocument();
    expect(
      document.querySelector(
        `a[href="mailto:${PROJECT_OPERATOR.contactEmail}"]`,
      ),
    ).not.toBeNull();
    expect(
      screen.getByText(
        new RegExp(
          `operated by[\\s\\S]*in\\s+${PROJECT_OPERATOR.jurisdiction}`,
        ),
      ),
    ).toBeInTheDocument();
  });

  // §5 lists four things "the software cannot promise on an operator's behalf", and the
  // block exists to answer them rather than to decorate the page. One assertion per
  // question, so that dropping any single answer fails with which one went.
  // Matched inside the block rather than on the page: §5 asks these questions in the
  // same words the block answers them in, so a page-wide query finds both and says only
  // that the section it came from still exists.
  it.each([
    ["traffic in transit", /Whether traffic is encrypted in transit — §5/],
    ["the disks at rest", /Whether the disks are encrypted at rest — §5/],
    ["administrative access", /Who has administrative access — §5/],
    ["backups", /What logs and backups exist, and for how long/],
  ])("answers §5's question about %s", async (_label, question) => {
    await renderPage({ google: false, projectOperated: true });

    const block = screen
      .getByRole("heading", { name: /Who Runs This Copy/ })
      .closest("section")!;
    expect(block).toHaveTextContent(question);
  });

  // The facts that are somebody else's statement rather than this page's promise, and
  // the sub-processors §4.3 and §8 can only describe in the abstract.
  it("names where the data sits, who holds it, and whose encryption claim it is", async () => {
    await renderPage({ google: false, projectOperated: true });

    const block = screen
      .getByRole("heading", { name: /Who Runs This Copy/ })
      .closest("section")!;

    expect(block).toHaveTextContent(/Render, in its Frankfurt region/);
    expect(block).toHaveTextContent(/Cloudflare R2/);
    expect(block).toHaveTextContent(/EU jurisdiction/);
    expect(block).toHaveTextContent(/Resend/);
    // The one thing about Resend that is a transfer rather than a region, and what
    // covers it.
    expect(block).toHaveTextContent(/stored in the United States regardless/);
    expect(block).toHaveTextContent(
      /under which Resend is certified, and should that decision fall, by the standard contractual clauses/,
    );
    expect(
      block.querySelector('a[href="https://resend.com/legal/dpa"]'),
    ).not.toBeNull();
    expect(block).toHaveTextContent(/OpenFreeMap/);
    expect(block).toHaveTextContent(/Nominatim names a spot/);
    expect(block).toHaveTextContent(/Photon, run by komoot GmbH in Germany/);
    // Reported as the providers' statements, not promised by this page.
    expect(block).toHaveTextContent(
      /their statement reported rather than a promise/,
    );
  });

  // The off-site backup: where it is, that the vendor cannot read it, how long each
  // copy lives, what covers the transfer, and where it is rehearsed. Each is a claim a
  // reader can hold this copy to, so each is pinned by its own words.
  it("says what the encrypted backup outside the EU holds, for how long, and under what", async () => {
    await renderPage({ google: false, projectOperated: true });

    const block = screen
      .getByRole("heading", { name: /Who Runs This Copy/ })
      .closest("section")!;

    expect(block).toHaveTextContent(
      /An encrypted backup is, with Backblaze, in the United States/,
    );
    expect(block).toHaveTextContent(/such as an export staged for an app/);
    expect(block).toHaveTextContent(
      /encrypted on Render in Frankfurt before it leaves/,
    );
    expect(block).toHaveTextContent(/Backblaze stores what it cannot read/);
    expect(block).toHaveTextContent(
      /The database is copied every hour, and each copy is destroyed within fifteen days of being made/,
    );
    expect(block).toHaveTextContent(
      /destroyed within fifteen days of the file being deleted here, the files §4\.13 says go within two hours included/,
    );
    expect(block).toHaveTextContent(
      /Implementing Decision \(EU\) 2023\/1795\), under which Backblaze is certified/,
    );
    expect(block).toHaveTextContent(
      /Decision \(EU\) 2021\/914, Module 2\) in Backblaze’s data processing addendum/,
    );
    expect(
      block.querySelector(
        'a[href*="backblazeb2.com"][href$="Backblaze-DPA-Module-2-C2P-with-Transfer-Terms.docx.pdf"]',
      ),
    ).not.toBeNull();
    expect(block).toHaveTextContent(
      /rehearsed inside the EU at least once every seven months/,
    );
    expect(block).toHaveTextContent(
      /what a rehearsal decrypts is deleted when it ends/,
    );
    expect(block).toHaveTextContent(/Render, Cloudflare, Resend and Backblaze/);
  });

  // The two numbers §7 and §9 turn on. Both are arithmetic a reader can check, and both
  // are the kind of prose that goes stale silently.
  it("shows that deletion finishes inside §7's 30 days, and states this copy's age", async () => {
    await renderPage({ google: false, projectOperated: true });

    const block = screen
      .getByRole("heading", { name: /Who Runs This Copy/ })
      .closest("section")!;

    expect(block).toHaveTextContent(/14-day grace period/);
    expect(block).toHaveTextContent(/3 days/);
    expect(block).toHaveTextContent(
      /destroys its copies of it within fifteen days/,
    );
    expect(block).toHaveTextContent(/gone from every backup inside 29 days/);
    expect(block).toHaveTextContent(/minimum age on this copy/);
    expect(block).toHaveTextContent(/Sixteen/);
  });

  // Four sections invite the reader to check this page against public source, and since
  // 2026-09-12 that invitation is open. The answer still has to keep the operator's route
  // beside it, because a public repository is the project's source and not proof of what
  // this copy runs. §5 is the one that reads as a bullet rather than as a section-length
  // invitation, which is how it was missed when this answer was first written as
  // "§1, §11, §12" - so it is named here by its own words.
  it("covers every section that sends the reader to public source, §5 included", async () => {
    await renderPage({ google: false, projectOperated: true });

    const block = screen
      .getByRole("heading", { name: /Who Runs This Copy/ })
      .closest("section")!;

    expect(block).toHaveTextContent(/§1, §5, §11, §12/);
    expect(block).toHaveTextContent(
      /the source is public, so these claims can be checked/,
    );
    // `toHaveTextContent` reads rendered text, so the entity is already a curly
    // apostrophe by the time it is matched - hence the character rather than `&rsquo;`.
    expect(block).toHaveTextContent(
      /that invitation is open: the project’s\s+repositories are public/,
    );
    expect(block).toHaveTextContent(/the operator’s route stands beside it/);
  });

  // The sections whose own prose would otherwise dangle. Each gets one pointer, and the
  // pointer is what makes the block findable from the paragraph that needs it.
  it.each([
    ["§5", /On this copy all four are answered rather than declined/],
    ["§8", /On this copy you need ask nobody/],
    ["§9", /its minimum\s+age is 16/],
    ["§13", /On this copy they are named rather than described/],
  ])("points %s at the block", async (_label, pointer) => {
    await renderPage({ google: false, projectOperated: true });

    expect(screen.getByText(pointer)).toBeInTheDocument();
  });
});

// The session's two windows and the grace on a spent cookie are API settings, so the
// page quotes their defaults as "about" and says the operator can change them; what
// is pinned is that each is quoted at all, which is what the next change to either
// would otherwise leave stale.
describe("the session's window and its rotation", () => {
  it("§10.1 gives a browser about a week and the OpenDiving app about three months", async () => {
    await renderPage({ google: false });

    const window = screen.getByText(/It is single-use: each time it is spent/);
    expect(window).toHaveTextContent(
      /until about a week goes by without you using the app/,
    );
    expect(window).toHaveTextContent(
      /The OpenDiving app on a phone asks for a longer window when it signs in, and stays signed in until about three months go by/,
    );
    expect(window).toHaveTextContent(/a browser is never given that one/);
  });

  it("answers a spent cookie presented again within about a minute as a retry, in §5 and §10.1", async () => {
    await renderPage({ google: false });

    expect(
      screen.getByText(/The cookie that keeps you signed in is spent/),
    ).toHaveTextContent(
      /presented again within about a minute is answered as the retry it almost always is .* and past that it is treated as a stolen session/,
    );
    expect(
      screen.getByText(/A spent cookie turning up again/),
    ).toHaveTextContent(
      /within about a minute is answered as the retry it almost always is, and past that is treated as a stolen session/,
    );
    // What the server keeps to answer that retry with, and for how long.
    expect(
      screen.getByText(/A spent cookie turning up again/),
    ).toHaveTextContent(
      /For that minute this server keeps the cookie it issued in the spent one’s place, with the token that goes with it, to hand to the retry, and then discards it — nothing of it is written to the database\./,
    );
  });
});

// The one fact on this page that is a date rather than a claim, and the only one nothing
// else here would notice going stale: every other assertion in this file reads a
// sentence, and a month is not a sentence. Pinned in both renderings because the block
// must not be able to move it.
describe("the date on this page", () => {
  it.each([[false], [true]])(
    "states the month this page was last revised, project-operated: %s",
    async (projectOperated) => {
      await renderPage({ google: false, projectOperated });

      expect(
        screen.getByText(/Last updated: December 2026/),
      ).toBeInTheDocument();
    },
  );
});

// Every member of every copy has a connect link, so its sentences are unconditional
// - hedged in prose where it also admits, since this page cannot know the mode - and
// none of them calls it a join link, which the pins above forbid on a copy without
// any.
describe.each([
  ["with Google sign-in configured", true],
  ["without Google sign-in", false],
])("the connect link %s", (_label, google) => {
  it("is described in §4.8 as forwardable where an invitation is not", async () => {
    await renderPage({ google });

    expect(
      screen.getByText(/An invitation made for an address/),
    ).toHaveTextContent(/nothing\s+to forward/);
    const paragraph = screen.getByText(/is also a way/).closest("p")!;
    expect(paragraph).toHaveTextContent(/anyone\s+holding it can use it/);
    expect(paragraph).toHaveTextContent(/until\s+you reset or remove it/);
    expect(paragraph).toHaveTextContent(/written onto no account/);
    if (google) expect(paragraph).toHaveTextContent(/section 10\.2/);
    else expect(paragraph).not.toHaveTextContent(/Google/);
  });

  it("says who sees what, in both directions", async () => {
    await renderPage({ google });

    const told = screen
      .getByText(/What the person invited is told:/)
      .closest("p")!;
    expect(told).toHaveTextContent(
      /Whoever opens your connect link sees\s+your name and picture, whether or not they go on to register/,
    );
    expect(told).toHaveTextContent(
      /their name, username and picture under Added you[\s\S]*and never their address/,
    );
    // No member types an address any more, so nothing tells them one is taken.
    expect(document.body.textContent).not.toMatch(
      /try to invite an address that already has an\s+account/,
    );
  });

  it("is named in the records, the purposes, the exceptions and the switches", async () => {
    await renderPage({ google });

    expect(
      screen.getByText(/stored while the request is pending/),
    ).toHaveTextContent(
      /created\s+through a member’s connect link is recorded as an\s+invitation/,
    );
    expect(screen.getByText(/this is the whole\s+list/)).toHaveTextContent(
      /a connect link made; a connect link\s+removed/,
    );
    const uses = listAfterHeading(/3\. How We Use Your Information/).join(" ");
    expect(uses).toMatch(
      /show your name and picture to whoever opens\s+your connect link/,
    );
    expect(uses).toMatch(/let in whoever follows a member’s\s+connect link/);
    expect(screen.getByText(/And nothing else\./)).toBeInTheDocument();
    expect(screen.getByText(/There are four exceptions\./)).toHaveTextContent(
      /a connect link you make\s+shows your name and picture to whoever opens it/,
    );
    expect(screen.getByText(/nothing to switch off/)).toHaveTextContent(
      /your connect link, which Remove beside it on People/,
    );
    expect(
      screen.getByText(/does not expire: it is kept\s+until you reset/),
    ).toHaveTextContent(/never swept/);
    expect(document.body.textContent).not.toMatch(
      /invite link|Invitations card/,
    );
  });

  it("never calls itself a join link where there are none", async () => {
    await renderPage({ google, joinLinks: false });

    expect(document.body.textContent).toMatch(/connect link/);
    expect(document.body.textContent).not.toMatch(/join link/i);
    if (google) {
      const entry = storageEntries().find((row) =>
        row.includes("opendiving:google-sign-in-attempts"),
      );
      expect(entry).toMatch(
        /if you came by a member’s connect link,\s+which link/,
      );
    }
  });

  // A destination kept across sign-in can be a connect page, whose path holds the
  // link's token.
  it("is named among what the sign-in destination can hold", async () => {
    await renderPage({ google });

    const entry = storageEntries().find((row) =>
      row.includes("opendiving:post-auth-redirect"),
    );
    expect(entry).toMatch(
      /a\s+connect page, whose address carries its link’s token/,
    );
  });
});

// A copy that edits OpenDiving Commons says something else in a good many places, and
// each is pinned from both sides: the sentence stands on every other copy, and is gone
// here. The list is what proposing, the queue or an accepted record makes false.
describe("proposing for OpenDiving Commons", () => {
  const FALSE_ON_THE_PRIMARY = [
    "belongs to one account",
    "Nothing you enter is published.",
    "There is no setting that makes any of it public",
    "Nothing Here Is Public",
    "cannot see any dive, dive site",
    "everything hanging off it",
    "There are four exceptions",
    "The exceptions are ones you make yourself",
    "one of the four places in the software where something about one person is shown to another",
    "one of the three that show what you entered",
    "This is the third of the four places in the software where something about one person is shown to another",
    "nothing you log is public or shared, so there is nothing to switch off",
    "The one message here is the note a tool or an app of yours adds to a photo proposal",
    "Delete your account and everything attached to it",
    "The exceptions are a check-in link you made",
    "Exporting what you have entered, your photo proposals aside",
    "nothing is held back for",
    "While your account exists, what you have entered is kept",
    "unless a tool or an app of yours proposes a photo for a species. There are no groups, no comments",
    "and so is every dive site you add yourself",
    "or that you use the site at all",
    "no groups, no comments and no shared logs",
    "no transfer between countries built into the software",
  ];

  const ONLY_ON_THE_PRIMARY = [
    "Proposing for OpenDiving Commons",
    "Proposals for OpenDiving Commons:",
    "Keep OpenDiving Commons:",
    "What Is Public Here",
    "There are six exceptions",
    "proposing for OpenDiving Commons,",
    "A Commons Site’s History",
    "Show my name to other divers",
    "This is the third of the six places",
    "and on proposals for OpenDiving Commons",
    "public repository on GitHub",
    "a change you propose",
    "CC0",
  ];

  const pageText = () => document.body.textContent?.replace(/\s+/g, " ") ?? "";

  const sectionText = (heading: RegExp) => {
    const found = screen.getByText(heading);
    const section: string[] = [];
    for (
      let node = found.nextElementSibling;
      node && node.tagName === "P";
      node = node.nextElementSibling
    ) {
      section.push(node.textContent ?? "");
    }
    return section.join(" ").replace(/\s+/g, " ");
  };

  it.each([
    { google: false },
    { google: true, projectOperated: true, joinLinks: true },
    { google: true, mapTiles: true, diveConditions: true },
  ])("leaves every other copy's page as it was: %j", async (config) => {
    await renderPage(config);

    const text = pageText();
    for (const sentence of FALSE_ON_THE_PRIMARY) {
      expect(text).toContain(sentence);
    }
    for (const leaked of ONLY_ON_THE_PRIMARY) {
      expect(text).not.toContain(leaked);
    }
  });

  it.each([
    { google: false },
    { google: true, projectOperated: true, joinLinks: true },
    { google: true, mapTiles: true, diveConditions: true },
  ])(
    "corrects each of those where the Commons is edited: %j",
    async (config) => {
      await renderPage({ ...config, commonsPrimary: true });

      const text = pageText();
      for (const sentence of FALSE_ON_THE_PRIMARY) {
        expect(text).not.toContain(sentence);
      }
    },
  );

  // The off-site backup leaves a copy of every account, so no rendering may claim that
  // nothing of one is copied or leaves; where the Commons is edited, §8 says it of the
  // software instead.
  it.each([
    { projectOperated: false, commonsPrimary: false },
    { projectOperated: true, commonsPrimary: false },
    { projectOperated: false, commonsPrimary: true },
    { projectOperated: true, commonsPrimary: true },
  ])(
    "claims nowhere that nothing of an account is copied or leaves: %j",
    async (config) => {
      await renderPage({ google: false, ...config });

      const text = pageText();
      expect(text).not.toContain("nothing of your account is copied");
      expect(text).not.toContain(
        "nothing of your account leaves it on its own",
      );
      expect(text).not.toContain("There is no second site");
      if (config.commonsPrimary) {
        expect(text).toContain(
          "the software sends nothing of your account anywhere on its own",
        );
      }
    },
  );

  it.each([
    [false, false, "4.14"],
    [true, false, "4.15"],
    [false, true, "4.15"],
    [true, true, "4.16"],
  ])(
    "numbers the section after the conditional ones (Google %s, weather %s)",
    async (google, diveConditions, number) => {
      await renderPage({ google, diveConditions, commonsPrimary: true });

      const heading = screen.getByText(
        new RegExp(`^${number.replace(".", "\\.")} Proposing`),
      );
      expect(heading.tagName).toBe("H3");
      // A sentence pointing at it agrees.
      expect(
        screen.getByText(/one of the six places in the software/),
      ).toHaveTextContent(`OpenDiving Commons, in section ${number}`);
      // The history follows it.
      const [major, minor] = number.split(".");
      const history = `${major}.${Number(minor) + 1}`;
      expect(
        screen.getByText(
          new RegExp(`^${history.replace(".", "\\.")} A Commons Site`),
        ).tagName,
      ).toBe("H3");
      expect(
        screen.getByText(/one of the six places in the software/),
      ).toHaveTextContent(`history, in section ${history}`);
    },
  );

  it("says what is published, what is kept, and how to report a record", async () => {
    await renderPage({ google: false, commonsPrimary: true });

    const section = sectionText(/4\.14 Proposing for OpenDiving Commons/);
    expect(section).toMatch(/the name on your account, never your address/);
    expect(section).toMatch(/how many of your proposals have been accepted/);
    expect(section).toMatch(/Never your notes, your tags or your dives/);
    expect(section).toMatch(/encodes when you created the site/);
    expect(section).toMatch(/Who proposed it is never published/);
    expect(section).toMatch(/public domain under CC0 1\.0/);
    expect(section).toMatch(/deleting your account leaves it/);
    expect(section).toMatch(/tied to your account/);
    expect(section).toMatch(/A decline always comes with a reason/);
    expect(section).toMatch(/rights in section 6\.2 apply/);
    expect(section).toMatch(/A report is answered by changing the record/);
    expect(section).toMatch(/cannot yet be removed/);
    // The page states no lawful basis for anything, and nor does this.
    expect(section).not.toMatch(/lawful basis|legitimate interest|consent/i);
  });

  it("counts the queue among the places one person is shown to another", async () => {
    await renderPage({ google: false, commonsPrimary: true });

    expect(
      screen.getByText(/one of the six places in the software/),
    ).toHaveTextContent(/section 4\.14/);
    expect(screen.getByText(/There are six exceptions\./)).toHaveTextContent(
      /Section 4\.14 sets out what that shows and publishes\. The sixth is your name alone.*Section 4\.15/,
    );
  });

  it("gives the history a section of its own, saying whose name it shows and what stays", async () => {
    await renderPage({ google: false, commonsPrimary: true });

    const section = sectionText(/^4\.15 A Commons Site’s History/);
    expect(section).toMatch(/Every account here can read it/);
    expect(section).toMatch(/the sixth place in the software/);
    expect(section).toMatch(
      /only if you chose it for that proposal with Show my name to other divers, which is off unless you tick it/,
    );
    expect(section).toMatch(/as it is when the page is read/);
    expect(section).toMatch(/never your address/);
    expect(section).toMatch(
      /the correction is listed apart, above your change, as the reviewer’s own change, under the name on that administrator’s account, to every account here/,
    );
    expect(section).toMatch(/same switch in Your proposals/);
    expect(section).toMatch(/Switching it off takes your name off that entry/);
    expect(section).toMatch(/A declined or withdrawn proposal makes no entry/);
    expect(section).toMatch(
      /sees your name beside your entries whatever you chose/,
    );
    expect(section).toMatch(
      /which administrator accepted it, which only administrators are shown/,
    );
    expect(section).toMatch(/goes with it when your account goes/);
    expect(section).toMatch(/from then on names nobody/);
    expect(section).toMatch(
      /the public repository on GitHub and other copies of the Commons never carry a name/,
    );
  });

  it("names the history wherever the proposing section's promises are", async () => {
    await renderPage({ google: false, commonsPrimary: true });

    const text = pageText();
    expect(sectionText(/4\.14 Proposing for OpenDiving Commons/)).toMatch(
      /Who proposed it is never published: no name, no address and no account goes with it\. Divers with an account here see your name beside it only where you choose that, as section 4\.15 says/,
    );
    expect(text).toMatch(
      /your name is shown beside what it changed in the site’s history to every account here, as section 4\.15 says/,
    );
    expect(text).toMatch(
      /Your name beside one in the site’s history does have one, in your list of proposals — section 4\.15/,
    );
    expect(text).toMatch(/So is each entry in its history, which names nobody/);
    expect(
      listAfterHeading(/2\.1 Information You Provide Directly/).join(" "),
    ).toMatch(/whether other divers may see your name beside it/);
  });

  it("lists it in §2.1 and §3, and keeps §3's close true", async () => {
    await renderPage({ google: false, commonsPrimary: true });

    expect(
      listAfterHeading(/2\.1 Information You Provide Directly/).join(" "),
    ).toMatch(/Proposals for OpenDiving Commons:/);
    expect(
      screen.getByText(/And nothing else\. Your data is not profiled/),
    ).toHaveTextContent(/public domain/);
  });

  it("§2.2 gives the proposal counter its own life", async () => {
    await renderPage({ google: false, commonsPrimary: true });

    expect(pageText()).toMatch(
      /Each counter is a number and expires by itself:.*after a day on photo proposals and on proposals for OpenDiving Commons/,
    );
  });

  it("§6.2 counts proposals among what sits outside the buttons", async () => {
    await renderPage({ google: false, commonsPrimary: true });
    expect(pageText()).toContain("Twelve things sit outside those buttons");

    cleanup();
    await renderPage({ google: false, commonsPrimary: true, mapTiles: true });
    expect(pageText()).toContain("Thirteen things sit outside those buttons");
    expect(pageText()).toMatch(
      /Nor is a proposal for OpenDiving Commons in the export/,
    );
  });

  it("§4 says the form offers proposing and the proposal follows the site", async () => {
    await renderPage({ google: false, commonsPrimary: true });

    const section = sectionText(/4\.14 Proposing for OpenDiving Commons/);
    expect(section).toMatch(
      /the form that adds or edits a site of yours offers to start as you save it/,
    );
    expect(section).toMatch(
      /the proposal follows the site’s edits while it waits/,
    );
    expect(section).toMatch(
      /your own site is removed, though its identifier is kept with your account, pointing at the record, until your account goes/,
    );
    expect(pageText()).toMatch(/its shared facts, which follow your edits/);
    expect(pageText()).not.toMatch(/as you proposed/);
  });

  it.each([[true], [false]])(
    "says what is kept of a replaced site where commons_primary is %s",
    async (commonsPrimary) => {
      await renderPage({ google: false, commonsPrimary });

      const text = pageText();
      expect(text).toMatch(
        /Replaced sites: When a dive site of yours is replaced/,
      );
      expect(text).toMatch(
        /Follow a replaced site: .*still lands on the record/,
      );
      expect(text).toMatch(
        /The identifier of a replaced site has no expiry of its own/,
      );
      expect(text).toMatch(
        /five records in section 2\.2 are in neither, the account security events, the connected apps’ tool calls, the retry records, the identifiers of replaced sites and the list of this month’s active accounts/,
      );
    },
  );

  it("§6.2's ordinals still add up here", async () => {
    await renderPage({ google: false, commonsPrimary: true });

    const split = screen.getByText(
      /The first \w+ need no request/,
    ).textContent!;
    expect(split).toMatch(/The first four need no request/);
    expect(split).toMatch(/The last two,/);
  });

  it("§7 says what goes with the account and what stays", async () => {
    await renderPage({ google: false, commonsPrimary: true });

    const text = pageText();
    expect(text).toMatch(/A proposal for OpenDiving Commons is not swept/);
    expect(text).toMatch(/Your proposals for OpenDiving Commons go with it/);
    expect(text).toMatch(/A record accepted into the Commons is kept/);
  });
});

// A photo proposal shows its proposer's name, note and file title to whoever runs
// the copy, on every copy, so its section is unconditional and every sentence that
// ruled sharing out names it, whichever conditional halves are on.
describe.each([
  { google: false, commonsPrimary: false },
  { google: true, commonsPrimary: false },
  { google: false, commonsPrimary: true },
  { google: true, commonsPrimary: true, diveConditions: true },
])("photo proposals: %j", (config) => {
  const text = () => (document.body.textContent ?? "").replace(/\s+/g, " ");

  it("have section 4.12 of their own, saying who sees what and what reaches Wikimedia", async () => {
    await renderPage(config);

    const heading = screen.getByText(/^4\.12 Proposing a Photo for a Species/);
    expect(heading.tagName).toBe("H3");
    const section: string[] = [];
    for (
      let node = heading.nextElementSibling;
      node && node.tagName === "P";
      node = node.nextElementSibling
    ) {
      section.push(node.textContent ?? "");
    }
    const body = section.join(" ").replace(/\s+/g, " ");
    expect(body).toMatch(/Neither this site nor the OpenDiving app offers it/);
    expect(body).toMatch(/the name on your account, never your address/);
    expect(body).toMatch(/the file; the note; and when it was proposed/);
    expect(body).toMatch(/proposing sends nothing anywhere/);
    expect(body).toMatch(
      /When the reviewer’s screen shows your proposal, our servers ask Wikimedia Commons about that file/,
    );
    expect(body).toMatch(/when the reviewer accepts it, they download/);
    expect(body).toMatch(/limited per account per day/);
    expect(body).toMatch(/it is not in the export/);
    expect(body).toMatch(/It goes when your account goes/);
  });

  it("are named wherever sharing, exports, switches and deletion are listed", async () => {
    await renderPage(config);

    expect(
      listAfterHeading(/2\.1 Information You Provide Directly/).join(" "),
    ).toMatch(/Photo Proposals:/);
    expect(
      listAfterHeading(/3\. How We Use Your Information/).join(" "),
    ).toMatch(/Review a photo proposal:/);
    const page = text();
    expect(page).toMatch(
      /Each counter is a number and expires by itself:.*after a day on photo proposals/,
    );
    expect(page).toMatch(
      /a photo a tool or an app of yours proposes for a species is shown, with your name and its note, to whoever runs this copy, as section 4\.12 says/,
    );
    expect(page).toMatch(
      /The fourth is about what you entered, and only a tool or an app of yours can make it/,
    );
    expect(page).toMatch(
      /never have a tool or an app propose a photo for a species, nothing is sent at all/,
    );
    expect(page).toMatch(
      /lets a key propose a photo for a species, which neither app offers/,
    );
    expect(listAfterHeading(/6\.1 Account Control/).join(" ")).toMatch(
      /all but your photo proposals/,
    );
    expect(screen.getByText(/nothing to switch off/)).toHaveTextContent(
      /a photo proposal that waits, which only a tool or a connected app can withdraw, through the API/,
    );
    expect(page).toMatch(
      /Nor is a photo proposal: a tool or an app of yours can list each one/,
    );
    expect(page).toMatch(/A photo proposal is not swept either/);
    expect(page).toMatch(
      /Your photo proposals go with it, whatever became of them/,
    );
    expect(page).toMatch(
      /Exporting what you have entered, your photo proposals/,
    );
  });
});

// Unconditional, so every config renders it - and the mock gives the page no MCP
// flag to branch on. DECISIONS.md, "The numbering in §4 is load-bearing", says why.
describe.each([
  { google: false, commonsPrimary: false },
  { google: true, commonsPrimary: false },
  { google: false, commonsPrimary: true, mapTiles: true },
  { google: true, commonsPrimary: true, diveConditions: true },
])("connecting an app: %j", (config) => {
  const text = () => (document.body.textContent ?? "").replace(/\s+/g, " ");

  it("has section 4.13 of its own, saying who approves, what is kept and what switching off leaves", async () => {
    await renderPage(config);

    const heading = screen.getByText(/^4\.13 Connecting an App/);
    expect(heading.tagName).toBe("H3");
    const section: string[] = [];
    for (
      let node = heading.nextElementSibling;
      node && node.tagName === "P";
      node = node.nextElementSibling
    ) {
      section.push(node.textContent ?? "");
    }
    const body = section.join(" ").replace(/\s+/g, " ");
    expect(body).toMatch(/Where whoever runs this copy has switched it on/);
    expect(body).toMatch(/you approve it in a browser you are signed in on/);
    expect(body).toMatch(/nor can an API key/);
    expect(body).toMatch(
      /Reading, adding and changing, and deleting are separate permissions/,
    );
    expect(body).toMatch(/under that app’s own privacy policy/);
    expect(body).toMatch(
      /until you revoke it in Settings, under MCP.*until the app ends it itself.*spent tokens is sent a second time/,
    );
    expect(body).toMatch(/send no email/);
    expect(body).toMatch(/fingerprints of the tokens/);
    expect(body).toMatch(/the tool calls in section 2\.2/);
    expect(body).toMatch(
      /If this copy switches connections off: no app can use/,
    );
    expect(body).toMatch(/Settings stops showing them/);
    expect(body).toMatch(/deleting your account still removes it/);
    // Only the Commons-primary copy has proposals to withhold from a connection.
    expect(body.includes("propose for OpenDiving Commons")).toBe(
      config.commonsPrimary,
    );
  });

  it("is named in every closed list a credential joins", async () => {
    await renderPage(config);

    const page = text();
    const events = listAfterHeading(
      /2\.2 Automatically Collected Information/,
    ).find((entry) => entry.startsWith("Account security events:"));
    expect(events).toMatch(
      /an app connected, or a connection ended, in Settings or by the app itself; a connection’s spent token turning up again/,
    );
    expect(events).toMatch(/an API key or a connected app/);
    expect(
      listAfterHeading(/2\.2 Automatically Collected Information/).some(
        (entry) => entry.startsWith("Connected apps’ tool calls:"),
      ),
    ).toBe(true);
    expect(
      listAfterHeading(/3\. How We Use Your Information/).join(" "),
    ).toMatch(/an app you connected, within\s+what you approved/);
    expect(page).toMatch(
      /an app you connect reads your account as you .* as section 4\.13 says/,
    );
    expect(page).toMatch(
      /Passwordless by design:.*an app you connect holds tokens of its own.*section 4\.13/,
    );
    expect(listAfterHeading(/6\.1 Account Control/).join(" ")).toMatch(
      /see the apps connected to\s+your account/,
    );
    expect(screen.getByText(/nothing to switch off/)).toHaveTextContent(
      /a connected app, which Revoke under MCP switches off at once — section 4\.13/,
    );
    expect(page).toMatch(/A connected app is not swept either/);
    expect(page).toMatch(/Your sessions, your API keys, your connected apps/);
    // §3 owes the §2.2 record a purpose before "And nothing else." stands.
    expect(
      listAfterHeading(/3\. How We Use Your Information/).join(" "),
    ).toMatch(/Keep your account secure:.*a connected\s+app’s tool calls/);
    expect(page).toMatch(
      /the OpenDiving app, a tool of yours or an app you connected sends again/,
    );
    // §8: what an app reads leaves this copy, on every copy.
    expect(page).toMatch(
      /Where this copy lets apps connect, what an app you connect reads leaves with the app/,
    );
  });

  // The lifetimes are API constants, so they are stated as figures and pinned.
  it("states its lifetimes as figures", async () => {
    await renderPage(config);

    const page = text();
    expect(page).toMatch(
      /tool calls go in an hourly sweep 90 days after each was made/,
    );
    expect(page).toMatch(
      /each deleted within the hour after it runs out, at most 30 days after it was issued/,
    );
    expect(page).toMatch(
      /A connection the app leaves unused for 30 days stops working/,
    );
    expect(page).toMatch(
      /deleted within two hours, sooner if the app discards it/,
    );
    expect(page).toMatch(
      /an approval the app never came back for is deleted within the hour/,
    );
    expect(page).toMatch(/reads it again once its copy is an hour old/);
    expect(page).toMatch(
      /until the expiry you chose when you made it \u2014 an hour, a day, 7 days, 30 days, 90 days, a year, or never \u2014/,
    );
  });
});

// The site finder asks the browser where the diver is, on a tap, and every one
// of its searches carries the map's centre: each sentence that said otherwise,
// and each that says where a search's centre goes.
describe("the site finder's location and searches", () => {
  const page = () => (document.body.textContent ?? "").replace(/\s+/g, " ");

  it("says when the browser is asked, what is sent and what is kept", async () => {
    await renderPage({ google: false });

    const text = page();
    expect(text).not.toMatch(/never asks your browser where you are/);
    expect(text).not.toMatch(/geolocation feature off outright/);
    expect(text).toMatch(
      /The app asks your browser where you are in one place, the Use my location button on the dive site map, and only when you press it — never as a page opens/,
    );
    expect(text).toMatch(
      /what reaches this server is the map’s centre with your next search, rounded to about a kilometre like every other search’s\. The app stores it nowhere\./,
    );
    expect(text).toMatch(
      /it is in the server logs section 2\.2 describes, for as long as those are kept/,
    );
    expect(text).toMatch(
      /a header that lets only this app’s own pages ask the browser where you are/,
    );
  });

  it("counts the map's centre among the ways location arrives", async () => {
    await renderPage({ google: false });

    const ways = listAfterHeading(/2\.3 Location Information/);
    expect(ways[ways.length - 1]).toMatch(
      /The centre of the dive site map in the Sites section and in the dive form’s Find a dive site, sent with each search of it.*cut to two decimal places, about a kilometre, whatever moved the map.*from your browser or your phone$/,
    );
  });

  it("says when the phone is asked, what it sends and what is kept", async () => {
    await renderPage({ google: false });

    const paragraph = screen.getByText(
      /The OpenDiving app on a phone has the same dive site map/,
    );
    const text = (paragraph.textContent ?? "").replace(/\s+/g, " ");
    expect(text).toMatch(
      /asks the phone where you are the first time that map opens, through the phone’s own prompt\. Whatever you answer, it does not ask again\./,
    );
    expect(text).toMatch(
      /the Sites tab opens on where the phone is, and so does the dive form’s map when the dive has no site with a pin and no GPS position to open on/,
    );
    expect(text).toMatch(
      /sent as the map opens and with every search after, rounded to about a kilometre like every other search’s, and in the server logs for as long as those are kept\. The app stores it nowhere\./,
    );
  });

  it("names a search's map centre in the server logs, and its counter", async () => {
    await renderPage({ google: false });

    const text = page();
    expect(text).toMatch(
      /Your IP address and browser user agent, and the address of each request.*For a search of the dive site map, that address carries the centre of the map/,
    );
    expect(text).toMatch(
      /and searching the dive site map\. Each counter is a number and expires by itself: after 5 minutes on dive site map searches/,
    );
  });

  it("names the finder's search among those that send a typed place", async () => {
    await renderPage({ google: false });

    const text = page();
    expect(text).toMatch(
      /The dive site and trip forms also let you search for a place by name, and so does the search on the dive site map in the Sites section/,
    );
    expect(text).toMatch(
      /the map’s centre a search carries stays with this server/,
    );
    expect(text).toMatch(
      /All of this happens only as you fill a form in or search the dive site map/,
    );
  });
});

// The app downloads from a paired computer on its own and posts what it did as a
// notification of the phone's own making: what reaches this copy, what stays on
// the phone, and that no server sends a notification.
describe("the app's downloads from a paired dive computer", () => {
  it("says what is downloaded by itself, kept on the phone and sent", async () => {
    await renderPage({ google: false });

    const paragraph = screen
      .getByText(/Dives can arrive without a tap, too/)
      .closest("p")!;
    const text = (paragraph.textContent ?? "").replace(/\s+/g, " ");
    expect(text).toMatch(
      /downloads that computer’s new dives over Bluetooth by itself each time it connects, even with the phone locked/,
    );
    expect(text).toMatch(
      /even with the phone locked, unless you switch Download automatically off for that computer\./,
    );
    expect(text).toMatch(
      /Every download, whether it started by itself or from the app’s screen, is sent to this copy, which imports it into your logbook without a review\./,
    );
    expect(text).toMatch(
      /kept on the phone until this copy has them, and the app remembers which of them it has sent/,
    );
    expect(text).toMatch(
      /health check, which names no account and carries no dive/,
    );
    expect(text).toMatch(
      /A file you share to the app is uploaded as it arrives and waits for your review/,
    );
  });

  it("says what the app asks before it downloads, and that this copy keeps none of it", async () => {
    await renderPage({ google: false });

    const paragraph = screen
      .getByText(/Dives can arrive without a tap, too/)
      .closest("p")!;
    const text = (paragraph.textContent ?? "").replace(/\s+/g, " ");
    expect(text).toMatch(
      /Before it downloads any of a computer’s dives, the app asks this copy which of the dives it would download your logbook already has, and whether each of those keeps the computer’s original download, sending the computer’s serial number and, for each of those dives, an identifier the app gives it and when the dive started\./,
    );
    expect(text).toMatch(
      /The dives it would download are those newer than its last download from that computer, or every dive the computer lists where it has no last download or where you choose the dives yourself\./,
    );
    expect(text).toMatch(
      /A dive your logbook has without it is downloaded only as a dive your logbook lacks would be, where it is newer than the app’s last download from that computer or where you chose it, and is then sent as well, so that the computer’s original download is kept on that dive/,
    );
    expect(text).toMatch(
      /it counts these dives with the others and lists them under Dives to update; it downloads none until you have chosen/,
    );
    expect(text).toMatch(
      /each dive it sent only for the computer’s original download, and does not send that dive again for that reason/,
    );
    expect(text).toMatch(
      /The question names dives you may then not download, and this copy answers it without keeping any of it\./,
    );
    expect(text).toMatch(
      /it downloads none until you have chosen, and it remembers on the phone the dives you chose not to download/,
    );

    const item = listAfterHeading(/2\.1 Information You Provide Directly/).find(
      (entry) => entry.startsWith("Dive-Computer Files"),
    );
    expect(item).toMatch(
      /the question it asks this copy first, about which of the dives it would download your logbook already has and whether each keeps that original download, leaves nothing here/,
    );
  });

  it("labels a passkey from the app by its device, and says the app remembers its offer was answered", async () => {
    await renderPage({ google: false });

    const item = listAfterHeading(
      /2\.2 Automatically Collected Information/,
    ).find((entry) => entry.startsWith("Passkey labels:"));
    const text = (item ?? "").replace(/\s+/g, " ");
    expect(text).toMatch(
      /or, for one registered in the OpenDiving app, the kind of device, such as “iPhone”/,
    );
    expect(text).toMatch(
      /The OpenDiving app also remembers on the phone, for your account, that you answered its offer to add a passkey/,
    );
  });

  it("says the phone makes the notifications and no server sends one", async () => {
    await renderPage({ google: false });

    const paragraph = screen
      .getByText(/which its Dive Computers screen asks for/)
      .closest("p")!;
    const text = (paragraph.textContent ?? "").replace(/\s+/g, " ");
    expect(text).toMatch(/Each notification is made on the phone/);
    expect(text).toMatch(/no server sends one/);
    expect(
      screen.getByText(
        /notifications of downloaded dives are not on this list/,
      ),
    ).toBeInTheDocument();
  });

  it("counts a Bluetooth download among the imports applied as uploaded", async () => {
    await renderPage({ google: false });

    const item = listAfterHeading(/2\.1 Information You Provide Directly/).find(
      (entry) => entry.startsWith("Dive-Computer Files"),
    );
    expect(item).toMatch(
      /keeps the computer’s original download the same way, on the dive it becomes or on the one your logbook already has for it, and is an import applied as it is uploaded/,
    );
  });
});
