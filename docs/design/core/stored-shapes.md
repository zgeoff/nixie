# Stored shapes

- **Decision records:** [0079](../../decisions/0079-a-restored-store-starts-held.md)

nixie keeps every event for good, so a release reads events that much older releases wrote. A
feature that renames a field or makes a new one required can stop nixie from starting on such a
store. In this design every reader accepts every shape a kept store holds, and a check that opens
real older stores catches an author who forgets. A start that is refused tells you the way back.

No saved store is kept until the user asks for the first one, on the day they move to v2. Until
then, change a stored shape freely, and write no reader for the old one.

[Events and forgetting](events-and-forgetting.md) covers what erases an event.

## Shape

```mermaid
flowchart TD
  change[an author changes a stored shape] --> story[the story writes every kind]
  story -->|a new line in shapes.txt| save[a new saved store]
  save --> check[CI opens every saved store and reads it]
  start[a new release starts on your store] -->|migration or projection changed| copy[an upgrade copy]
  copy --> rebuild[migrate and rebuild]
  rebuild -->|an event can't be read| refused[refused, with the way back]
```

## Behaviours

Each v1 test named here is ported with the behaviour, reworded for v2's names.

| What v1 does                                                                              | v2      | v1 test to carry across, or the reason for a change                                                                                    |
| ----------------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Opens a store that an older release wrote                                                 | kept    | `it reads the fields an older payload holds when a reader tries it in part`                                                            |
| Ignores a stored field that the reader doesn't know                                       | kept    | `it drops a field the schema does not name when it decodes`                                                                            |
| Refuses to write a payload that doesn't fit its kind                                      | changed | `tx.append` takes any JSON. The projection that applies the event in the same write refuses a bad one, and `shapes.txt` shows the rest |
| Keeps the reader of a kind it no longer writes                                            | kept    | The saved stores hold such events                                                                                                      |
| Copies the store before an upgrade, keeps 3 copies, and names the copy when a start fails | kept    | v2 takes the copies before a migration. Taking one before a rebuild, and naming it, are new here                                       |
| Lets an older release open a newer store when the change allows it                        | changed | v2 refuses. The upgrade copy is the way back, and a wrong guess by an author can't damage a store                                      |

## Contracts

### Changing a stored shape

A reminder gains a zone, and its `text` becomes `words`. The kind has one parser. It takes every
shape ever stored and returns today's.

```ts
// The reminders feature. Its projection's version goes up by one, as for any change to apply.
const storedReminderSet = z
  .object({
    reminderID: z.string(),
    dueAtMs: z.number(),
    words: z.string().optional(), // written now
    text: z.string().optional(), // written by older releases, and read for good
    zone: z.string().optional(), // absent in older events
  })
  .refine((stored) => (stored.words ?? stored.text) !== undefined, { path: ['words'] });

// The projection calls it, and so does every other read of this kind.
function parseReminderSet(payload: JsonObject): ReminderSet {
  const stored = parseStored('reminders.set', storedReminderSet, payload);
  // words: stored.words ?? stored.text
  // zone: stored.zone ?? null, and the reader of a null zone uses the installation's zone
}
```

```ts
// The events module.
// Parses a payload, a clear or an attachment, and throws UnreadableEventError when it doesn't fit.
function parseStored<T>(eventKind: string, schema: ZodType<T>, stored: unknown): T;

class UnreadableEventError extends Error {
  readonly eventKind: string;
  readonly field: string; // the path of the first field that doesn't fit, and never its value
}
```

### A refused start

```text
refused projection: reminders.items can't read event 2e70…0b3c: reminders.set has no usable words.

When a migration has already changed the store:
  The store was upgraded before this. To go back, run nixie restore --from <copy> --yes
  with this release, then start the release you had.

When a newer release wrote the store, and no failed upgrade left its copy:
  Nothing in the store was changed. Start the release that wrote it, or a later one.

Otherwise:
  Nothing in the store was changed. Start the release you had.
```

### The saved stores

```text
apps/nixie/saved-stores/
  shapes.txt                  one line per event kind and shape, sorted
  0001/reminders/store.db.gz  a whole store that a release's code wrote, with one part of the story
  0001/reminders/reads.json   what the operations that read returned on it
```

