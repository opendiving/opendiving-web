import type {
  AgencyMembership,
  CheckinDetailsUpdate,
  EmergencyContact,
  InsurancePolicy,
} from "./checkin-details";
import { apiClient, multipartRequest, type PaginatedResponse } from "./client";
import { labelOrFallback } from "./labels";
import type { Dive, DiveNumberingSummary, RecordingDevice } from "./dives";

/**
 * A format the API's converter reads, as the converter itself names it.
 *
 * These are `divejson.read_formats()` ids at the release the API pins, not a
 * closed vocabulary: the pin moves by dependency bump with no change here, so a
 * file's `format` outside this union is an ordinary event rather than an error. Everything that renders one goes through `importSourceLabel`, which
 * falls back to the id rather than taking the lockstep stance the hand-kept
 * enum mirrors take. The same ids label a file stored on a recording, since the
 * dive form reads through the same converter.
 */
export type ImportSourceFormat =
  | "uddf"
  | "ssrf"
  | "fit"
  | "suunto_json"
  | "suunto_xml"
  | "shearwater_db"
  | "shearwater_xml";

/**
 * Which file extensions offer each converted format in the dive form's picker.
 *
 * `Record<ImportSourceFormat, ...>`, so widening the union without offering an
 * extension stops this file compiling rather than silently greying a format out
 * of the dive form's file dialog (`DIVE_COMPUTER_FILE_ACCEPT`). The Import page
 * offers every file and filters nothing, so this list is the form's alone.
 *
 * Each entry mirrors that adapter's own `suffixes` in the converter, which is
 * why a UDDF file named `.xml` is not offered and `.json` - the Suunto app's
 * export, and broad - is. `.xml` is offered for Suunto's DM5 export and
 * Shearwater Cloud's XML, and `.db` for Shearwater Cloud's database, which any
 * SQLite file wears; that makes four of the seven whose extension is one
 * several unrelated formats also use.
 *
 * That is survivable because acceptance itself is decided API-side by sniffing
 * the bytes; this list only decides what the dialog greys out. A `.xml` the
 * converter does not recognise is offered by the picker and refused on upload,
 * which is the right way round - the alternative is a diver whose real Suunto
 * export is greyed out with nothing on screen saying why.
 */
export const LOGBOOK_IMPORT_SOURCE_EXTENSIONS: Record<
  ImportSourceFormat,
  readonly string[]
> = {
  uddf: [".uddf"],
  ssrf: [".ssrf"],
  fit: [".fit"],
  suunto_json: [".json"],
  suunto_xml: [".xml"],
  shearwater_db: [".db"],
  shearwater_xml: [".xml"],
};

/** What to call each converted format on screen. */
const IMPORT_SOURCE_LABELS: Record<ImportSourceFormat, string> = {
  uddf: "UDDF",
  ssrf: "Subsurface",
  fit: "FIT",
  suunto_json: "Suunto app JSON",
  // "DM5" rather than a bare "Suunto XML": the app's JSON is also a Suunto XML
  // export in the loose sense, and the two are different readers offered side
  // by side in the same picker.
  suunto_xml: "Suunto DM5 XML",
  shearwater_db: "Shearwater Cloud database",
  shearwater_xml: "Shearwater Cloud XML",
};

/**
 * The ids an import reports beside the converter's own: what a file of the
 * import was read as when it was not converted (`divejson`, `archive`, `zip`).
 * Kept apart from `IMPORT_SOURCE_LABELS` because the dive form's accept list is
 * built from that map's key type, and none of these is a file the form takes.
 */
const IMPORT_CONTAINER_LABELS: Record<"divejson" | "archive" | "zip", string> =
  {
    divejson: "DiveJSON",
    archive: "OpenDiving archive",
    zip: "Zip",
  };

/**
 * The `parser_key` of a file the API keeps but no reader of this build reads:
 * restored from an archive whose document named no format the API reads. The
 * label names a dive-computer download because that is what arrives this way
 * in practice: an iOS app download from before the app tagged them with
 * `DIVE_COMPUTER_ORIGINAL_PARSER_KEY`, restored from an archive exported before
 * the API labelled those it already held. Any other file under the key wears
 * the same label.
 */
export const UNREAD_FILE_PARSER_KEY = "divejson_import";

