# Private project storage

- **Status:** Draft for owner review
- **Work item:**
  [Keep project files and revisions on the host](https://linear.app/zgeoff/issue/GEO-3056/keep-private-project-files-and-their-revisions-on-the-host)

You can keep the companion's creations on your own hardware, restore them with the rest of nixie and
choose when to share a copy. The companion can use a path to find a file and keep referring to the
same file after a move. [Widgets](widgets.md) use this store first.

## Shape

```mermaid
flowchart LR
  widgets[Widgets] --> store[Project storage]
  store --> writer[Log writer]
  writer --> tree[Projects, paths and revisions]
  writer --> keys[Erasure keys]
  store --> blobs[Blob adapter]
  blobs --> bytes[Sealed bytes in SQLite]
  tree --> backup[Backup pair]
  keys --> backup
  bytes --> backup
```

## Contracts

### Projects

A project is a directory with one current revision. Callers can read the entire directory as it
stood at a single revision. A file keeps its identity across edits and moves within the project.

```ts
const created = await projects.create('tide-board', request);
// → { project: "h6r4yq7vcm", revision: "v8tf5xcmrw" } with an empty tree
const saved = await projects.commit(
  created,
  [
    { put: 'index.html', bytes: page, mediaType: 'text/html' },
    { put: 'icons/moon.svg', bytes: moon, mediaType: 'image/svg+xml' },
  ],
  requestForEdit,
);
// → { project: "h6r4yq7vcm", revision: "ebadwgmr42" }
await projects.list(saved, 'icons');
// → [{ file: "j3ar697gxx", path: "icons/moon.svg", mediaType: "image/svg+xml", size: 312 }]
await projects.read(saved, { file: 'j3ar697gxx' }); // → the original 312 bytes
await projects.commit(saved, [{ move: 'icons/moon.svg', to: 'moon.svg' }], requestForMove);
// → a new revision. Reading saved still resolves icons/moon.svg.
const head = await projects.head(saved.project);
await projects.restore(head, saved.revision, restoreRequest);
// → a new working revision with the paths and file IDs from saved

// The storage module owns these contracts. Request carries the caller's scope and operation ID.
type Snapshot = { project: string; revision: string };
type Change =
  | { put: string; bytes: Uint8Array; mediaType: string }
  | { move: string; to: string }
  | { remove: string };
type FileRef = { file: string } | { path: string };
type Entry = { file: string; path: string; mediaType: string; size: number };
type Failure =
  | { error: 'stale'; current: Snapshot }
  | { error: 'missing' | 'invalid_path' | 'conflict' | 'too_large' | 'unavailable' };

await projects.head(saved.project); // → the latest Snapshot
await projects.commit(saved, [], requestForRetry); // → { error: 'stale', current }

// Storage stages bytes outside the writer. The feature joins the final transaction.
const staged = await projects.stage({ name: 'harbour', changes }, createRequest);
await withWriteTransaction(writer, async (tx) => {
  const snapshot = await projects.apply(tx, staged); // throws on conflict, rolling back the batch
  await projects.pin(tx, snapshot, widgetID);
  await widgets.register(tx, widgetID, snapshot);
});
```

- List descendants recursively. Use the same staging and apply path for create and commit.
  Registering a widget pins its working snapshot. Publishing replaces its live pin in the
  transaction that updates the widget. Releasing a pin leaves history intact.
- Scope each operation to a project the calling feature authorises. Apply the existing policy checks
  before a tool can read or change it. Expose short IDs to the model.
- Resolve paths relative to the project root. Use case-sensitive names and slash separators. Reject
  absolute paths, empty components, dot segments, backslashes, links and file/directory collisions.
  Derive directories from file paths. List an empty path as the root.
- Apply changes in order to the expected revision. Reject a move onto an existing file. A put at an
  existing path keeps the file ID. Removing and recreating it gives the new file a new ID.
- Restore a whole tree from a readable revision in the same project. Check the expected head at
  commit and return the same stale error as an edit. Reuse historical file IDs, including deleted
  files. Restoring never moves the published pin.
- Use one writer transaction for revision metadata, the current pointer, the consuming feature's
  changes and the log entry. Allow a caller to pin a specific snapshot in the same transaction.
- When the expected revision is stale, report the current revision and change nothing. A retry of a
  committed operation with the same ID and contents returns its first result even after later edits.
  Reject reuse of that ID for different contents.
- Let a caller read a pinned revision while another caller edits the project. Never combine paths
  from different revisions in one read. If a read fails, return the file name and failure code.

### Blob adapter

The server supplies the adapter to storage. The first adapter uses the existing database pair. The
storage module seals bytes before handing them to the adapter. Only storage interprets a path.

```ts
await blobs.put(id, sealed); // → stored, or already stored with identical bytes
const restored = await blobs.get(id); // → bytes or missing
await blobs.remove(id); // → success even if already absent

// Storage owns the port. Blob IDs are random internal values independent of paths.
interface BlobStore {
  put(id: string, sealed: Uint8Array): Promise<void>;
  get(id: string): Promise<Uint8Array | null>;
  remove(id: string): Promise<void>;
}
```

- Write immutable blobs before committing references. Refuse a different value at the same ID. Reuse
  unchanged file versions within a project. Keep keys and blobs separate across projects.
- Record a pending write before staging bytes. Protect it from collection until the writer commits
  or abandons the operation. Recover unfinished writes on restart. A failure can leave unreferenced
  bytes, never a visible revision with missing bytes.
- Keep the adapter independent of publishing. Widgets own the published revision pointer and decide
  how to validate a project. A stored directory never executes by itself.

## Constraints

- Only you can request permanent project erasure. Refuse while any feature still references the
  project and list what to detach first. Retirement alone does not release a reference. Once erasure
  begins, reject new references and reads, including historical reads.

- Keep file contents, paths, names and other personal metadata erasable. Record references and
  operation outcomes in the log without copying private text into permanent fields.
- Removing a file leaves earlier revisions readable. Retiring a widget keeps its project. When you
  [forget a project permanently](../../architecture/core/forgetting.md), nixie makes every revision
  and every export it still manages unavailable. Remove active feature references before cleanup. A
  caller cannot pin an erased revision.
- Keep all revisions for the first release. Enforce configured project and total byte limits before
  commit, counting new bytes once and retained history towards the limit. Report what exceeded the
  limit. Never discard old revisions to make space.
- Use the [existing backup pair](../../architecture/platform/backups.md) for SQLite. Verify a
  restore by reading the current and pinned revisions and checking their contents. Exclude pending
  writes from visible trees after recovery. If you enable offsite backups, the pair includes every
  project. Show that destination when you enable backups. Sending a copy to a coding workspace or
  repository is a separate, explicit action.
- A future external adapter must preserve a consistent set of blobs for each retained backup and
  verify them before restore. Block activation until backup, restore and erasure work with that
  adapter. Copy and verify live blobs before switching readers. Preserve IDs across the switch.
- The assistant's computer can work on an explicitly supplied copy. No repository, computer or
  third-party service receives projects automatically.

## Decisions

- Use stable IDs and readable paths so a file can move without breaking a reference.
- Keep blob access behind an adapter so a deployment can later choose self-hosted object storage.
- Keep the first deployment on SQLite so you can restore it with the existing databases.

## Designer's calls and assumptions

- **Keep history until explicit erasure** so you can undo a bad edit. Review retention and capacity
  before implementation in the
  [storage work item](https://linear.app/zgeoff/issue/GEO-3056/keep-private-project-files-and-their-revisions-on-the-host).
- **Keep copies in separate projects independent** so you can tell which files nixie erases when you
  forget a project.

## Builder decides

Choose the table layout, indexes, internal revision representation, size defaults and collection
schedule. Test a failed multi-file edit, a concurrent publish, an interrupted write, a restore and
an erasure with a retained backup.

## Out of scope

General file tools, a second backend, automatic sync and migration of existing definitions or
skills.