```text
# shapes.txt
reminders.set clear{} payload{dueAtMs:number,reminderID:string,text:string} references[] attachments[]
reminders.set clear{} payload{dueAtMs:number,reminderID:string,words:string,zone:string} references[] attachments[]
```

```sh
bun run stores:save         # runs the story, and saves the stores of the parts that write a new shape in 0002
bun run stores:save --first # saves every part's store in 0001, once the user asks for it
```

```ts
// The standard distribution's test utilities. Each feature adds its own part.
interface StoryPart {
  feature: string;
  name?: string; // names its saved stores, for a feature with more than one part
  write: (nixie: StoryNixie) => Promise<void>; // runs each operation and worker that appends
  reads: readonly { operation: string; input: JsonValue }[];
  dataKeys?: readonly string[]; // paths whose keys are data, such as 'payload.byFile' or 'input.byFile'
}

interface StoryNixie {
  act: (operation: string, input: JsonValue) => Promise<JsonValue>; // as the user. Throws unless done
  actAs: (caller: 'host' | 'sign-in', operation: string, input: JsonValue) => Promise<JsonValue>;
  // as the user on a device; presence is what a passkey tap gave
  actOn: (
    sessionID: string,
    operation: string,
    input: JsonValue,
    presence?: Presence,
  ) => Promise<JsonValue>;
  checkToken: (token: string) => Promise<void>; // as each request of a device does
  upload: (file: StoryUpload) => Promise<string>; // sends a file as a client does, and gives its ID
  // the sign-in page's work with passkeys and the lock
  signedIn: () => Pick<DevicesService, 'passkeys' | 'taps' | 'recordInput' | 'unlock'>;
  runWorker: (name: string) => Promise<void>;
  failWorker: (name: string, reason: string) => Promise<void>; // a round that failed, as nixie logs it
  addRead: (read: { operation: string; input: JsonValue }) => void; // names an ID the store gave
  advance: (ms: number) => void;
  queueAnswers: (...answers: ScriptedReply[]) => void; // what the model says next, tool uses included
  restart: () => Promise<void>; // stops nixie, which cuts an open model request, and starts it again
  loseSandboxes: () => void; // as after the sandbox host's disk is lost
  backupJob: Pick<TestStaging, 'answer' | 'answerFetch'>; // answers as the backup job does
  restoreBackup: () => Promise<void>; // backs nixie up, restores that backup and starts on it, held
}

// reads.json
type SavedReads = {
  atMs: number;
  reads: readonly { operation: string; input: JsonValue; output: JsonValue }[];
};

// Kinds that no story can write, each with its reason.
type UnwrittenKinds = Readonly<Record<string, string>>;
```

## Constraints

### Changing a shape

These rules hold for each shape that a kept store may hold.

- A new field is optional to the reader. Its default is filled in the kind's one parser.
- A renamed field is read under both names. A writer writes only the new one.
- A field whose meaning changes takes a new name or a new event kind.
- A value is never removed from a stored enum.
- A kind's reader, and its place in `kinds`, stay after the last writer of the kind goes.
- A parser ignores a field it doesn't know, with three exceptions, because nobody would notice what
  went wrong:
  - **A profile's prices.** The provider's parser refuses a rate it doesn't know, and the profile
    shows as invalid until you set it again. A request would otherwise be priced wrong.
  - **The body of a rule.** An active rule with a field that nixie doesn't know can't be read, and
    nixie treats it as a rule that asks about every action, so no `allow` gets past it. Your own
    actions, the ones you approved and a matching `deny` stay as they were. That ends when you
    forget the rule, or start a release that knows the field. The field may have narrowed an
    `allow`, and without it the rule would let more through.
  - **Where a secret may go.** When a secret's own sites or sign-in hold a field that nixie doesn't
    know, the secret goes nowhere until you set them again. The field may have narrowed where the
    secret goes, and without it the secret could reach more places.
- The same rules hold for `clear`, for references, and for any JSON kept in an attachment.
- A change to a stored shape raises the version of each projection that reads the kind. A version is
  a whole number, and only goes up.
- An import writes today's shapes, so a store that an import made follows the same rules.

### Shapes that the core designs add

Give each one its projection's new version and its line in `shapes.txt`. One that comes after the
first kept store needs its reader's default too.