/**
 * The `parser_key` of a dive-computer download the API reads back through
 * libdivecomputer. The same bytes as an unread original, so the same label,
 * but without `UNREAD_FILE_NOTE`.
 */
export const DIVE_COMPUTER_ORIGINAL_PARSER_KEY = "libdivecomputer";

/** Said beside an unread file wherever there is room for a sentence. */
export const UNREAD_FILE_NOTE =
  "Kept as downloaded. OpenDiving does not read this file.";

const STORED_FILE_LABELS: Record<
  typeof UNREAD_FILE_PARSER_KEY | typeof DIVE_COMPUTER_ORIGINAL_PARSER_KEY,
  string
> = {
  [UNREAD_FILE_PARSER_KEY]: "Dive computer original (.bin)",
  [DIVE_COMPUTER_ORIGINAL_PARSER_KEY]: "Dive computer original (.bin)",
};

/**
 * A source format's display name, tolerating one this build has never heard of.
 *
 * The fallback is the whole point rather than defensiveness: the API's format
 * list is derived from its pinned converter on every call, that pin moves by
 * dependency bump alone, and a `Record` lookup would render `undefined` in the
 * import report the day a new reader ships. A de-snaked "Kraken binary" is
 * worse than a label and far better than a blank.
 *
 * **It has already happened once, which is the argument for keeping it.** The
 * converter gained `suunto_xml` in a release the API absorbed by a version
 * bump, and for that bump's lifetime this function was the only thing standing
 * between a diver and an `undefined` in the import report's heading. The label
 * for it is now written out above; the fallback is what covers the next one.
 */
export function importSourceLabel(format: string): string {
  return labelOrFallback(
    {
      ...IMPORT_SOURCE_LABELS,
      ...IMPORT_CONTAINER_LABELS,
      ...STORED_FILE_LABELS,
    },
    format,
  );
}

/**
 * What the dive form's picker offers: every dive-computer format the API
 * converts, and nothing else - not DiveJSON or a zip, which the parse route
 * refuses.
 */
export const DIVE_COMPUTER_FILE_ACCEPT = Object.values(
  LOGBOOK_IMPORT_SOURCE_EXTENSIONS,
)
  .flat()
  .join(",");

/**
 * The client-side ceilings, mirroring the API's own 413s.
 *
 * Checked here so a diver on a slow connection is not made to upload 400 MB
 * before being told no; the API re-checks regardless. `MAX_IMPORT_ARCHIVE_SIZE`
 * bounds one zip and the whole request alike. `MAX_IMPORT_DOCUMENT_SIZE` bounds
 * any other file, which the API reports as a refused file rather than refusing
 * the request, and also what one import may plan in all - a bound the client
 * cannot check, since only the API can tell a full-export archive from a zip of
 * dive-computer files.
 */
export const MAX_IMPORT_DOCUMENT_SIZE = 100 * 1024 * 1024; // 100 MB
/** The largest zip, and the largest request; see `MAX_IMPORT_DOCUMENT_SIZE`. */
export const MAX_IMPORT_ARCHIVE_SIZE = 500 * 1024 * 1024; // 500 MB
/** How many files one import may carry; past it, the API asks for a zip. */
export const MAX_IMPORT_FILES = 1000;

/**
 * Why one record or value did not import exactly as the document described it.
 *
 * Mirrors the API's `ImportNoteCode`. A code beside the sentence so this app can
 * group, count and style notes without parsing prose - the `MixtureImportNotes`
 * discipline raised from one dive to a whole logbook.
 *
 * The two `record_remapped_*` values are one distinction the API deliberately
 * spent a second enum member on, and they are named for **what happened to other
 * records' references**, not for what caused it: `_follow` moved every reference
 * onto the new identity, `_stay` left them pointing at the first of two records
 * claiming one uuid. A client that needs to behave differently by cause can read
 * one value and know; before the split it had to parse the message.
 */
