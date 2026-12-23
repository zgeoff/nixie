# The web client

- **Decision records:** [0006](../../decisions/0006-own-client.md),
  [0069](../../decisions/0069-operations-are-the-only-api.md)
- **Read with:** [the web server](web-server.md), which owns every call the client makes

nixie's web client has two halves. The system half draws what every feature shares: questions,
activity, limits, the lock and sign-in. Each feature's module draws the rest, such as the notebook.
Today one file inside the client fixes which modules there are, a reload loses a message you haven't
sent, and a forget can't say what it leaves behind. In this design each distribution lists its own
pages, a module can add its lines to a forget, and an unsent message is still there after a reload.

## Shape

```mermaid
flowchart LR
  entry[the distribution's web entry] -->|modules| shell[system half]
  shell -->|operations the session holds| modules[feature modules]
  modules -->|a press with its own ID| client[API client]
  composer --> outbox[unsent messages, kept in the browser]
  outbox -->|find, then act| client
  client --> server[web server]
```

## Behaviours

| What v1 does                                                                                                    | v2                  | v1 test to carry across, or the reason for a change                                                                                                                        |
| --------------------------------------------------------------------------------------------------------------- | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Keeps an unsent message over a reload, with its pictures and when you wrote it                                  | kept                | `it keeps the images of an unsent message across a reload, and sends them with it`, `it keeps when you wrote an unsent message across a reload`                            |
| Holds a message over 2 minutes old until you press Send                                                         | kept                | `it holds a message that passed 2 minutes old while its send waited, instead of retrying it`, `it loads a stored message with no written time, and holds it as stale`      |
| Tries again by itself after no answer, with growing pauses, and at once when the page or the network comes back | kept, built in part | `it retries a send the API did not answer after growing pauses, and sends it once the API answers`, `it retries a waiting send at once when the browser comes back online` |
| Leaves a refused message for you                                                                                | kept, built         | `it leaves a send the API refused for you to retry`                                                                                                                        |
| Sends waiting messages one after another, in order                                                              | kept                | `it sends a stored message with images before one you send while its images load`                                                                                          |
| Never sends a message that another tab discarded                                                                | kept                | `it never sends a message that another tab discarded while its send waited in the queue`, `it keeps the 500 newest discards, dropping the oldest first`                    |
| Drops a message that was forgotten from its own storage                                                         | kept                | `it drops a forgotten message from memory and device storage`                                                                                                              |
| Keeps a message whose pictures don't read back, and sends nothing for it                                        | kept                | `it keeps a stored message unsent when its images do not read back after a reload`                                                                                         |
| Lists what quotes a message before you forget it                                                                | kept                | The builder writes one for each module's lines                                                                                                                             |
| Names the task or the message that a file came from                                                             | kept                | None found                                                                                                                                                                 |
| Fixes its pages in one app                                                                                      | changed             | A second distribution would have to copy the client                                                                                                                        |

## Contracts

### The list of pages

```ts
// The distribution's web entry, and the only web file that a second distribution writes.
startWeb<GardenOperations>({
  modules: [conversationModule, filesModule, remindersModule, gardenModule], // in the bar's order
});
```

```ts
interface WebModule {
  // …existing fields

  // Left out of the bar and the routes when the session holds none of them.
  needs?: readonly string[];

  // What this module's feature keeps that quotes, links to or holds the subject. null for nothing.
  describeForget?: (subject: SubjectRef, read: ReadAct) => Promise<ForgetDescription | null>;

  // The task or the message a file came from. Only the module that owns the subject in the file's
  // madeWith answers.
  describeFile?: (
    file: ListedFile,
    read: ReadAct,
  ) => Promise<{ label: string; to?: string } | null>;
}

interface ForgetDescription {
  lines: readonly { sentence: string; items: readonly string[] }[]; // "1 memory quotes it, and stays:"

  // The call to run in place of a plain forget, when what you forget was made together with more: the
  // code run, for a file it sent. Only the module that owns the subject gives it.
  forget?: { operation: string; input: unknown };
}
```

### Calls and their types

```ts
// Generated from the distribution's operations into its web entry's folder. The contract package
// holds no operation of any feature.
type GardenOperations = { 'garden.list-beds': { input: {}; output: Bed[] } /* … */ };

const press = usePress('garden.water'); // a button's own press
await press.run({ bed: 'b3' }); // sends one clientActionID until nixie answers
```

### An unsent message

```ts
// Kept in the browser's storage. Pictures and recordings go in the browser's database, by its ID.
interface UnsentMessage {
  clientActionID: string;
  sessionID: string; // the ID protects only the session that made it
  text: string;
  spans: readonly PastedSpan[];
  zone: string;
  writtenAtMs: number;
  files: readonly { name: string; mediaType: string; uploadedAs: string | null }[];
}

type UnsentState = 'sending' | 'waiting' | 'held' | 'refused' | 'files-missing';
```