| What is stored                                                                | New field                                      | What a reader takes when it is absent        |
| ----------------------------------------------------------------------------- | ---------------------------------------------- | -------------------------------------------- |
| a denied action, in [actions](kernel-actions.md)                              | `canRetry`                                     | the denial used up the call's key            |
| an action asked or sending, in [actions](kernel-actions.md)                   | `reach`                                        | the caller holds nothing                     |
| a ruling, in [actions](kernel-actions.md)                                     | `credits`, in clear                            | it counts for no item                        |
| a judged place, in [the background network](background-network.md)            | `credits`, in clear                            | it counts for no item                        |
| the result of an action with a secret output, in [actions](kernel-actions.md) | `isDigested`                                   | the operation says so, while it is installed |
| `agent.request-ended`, in [the agent](agent.md)                               | `cutBy`                                        | a restart cut the request                    |
| the agent's records that hold a time                                          | the zone each was written in                   | the zone of the read                         |
| a time that passed, in [timers](timers-and-zone.md)                           | why it passed                                  | no reason                                    |
| a saved file, in [files](files.md)                                            | what made it, its thread, and if it was shared | unknown, and not shared                      |

### Opening a store

- nixie takes the upgrade copy when a migration is pending, or when the recorded version of an
  installed projection differs from this release's.
- A store with a migration this release lacks, or a recorded projection version above this
  release's, is refused. The refusal says that a newer release wrote the store.
- The message names a copy only when the store holds a migration that the copy lacks. The start
  command in the distribution words this part, and the kernel says nothing about copies.
- An upgrade copy keeps its keys in a file apart, only until the first good start.
- That start also removes the whole of each upgrade copy that was cut short. Its data file can still
  hold the keys, and a restore refuses such a copy.
- A restore of the copy that a failed upgrade took puts the store back as it was. It isn't held,
  ends no session, and counts no send as possibly gone, because no work has run since the copy.
- That holds only while the store is still the one that the copy was taken from, with no other
  restore in between, and its log has no event that the copy lacks. [Backup](backup-and-health.md)
  keeps the mark that tells.
- nixie keeps the last 3 upgrade copies of the schema version it is upgrading from, because an
  upgrade that only rebuilds a projection leaves the version as it was. It also keeps 2 copies of
  other versions, highest version first.
- Every other restore starts held. [Events and forgetting](events-and-forgetting.md) covers a send
  whose action lost its words.

### The saved stores

- A line of `shapes.txt` is the kind, then the shape of its `clear`, its payload, its references as
  `role:target type`, and its attachments, where one that isn't JSON is `bytes`.
- A shape is `string`, `number`, `boolean`, `null`, `[a|b]` for the distinct shapes in an array, or
  `{key:shape,…}` with sorted keys. An absent field isn't written. A key under `dataKeys` is `*`. So
  is the whole value at a path that ends in `.**`, such as the JSON Schema of each tool a model was
  given, because no reader of the event depends on its keys.
- A path under `dataKeys` holds in the feature's own events. One that starts with `input` holds in
  the `kernel.action-started` of a call to one of the feature's operations.
- Each part of the story runs on a store of its own, from the same start time. A part's time then
  stays inside the limit of one test, and no part depends on what another wrote.
- The story, `shapes.txt` and its checks run from the first pull request. Until store 0001 exists, a
  line may change freely.
- The user asks for store 0001 on the day they move to v2. Old data keeps opening from that store
  on.
- Until then, a test saves a store in a temporary folder and opens it, so the check itself is
  proven.
- CI opens a copy of every saved store with today's code, a clock stopped at `atMs` and no worker
  running. It marks every projection for a rebuild, starts nixie, and acts out each saved read.
- Added fields in an answer pass. A missing or changed one fails. An answer that must change is
  edited in the same pull request.
- The check also fails on any entry in the host's `Status.failing`.
- The story fails when it writes a shape that `shapes.txt` lacks, and its message gives the command.
- Each kind that a projection or a worker names is in `shapes.txt` or in the unwritten kinds, or the
  check fails and names it.
- A saved store holds invented text only, and a fixed root key that the test code states.
- No feature of the standard distribution keeps a secret yet, so the story adds a feature that does.
  It also saves files, because running the program that saves one needs a sandbox. The check adds it
  too, because a saved store names its operations.