export type ImportNoteCode =
  | "record_skipped"
  | "record_linked"
  | "record_remapped_references_follow"
  | "record_remapped_references_stay"
  // A document an earlier version of this app, or of the reference converter,
  // wrote before a change to the format - read as its writer meant it: an axis in
  // seconds, a readout on the dive, `en13319` as a dive's water. Nothing was lost,
  // so information rather than a warning.
  | "read_as_written"
  | "value_dropped"
  // A value the document does not state, worked out from what it does - a
  // dive's submerged time and average depth from its samples deeper than 1.2 m (its
  // profile's span only where none is), its bottom temperature from its
  // coldest sample. Information: nothing was lost.
  | "value_derived"
  | "reference_unresolved"
  | "species_unresolved"
  | "file_not_contained"
  | "file_skipped"
  // The two recording outcomes, and **neither is a warning**: the API gives
  // both no kind, so both read as plain information, which is what they are. A recording that
  // matched an existing dive was attached to it instead of creating a second
  // dive, and one that matched an existing *recording* filled that recording's
  // blanks. Both are the import doing exactly what it exists to do - the
  // alternative in each case is a duplicate - so colouring them as problems
  // would teach a diver to distrust a correct result.
  | "recording_attached"
  | "recording_filled"
  | "diver_not_applied"
  // A check-in detail the document carries but the review does not offer: a contact
  // naming nobody, a policy naming no provider, a row past the cap, an address this
  // app cannot store, or this account's own sign-in address. A warning.
  | "check_in_detail_dropped"
  // Only when a check-in detail or the portrait actually changed, which is what tells
  // the import page to re-read the shared check-in details and the signed-in user.
  | "check_in_detail_written"
  // The archive's portrait was taken, and the account's had changed since the
  // review, so the account's stayed. Information: nothing was lost.
  | "portrait_kept"
  // A person is connected, by the review's word or the apply's deed, to the
  // account on this instance its entry names; the sentence names that account's
  // current username. Information: the tie is what the file asked for, under a
  // per-user limit.
  | "account_connected"
  // The same note as a review stored before the API renamed it still carries.
  | "account_linked"
  // The tags the import adds to the diver's list, named in one note. Tags are
  // members of a dive rather than a collection, so no row of counts has them.
  // Information: nothing is lost.
  | "tags_created"
  // What the apply could not hold to the review. A value the review listed had
  // nowhere to land, the dive having changed since.
  | "review_not_held"
  // A dive the review showed as new reached the logbook another way first.
  | "review_overtaken"
  // The apply reached a dive the review has no row for, the logbook having moved.
  | "review_unshown";

/**
 * One line about one dive, whatever produced it: the import's own decision, or
 * what one of the dive's files did not record, worked out, read one way of
 * several, or lost.
 *
 * `code` and `kind` are **opaque strings, not unions**, and the API guarantees
 * they stay so. A code is an `ImportNoteCode` or one of the file readers' own,
 * and the readers' set moves by a dependency bump on the API with nothing here
 * changing - as their kinds did once, three growing to four. So either can
 * arrive unfamiliar between one deploy and the next, and `noteKindTone` renders
 * an unfamiliar kind as plain information.
 */
export interface ImportDiveNote {
  code: ImportNoteCode | string;
  /**
   * `absent` (not recorded), `inferred` (worked out), `resolved` (read one way
   * of several), `dropped` (lost) at the time of writing, or `null` for a
   * decision that is none of those.
   */
  kind: string | null;
  /** Which envelope collection this is about, e.g. `dives`. */
  collection: string | null;
  /** One sentence, ready to render. */
  message: string;
}

/**
 * A note on no dive's row, and every other with the same code, collection and
 * sentence: one habit of a file is one line with a count rather than a line per
 * record. Grouped by the API rather than here, so the rule has one
 * implementation.
 */
export interface ImportNoteGroup extends ImportDiveNote {
  /** How many notes the group holds, which may be more than `wheres` lists. */
  count: number;
  /**
   * Up to three places in the files, each under the name of the file it is in,
   * e.g. `dives.uddf/dive/0/tankdata/1`; empty for the import's own notes.
   */
  wheres: string[];
}

/**
 * What the import does to one envelope collection. The three counts are disjoint
 * and sum to what the document carries.
 */
export interface ImportCollectionReport {
  collection: string;
  created: number;
  /** Matched an existing row of the caller's; nothing was written. */
  linked: number;
  skipped: number;
}

/**
 * The binaries, which follow different rules from the records that reference them.
 *
 * A bare document carries file *metadata* and no bytes, so `restored` is zero and
 * `not_contained` is every referenced file. **That is not an error** - it is a
 * smaller restore, and the UI says so rather than colouring it as a failure. Only
 * an archive can put bytes back.
 */