## Constraints

### Pages

- The system half imports no module, and a module imports no other module. A check reads the
  imports.
- The questions, activity, limits, devices and lock pages belong to the system half, so a new
  feature shows up in them with no page of its own.
- A module's page that the session can't use never shows, and its address says so.
- A module that throws while it draws leaves the rest of the page working.

### Forgetting

- The confirmation asks every module, and shows each one's lines in turn.
- When a module fails or takes over 5 seconds, the confirmation says that it couldn't check that
  feature, and still offers the forget.
- An item that the assistant marked private reads "a private note", and never its title.
- When two modules give a `forget`, the one that owns the subject's type wins, and the build's check
  refuses a second owner of one type.

### A press

- One ID lasts from the press until nixie answers. Any answer ends it, a refusal included.
- After no answer, or a 408, 429 or 5xx, the client tries again with the same ID.
- A changed input takes a new ID.
- The client sends an ID with every change and with no read, because a kept read would fill
  activity.

### Unsent messages

- A message is stored before its first send.
- After a reload, the client asks `operations.find` before it sends. A posted message leaves the
  list. A failed one shows as refused, with nixie's reason, and your Send gives it a new ID.
- When the feed says that a message was forgotten, every tab drops its stored copy.
- A message written over 2 minutes ago waits for Send or Discard, and shows its age. A message that
  another session wrote waits too, whatever its age.
- A message that you chose to send keeps trying by itself.
- Messages go one after another, in the order you wrote them. A held or refused one stops no other.
- A file is uploaded before its message, and a retry reuses the upload. When nixie has swept the
  upload, the client sends the file again.
- A discard reaches every tab through the browser's storage. The 500 newest discards are kept.
- Signing out removes every unsent message, after the page says how many there are.
- A lock hides unsent messages, and nothing is sent while the browser is locked.
- When the browser's storage is full or refused, the page says that the message is kept only until
  you close it.

### What arrives in the middle

| Arrives                | A press                                                 | An unsent message                                             | A forget's confirmation                           |
| ---------------------- | ------------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------- |
| a forget               | The page reads again, and the press gets nixie's answer | A posted one that was forgotten leaves the list               | The subject is already gone, and the page says so |
| a pause                | nixie answers that it is held                           | It posts, because the conversation runs while nixie is paused | Runs                                              |
| a crash or restart     | Tries again with the same ID                            | `find` first, then the same ID                                | Opens again and asks each module again            |
| a silent service       | Tries again with growing pauses, up to a minute         | The same, until it is 2 minutes old                           | Names the feature it couldn't check               |
| the same request twice | One action                                              | One message                                                   | The second forget finds nothing left              |
| an older store         | Not touched                                             | A stored message with no session or no time waits for you     | Not touched                                       |

## Shared with other pieces

| Contract                                             | Owner                                             | Who relies on it                    |
| ---------------------------------------------------- | ------------------------------------------------- | ----------------------------------- |
| `WebModule`, `startWeb` and the two `describe` hooks | the web client                                    | each feature's module               |
| The list of modules, and the generated types         | the distribution                                  | the web client                      |
| `act`, `find`, `live` and the file route             | [the web server](web-server.md)                   | the web client                      |
| `madeWith` on a listed file                          | [files](files.md)                                 | `describeFile` and `describeForget` |
| What a forget erases                                 | [events and forgetting](events-and-forgetting.md) | the confirmation's words            |

## Designer's calls and assumptions

- **`describeForget` gives a call and not only a subject.** Every forget is an operation, and the
  page can't know which one removes a code run.
- **An old message is looked up before it is sent.** Sending again with the same ID is safe too, but
  it would post an old message before you could discard it.
- **Unsent messages live in plain browser storage.** v1 does the same. The words were typed on that
  device, and a signed-out device keeps none.

## Accepted risks

- **A message can read as not sent after it was posted and forgotten.** This takes a lost answer,
  and then a forget from another device before this page asks again. The kernel's answer says that
  the record was forgotten, and you discard the message.

- **A picture is lost when the browser clears its own database.** You see the message with its files
  marked missing, and add them again.
- **A press whose answer never came is lost on a reload.** The page shows what nixie holds, and you
  press again. Only messages are kept over a reload.

## Builder decides

- Whether the client becomes a package or keeps its folder, as long as the entry holds only its
  list.
- The names of the browser's storage keys, and the layout of an unsent message.

## Done when

- A second distribution shows its own three pages with no change to the client.
- The same press sent twice at once acts once.
- A post whose answer was lost, then a reload and a restart of nixie, posts once.
- A message written with no network is there after a reload. After 2 minutes it waits for a press.
- Forgetting a file that a code run sent forgets the code run, after the page says so.
- Each v1 test named above passes in its v2 form.

## Out of scope

- How a feature draws something rich inside the conversation.
- What each feature's page looks like.