### What arrives in the middle of a start

| Arrives                  | What happens                                                                         |
| ------------------------ | ------------------------------------------------------------------------------------ |
| a crash or restart       | The upgrade copy is reused, and migrations and rebuilds that didn't commit run again |
| a second start           | Fails on the writer lock                                                             |
| a forget                 | A start takes no calls yet                                                           |
| a pause                  | The start runs, and the pause stays                                                  |
| a silent outside service | None is called                                                                       |
| an older store           | The rules above                                                                      |

## Contracts shared with other pieces

| Contract                         | Owner                             | Who uses it                                 |
| -------------------------------- | --------------------------------- | ------------------------------------------- |
| `parseStored`                    | the events module                 | every feature, and the kernel's projections |
| The story and its parts          | the standard distribution's tests | every feature adds its part                 |
| The upgrade copy and its restore | [backup](backup-and-health.md)    | the start command, for the way back         |

## Decisions

- **A restored store starts held.** [0079](../../decisions/0079-a-restored-store-starts-held.md)

## Designer's calls and assumptions

- **Readers accept old shapes, and events carry no version number.** An event written today has none
  either, so the rule covers stores that already exist. Turned down: numbered shapes with converters
  in the kernel. They can come later, with an event that has no number read as the first shape.
- **The check opens whole stores.** A real file also covers migrations, keys and `clear`. Turned
  down: sample payloads in each feature, which an author who forgets the rule also forgets to add.
- **Putting back a failed upgrade isn't a restore.** Otherwise nixie asks about each waiting send,
  though none can have left. [0079](../../decisions/0079-a-restored-store-starts-held.md) holds the
  rule.
- **A failed upgrade names its copy, and doesn't put it back itself.** Going back also needs the
  older release, which nixie can't start.
- **A save keeps one store for each feature that changed.** One turn of the model takes about a
  tenth of a second, so a story of every feature in one store doesn't fit in the 5 seconds of a
  test. Turned down: one store for all, which also makes each part depend on the clock that the
  parts before it left. A store with three reminders takes 74 KB compressed.
- **Assumes a restore works after a refused rebuild.** Each half is tested apart. The builder first
  writes a test that does both, and fixes the restore if it fails.

## Accepted risks

- **A story that skips a rare branch misses its shape.** A store that holds such an event is refused
  at start, which names the kind and field and gives the way back.
- **No check compares the saved stores between two commits.** An author can edit or remove one, and
  only review notices.

## Build order

Give each feature its one parser and its story part. That is most of the work: about 30 projections
and 76 operations.

1. Take the copy before a rebuild, compare versions as numbers, and refuse a newer store.
2. Test a restore after a refused rebuild. Then word the refusal, and put a failed upgrade back with
   no hold, in the restore as it is built today.
3. Add `parseStored`, and give the kernel's kinds and reminders one parser each.
4. Build the shape writer, the story and the opening check with reminders alone.
5. Add the other features.

## First tests

- `it takes an upgrade copy before a rebuild when no migration is pending`
- `it opens a store that was put back after its rebuild was refused`
- `it asks nothing about a waiting send after a failed upgrade is put back`
- `it starts held when another restore came after the copy`
- `it opens a saved store whose reminder holds the old field name`

## Done when

- [ ] Renaming a payload field without reading the old name fails CI on a saved store.
- [ ] A new shape that the story writes fails CI until `stores:save` has run.
- [ ] Every kind that a projection or a worker names has a line in `shapes.txt` or a reason.
- [ ] A release that raises only a projection's version leaves an upgrade copy, and the older
      release then refuses the store.
- [ ] A start refused by an unreadable event prints the right way back, with a migration and without
      one, and following it works.
- [ ] After a failed upgrade is put back, a waiting send goes out once and nixie asks nothing.
- [ ] No projection calls a schema's `parse` on an event directly.
- [ ] Each v1 test named under Behaviours passes in its v2 form.

## Builder decides

- How each part of the story reaches workers and timers, the order of the parts, and which stand-ins
  serve as the model, the sandbox and outside services.
- The wording of the refusal for a newer store, and the names of internal functions, files and
  tests.