export interface ImportFileReport {
  /** Stored files the document names. */
  referenced: number;
  /** Files whose bytes were written to this instance. */
  restored: number;
  /** Files with no bytes in this document - import the archive instead. */
  not_contained: number;
  /** Files whose bytes are here but could not be stored. */
  skipped: number;
}

/**
 * Why a file that was read is not kept as a file of the dive it becomes. Mirrors
 * the API's `ImportMemberNotKept`.
 */
export type ImportMemberNotKept =
  | "several_dives"
  | "several_recordings"
  | "too_large"
  | "already_stored"
  | "not_written";

/** One file of the import: a part of the request, or a file a zip among them held. */
export interface ImportMemberReport {
  /** The index of the request's `file` part this came from, from 0. */
  part: number;
  /** For a file a zip held, the index in `members` of that zip's own row. */
  container: number | null;
  /** The file's name, or its path inside the zip that held it. */
  name: string;
  byte_size: number;
  sha256: string;
  /**
   * What the file was read as: a converter format id, `divejson`, `archive` or
   * `zip`, or `null` for a file nothing here reads.
   */
  format: string | null;
  /** On a zip's own row, how many files it opened into. */
  opened: number | null;
  /** Whether the file is kept on the dive it becomes, as that dive's file. */
  kept: boolean;
  not_kept: ImportMemberNotKept | string | null;
  /** Why the file was refused, in one sentence; `null` for a file that was read. */
  refusal: string | null;
}

/**
 * What the import does to one dive: the writer's fact, read off the dive before
 * and after the pass rather than predicted from the plan.
 */
export type ImportDiveOutcome = "new" | "modified" | "unchanged" | "skipped";

/** One member of a dive the import changes, what it was and what it becomes. */
export interface LogbookImportChange {
  /**
   * Where in the dive's read shape, as a path: `recordings/0/device/name`,
   * `mixtures/1/start_pressure`, `entry_latitude`. A list element added or
   * removed is one entry naming the element, such as `recordings/1`. Not a closed
   * set: what the writer changes is the list's to say, so `describeImportChange`
   * shows a member this build has no label for by its path.
   */
  member: string;
  /** The member as a dive read gives it; `null` where it did not exist. */
  before: unknown;
  /** Its value after the import; `null` where it no longer exists. */
  after: unknown;
}

/** One dive the import's files hold, and what the import does to it. */
export interface LogbookImportDive {
  /**
   * The dive's identifier, a new dive's as it will be written, or `null` for a
   * row skipped with no dive to name. On an applied import, a `new` row that
   * reached a dive the logbook already held carries that dive's: link to this,
   * never to `dive.uuid`.
   */
  uuid: string | null;
  outcome: ImportDiveOutcome;
  /**
   * The dive as the import leaves it, on a `new` or `modified` row, and on a row
   * the apply skipped, the dive the review showed. Its recordings, files and
   * profiles may hold identifiers the apply replaced, so nothing is downloaded
   * or read through them.
   */
  dive: Dive | null;
  /** Not empty exactly on a `modified` row. */
  changes: LogbookImportChange[];
  /**
   * As the dive read gives it: with the dive's own UTC offset, naive where it
   * records none, a bare `YYYY-MM-DD` where it states no time.
   */
  start_time: string | null;
  /** Its first recording's device, whole, for `recordingDeviceLabel`. */
  device: RecordingDevice | null;
  /** The indexes in `members` of the files the dive came from. */
  members: number[];
  /** On a `skipped` row, why, in one sentence. */
  reason: string | null;
}

/**
 * One check-in detail the document carries: what the account holds beside what the API
 * proposes, keyed by the member of the check-in details it is. A list is proposed whole,
 * each document row that matches an account row on every member it carries standing as
 * that account row, so this app's own UDDF - which has no slot for a policy number -
 * proposes the account's policies with theirs. The email is never the account's sign-in
 * address, unless that is already its check-in email.
 */
export type ImportCheckInDetail =
  | { detail: "email"; account: string | null; proposed: string }
  | { detail: "phone"; account: string | null; proposed: string }
  | { detail: "date_of_birth"; account: string | null; proposed: string }
  | {
      detail: "emergency_contacts";
      account: EmergencyContact[];
      proposed: EmergencyContact[];
    }
  | {
      detail: "insurance_policies";
      account: InsurancePolicy[];
      proposed: InsurancePolicy[];
    }
  | {
      detail: "agency_memberships";
      account: AgencyMembership[];
      proposed: AgencyMembership[];
    };

export type ImportCheckInDetailKey = ImportCheckInDetail["detail"];

/**
 * The details the diver confirmed, sent with the apply, keyed and bounded as
 * `PATCH /user/checkin-details` keys and bounds them: a key left out is not written,
 * `null` clears a scalar, and a list replaces the account's whole.
 */
export type ImportCheckInSubmission = CheckinDetailsUpdate;

/**
 * The archive's portrait beside the account's, for the diver to take or keep.
 *
 * A field next to `check_in_details` rather than an entry in it, as the API has it.
 */
export interface ImportPortraitOffer {
  /**
   * The account's portrait as its digest - the `?v=` of `GET /user/portrait` - or
   * `null` without one. Sent back as the choice's `account_sha256`.
   */
  account_sha256: string | null;
  /** The archive's portrait as a `data:image/webp` URL, framed as it would be stored. */
  proposed: string;
}

/**
 * What the diver chose for the offered portrait. `account_sha256` is the offer's,
 * `null` included, on *keep* as on *take*: the API requires the key, and a choice
 * without it is a 422 that fails the whole import.
 */
export interface ImportPortraitChoice {
  choice: "take" | "keep";
  account_sha256: string | null;
}

export type LogbookImportStatus = "pending" | "applied";

/**
 * An import the server holds: the review while it is `pending`, and the result
 * once it is `applied`. One shape, so the review the diver approved and what
 * became of it can be compared.
 */
export interface LogbookImportRead {
  uuid: string;
  status: LogbookImportStatus;
  created_at: string;
  /** `null` while pending. */
  applied_at: string | null;
  /** When the import is deleted, or `null` where this instance sets no limit. */
  expires_at: string | null;
  /** Whether the import carries a full-export archive, which restores stored files. */
  archive: boolean;
  /**
   * One row per file, in the order the import reads them: each part of the
   * upload and each file a zip among them held. A row with a `refusal` is a file
   * that is not held.
   */
  members: ImportMemberReport[];
  /** One entry per envelope collection, in the envelope's own order. */
  collections: ImportCollectionReport[];
  files: ImportFileReport;
  /**
   * One row per dive the files hold, newest first. On an applied import, a dive
   * the review did not show follows them.
   */
  dives: LogbookImportDive[];
  /**
   * One entry per check-in detail the documents carry, in the order email, phone,
   * date of birth, emergency contacts, insurance policies. Empty when they carry
   * none, and on an applied import.
   */
  check_in_details: ImportCheckInDetail[];
  /**
   * The archive's portrait, or `null` when the import carries none the API can
   * offer - the log says why - or carries the account's own at the same crop.
   * Always `null` on an applied import.
   */
  portrait: ImportPortraitOffer | null;
  /**
   * The log's numbering as it stood at the upload, for the result to tell what
   * the import changed in it.
   */
  numbering: DiveNumberingSummary;
}

/** One applied import, as the history lists it. */
export interface LogbookImportSummary {
  uuid: string;
  created_at: string;
  applied_at: string;
  /** How many of its dive rows came to each outcome; one none did is left out. */
  counts: Partial<Record<ImportDiveOutcome, number>>;
}

/** Everything an import has to say about one dive. */
export interface LogbookImportDiveNotes {
  uuid: string | null;
  start_time: string | null;
  device: RecordingDevice | null;
  outcome: ImportDiveOutcome;
  /** Why a `skipped` dive was skipped. */
  reason: string | null;
  /**
   * In the import's order: its own decisions first, then what the dive's files
   * did not record, worked out, or read one way of several. None of these is in
   * the log's `notes` as well.
   */
  notes: ImportDiveNote[];
  /** This dive's notes past the row's cap, which the log's `notes` holds. */
  notes_truncated: number;
}

/** The import's log: each dive's notes, and what is about no dive. */
export interface LogbookImportNotes {
  /** One per dive row, in the review's order. */
  dives: LogbookImportDiveNotes[];
  /**
   * Every note on no dive's row, and each row's overflow, grouped by code,
   * collection and sentence in first-seen order.
   */
  notes: ImportNoteGroup[];
  /**
   * Groups beyond the API's cap that are **not** in `notes`. Non-zero means the
   * list is not the whole story, and the UI has to say so.
   */
  notes_truncated: number;
}

/** What the diver confirmed in the review. */
export interface LogbookImportApply {
  /** The check-in details to write; omitted, none is written. */
  check_in_details?: ImportCheckInSubmission;
  /** The choice for the review's `portrait`; omitted, the account keeps its own. */
  portrait?: ImportPortraitChoice;
}

/** Bytes of the request sent so far, against the whole request's. */
export type ImportUploadProgress = (sent: number, total: number) => void;

/**
 * Logbook import: reading any number of files into the account that will hold
 * them.
 *
 * The API takes each file as a `file` part - a DiveJSON document, this app's
 * full-export archive, any dive-computer or logbook format its converter reads,
 * or a zip of any of those - and sorts them itself: nothing in the browser
 * parses a dive file or filters one by its name.
 *
 * **The files go up once.** `create` leaves the readable ones on the server and
 * answers with the review; `apply` sends no bytes. An account holds one pending
 * import, so it can be finished from any device, and a second upload is a 409
 * until the first is applied or discarded. An applied import stays readable as
 * history for as long as the instance keeps it.
 *
 * Nothing here takes a user parameter. The bearer token names the only account
 * there is to import into.
 *
 * **A file the API cannot read is a row, never a status code.** A 4xx is about
 * the request as a whole: it was too large or carried too many files, no file
 * in it could be read at all, or its files would take the account past its
 * storage limit. Anything about an individual file, dive, site or record comes
 * back inside a success - in `members`, `dives` or the log.
 */
export const logbookImportAPI = {
  /**
   * Upload files, and read what importing them would do.
   *
   * `onProgress` hears the upload's bytes.
   */
  async create(
    files: readonly File[],
    onProgress?: ImportUploadProgress,
  ): Promise<LogbookImportRead> {
    const formData = new FormData();
    for (const file of files) formData.append("file", file);
    const response = await apiClient.post<LogbookImportRead>(
      "/imports",
      formData,
      multipartRequest({
        onUploadProgress: onProgress
          ? ({ loaded, total }) => onProgress(loaded, total ?? loaded)
          : undefined,
      }),
    );
    return response.data;
  },

  /** The account's pending import, from any device; a 404 when it has none. */
  async pending(): Promise<LogbookImportRead> {
    const response = await apiClient.get<LogbookImportRead>("/imports/pending");
    return response.data;
  },

  /** The account's applied imports, most recently applied first. */
  async list(
    page: number,
    itemsPerPage?: number,
  ): Promise<PaginatedResponse<LogbookImportSummary>> {
    const response = await apiClient.get<
      PaginatedResponse<LogbookImportSummary>
    >("/imports", { params: { page, items_per_page: itemsPerPage } });
    return response.data;
  },

  /** One import of the account's, pending or applied. */
  async get(uuid: string): Promise<LogbookImportRead> {
    const response = await apiClient.get<LogbookImportRead>(`/import/${uuid}`);
    return response.data;
  },

  /** An import's log. */
  async notes(uuid: string): Promise<LogbookImportNotes> {
    const response = await apiClient.get<LogbookImportNotes>(
      `/import/${uuid}/notes`,
    );
    return response.data;
  },

  /**
   * Write a pending import as it was reviewed. A 409 means another device got
   * there first, and a 404 that it did or that the import expired.
   */
  async apply(
    uuid: string,
    body: LogbookImportApply,
  ): Promise<LogbookImportRead> {
    const response = await apiClient.post<LogbookImportRead>(
      `/import/${uuid}/apply`,
      body,
    );
    return response.data;
  },

  /**
   * Discard a pending import, or delete an applied one from the history.
   *
   * `status` is the status the caller believes it is deleting: a 409 when it is
   * not, so a discard sent from a review another device has applied deletes
   * nothing.
   */
  async remove(uuid: string, status: LogbookImportStatus): Promise<void> {
    await apiClient.delete(`/import/${uuid}`, { params: { status } });
  },
};
