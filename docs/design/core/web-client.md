# The web client

- **Decision records:** [0006](../../decisions/0006-own-client.md),
  [0069](../../decisions/0069-operations-are-the-only-api.md)
- **Read with:** [the web server](web-server.md), which owns every request the client makes, and
  [the browser lock](browser-lock.md), which owns the cover

nixie's web client has two halves. The system half draws what every feature shares: questions,
activity, the lock and sign-in. Each feature's module draws the rest, such as the notebook. Each
distribution lists its own pages, a module can add its lines to a forget, and an unsent message is
still there after a reload.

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

v2 does every row, except where a row says otherwise. The tests named are v1's, and v2 covers them
under its own titles.

| What v1 does                                                                                                    | v2            | v1 test, or the reason for a change                                                                                                                                        |
| --------------------------------------------------------------------------------------------------------------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Keeps an unsent message over a reload, with its pictures and when you wrote it                                  | kept          | `it keeps the images of an unsent message across a reload, and sends them with it`, `it keeps when you wrote an unsent message across a reload`                            |
| Holds a message over 2 minutes old until you press Send                                                         | kept          | `it holds a message that passed 2 minutes old while its send waited, instead of retrying it`                                                                               |
| Tries again by itself after no answer, with growing pauses, and at once when the page or the network comes back | kept          | `it retries a send the API did not answer after growing pauses, and sends it once the API answers`, `it retries a waiting send at once when the browser comes back online` |
| Leaves a refused message for you                                                                                | kept          | `it leaves a send the API refused for you to retry`                                                                                                                        |
| Sends waiting messages one after another, in order                                                              | kept          | `it sends a stored message with images before one you send while its images load`                                                                                          |
| Never sends a message that another tab discarded                                                                | kept          | `it never sends a message that another tab discarded while its send waited in the queue`, `it keeps the 500 newest discards, dropping the oldest first`                    |
| Drops a message that was forgotten from its own storage                                                         | kept          | `it drops a forgotten message from memory and device storage`                                                                                                              |
| Keeps a message whose pictures don't read back, and sends nothing for it                                        | kept          | `it keeps a stored message unsent when its images do not read back after a reload`                                                                                         |
| Lists what quotes a message before you forget it                                                                | built in part | v2 has a test for each module's lines. Files and the notebook give theirs, and no other module does                                                                        |
| Names the task or the message that a file came from                                                             | kept          | None found                                                                                                                                                                 |
| Shows no recovery code unless the stored copy is the one it sent                                                | kept          | `it shows no recovery code when the vault holds another recovery copy than the one it sent`                                                                                |
| Gives a new passkey its own copy of the lock's key, in the two prompts of adding it                             | kept          | `it gives a passkey added with a passkey that holds a copy its own copy, in the 2 prompts of an add`                                                                       |
| Fixes its pages in one app                                                                                      | changed       | A second distribution would have to copy the client                                                                                                                        |

## Contracts

### The list of pages

```ts
// The distribution's web entry, and the only web file that a second distribution writes.
startWeb({
  modules: [conversationModule, filesModule, remindersModule, gardenModule], // in the bar's order
});
```

```ts
// A module writes its feature's name, as in WebModule<'files'>. The type then refuses another
// feature's name in the fields named here. erasingOperations, programOperations and each forget take
// only its own names. needs, watches and subjects.types take core's too. A list of modules is of
// WebModule<string>.
interface WebModule<Feature extends string> {
  // …existing fields

  // Left out of the bar and the routes when the session holds none of them.
  needs?: readonly string[];

  // Each operation that posts what you write on one of this module's pages.
  sends?: readonly MessageSend[];

  // This module's own forget, for the subjects that its subjects.types names. Left out, the page
  // runs kernel.forget.
  forgets?: (subject: SubjectRef) => ForgetCall<Feature>;

  // What this module's feature keeps that quotes, links to or holds the subject. null for nothing.
  describeForget?: (
    subject: SubjectRef,
    read: ReadAct,
  ) => Promise<ForgetDescription<Feature> | null>;

  // What this module can say of where a file came from. The page asks every module, and shows each
  // line. So one names the task whose thread the file is in, and another says that a code run sent it.
  // forgetNote says what a forget of the file takes with it, which the page shows before you press.
  describeFile?: (
    file: ListedFile,
    read: ReadAct,
  ) => Promise<{ label: string; to?: string; forgetNote?: string } | null>;

  // A mark on files that this module knows, such as "Sent to you", by the file's ID. The files page
  // asks once for each page of its list.
  markFiles?: (files: readonly ListedFile[], read: ReadAct) => Promise<ReadonlyMap<string, string>>;

  // The zone nixie is set to. One module at most. With none, a page uses the browser's.
  readZone?: (read: ReadAct) => Promise<string>;

  // The times that a card offers when you put it off. One module at most: rules, in the standard app.
  // Until it answers, or with none, a card offers an hour, 18:00 and 08:00.
  readLaterTimes?: (read: ReadAct) => Promise<LaterSettings>;
}

// Two more fields of a module, for what it adds to pages it doesn't own.
interface WebModule<Feature extends string> {
  // One line above every page, such as a backup that is late. It draws nothing when it has nothing to
  // say.
  Notice?: ComponentType;

  // The notes to draw in the timeline of the thread on show, the conversation's or a task's. A module
  // whose notes belong to one thread gives none for the others.
  useTimelineNotes?: (threadID: string) => TimelineNotes;
}

// Two more, for the browser lock.
interface WebModule<Feature extends string> {
  // What a lock that you press would end in any tab of this browser, such as "Your call ends." The
  // page asks before it locks. null for nothing.
  describeLock?: (read: ReadAct) => Promise<string | null>;

  // What the cover still offers while the browser is locked, such as a call's "Hang up".
  OnCover?: ComponentType;
}

// Two more, for a module that keeps something only a passkey opens. In the standard app that is the
// vault, which also brings the page "Locked secrets".
interface WebModule<Feature extends string> {
  // Which passkeys a press may offer, and the key to send beside its tap. One module at most.
  tapOpener?: TapOpener;

  // What you may do next, once this browser added a passkey. null for nothing.
  readPasskeyNote?: (nixie: NixieClient) => Promise<ReactNode>;
}

interface ForgetDescription<Feature extends string> {
  lines: readonly { sentence: string; items: readonly string[] }[]; // "2 notes quote it, and stay:"

  // The action to run in place of a plain forget, when what you forget was made together with more: the
  // code run, for a file it sent. The page takes it from the module that owns the subject, or else from
  // the one that owns madeWith. For an action, which no module owns, it takes it from any module.
  forget?: ForgetCall<Feature>;

  // What the subject was made with, from the module that owns the subject.
  madeWith?: SubjectRef;
}

// One operation with its own input, so a wrong pair fails the type check.
type ForgetCall<Feature extends string> = {
  [Name in OperationOf<Feature>]: { operation: Name; input: InputOf<Name> };
}[OperationOf<Feature>];
```

### What a page shows

```ts
// Inside the client, in the component that shows the thread. nixie counts you as watching it for as
// long as the component is on the page and the page is on screen. A page without it shows no thread.
useShownThread('conversation');
```

### Thumbnails

```tsx
// Loads once it is seen, and draws nothing for a file with no thumbnail. The files and images pages
// use it.
<Thumbnail fileID="fle_8d1c" alt="chart.png" />;

await openFile(options, 'fle_8d1c', { size: 'thumbnail' }); // the bytes of the server's thumbnail
```

### The microphone

```ts
// Whether this browser lets the page listen. It follows what you change in the site's settings.
const { access, request } = useMicrophoneAccess();
// access: 'checking' | 'not-asked' | 'asking' | 'on' | 'blocked' | 'failed' | 'unavailable'
request(); // on your press: the browser asks you, and the page lets go of the microphone at once
```

### Calls and their types

```ts
// Generated from the distribution's operations into its web entry's folder.
declare module '@heynixie/contract' {
  interface Operations {
    'garden.list-beds': { input: {}; output: Bed[] };
    'garden.water': { input: { bed: string }; output: null };
  }
}

// Inside the client. One button. bed is the value that a query answered.
// When it changes, the next press is a new one.
const press = usePress('garden.water', bed);
const end = await press.run({ bed: bed.id });
// → { kind: 'done', value: null }

interface Press<Name extends OperationName> {
  name: Name;
  run: (input: InputOf<Name>) => Promise<PressEnd<Name>>;
  state: 'idle' | 'sending' | 'waiting-for-tap' | 'retrying';
  openSheet: (() => void) | null; // set when the browser opens the passkey sheet only after a press
}

<PressWait press={press} />; // beside the button: what the press waits for, and the sheet's button

type PressEnd<Name extends OperationName> =
  | ResultOf<Name> // the kernel's result
  | { kind: 'tap-cancelled' }
  | { kind: 'tap-refused'; why: string } // the tap failed the check
  | { kind: 'no-passkey' } // you left the page that adds one
  | { kind: 'lock-closed'; sentence: string } // this passkey can't open what the press needs
  | { kind: 'no-answer' }; // nixie may have done it. The next press sends the same ID
```

### An unsent message

```ts
// In a module. The browser stores the words, never the input. toInput builds the input each time
// the message goes out, so a message stored before an update still goes out correctly after it.
sends: [
  buildMessageSend('garden.note', (message) => ({ bed: message.about.id, text: message.text })),
];

// On the module's page.
const unsent = useUnsentMessages();
unsent.add({ operation: 'garden.note', about: { type: 'garden.bed', id: 'b3' }, text, files });
```

```ts
// Kept in the browser's storage. Pictures and recordings go in the browser's database, by its ID.
interface UnsentMessage {
  clientActionID: string;
  operation: string; // that posts it, such as 'conversation.post'
  about: SubjectRef | null; // whose page you wrote it on, such as a task. null for the conversation
  sessionID: string; // the ID protects only the session that made it
  text: string;

  zone: string;
  writtenAtMs: number;
  files: readonly { name: string; mediaType: string; uploadedAs: string | null }[];
}

type UnsentState =
  | 'sending'
  | 'sent' // nixie has it, and the page hasn't read it yet
  | 'waiting'
  | 'held'
  | 'refused'
  | 'asked' // it waits for your approval
  | 'maybe-sent' // nixie may have posted it, so it never goes out again
  | 'files-missing';
```

## Constraints

### Pages

- A module also says which events make its page read again, in `watches`. It names its operations
  that erase your text for good, in `erasingOperations`, so a card about one says that older backups
  keep the text. It names those that run a program, in `programOperations`, so a card shows the
  program in a closed part.
- A module watches `events.erased` for each read that shows words a forget can take, so they leave
  every open page. A test in the distribution checks every module.
- One forget can erase a hundred records. After the last erase, the page does each read that a
  module watches for an erase once.
- A module can draw notes in a thread's timeline, with `useTimelineNotes`. Memory does, in the
  conversation alone.

- The system half imports no module, and a module imports no other module. A check reads the
  imports.
- The web client is a package, and a distribution's web entry may import it. The contract package
  names no operation of any feature: its `Operations` interface is empty until a distribution, or
  the verify tool, fills it.
- The questions and activity pages belong to the system half, so a new feature shows up in them with
  no page of its own. The devices module owns the page of browsers, and the page of passkeys with
  the automatic lock.
- A module's page that the session can't use never shows, and its address says so.
- An open card closes when another device answers it.
- A module that throws while it draws leaves the rest of the page working.
- A page opens a feed when it comes on screen and closes it when hidden. While on screen it calls
  `live.show` once each feed has opened, on each change of thread and every 60 seconds.
- A page under the lock's cover sends no `live.show`, and sends one at once when the cover lifts.
- Each `live.show` waits for the last one to end, for at most 10 seconds, so nixie hears of the
  threads in order unless a call hangs for longer.
- `/sign-in/finish` clears the address's fragment, waits for an unlock, and then calls
  `session.finishSignIn`. It opens `to` when the sign-in finished. A refusal shows its reason and
  the way on.

### Forgetting

- The confirmation asks every module, and shows each one's lines in turn.
- When a module fails or takes over 5 seconds, the confirmation says that it couldn't check that
  feature, and still offers the forget.
- An item that the assistant marked private reads "a private note", and never its title.
- The module whose `subjects.types` names a type owns it, and the build's check refuses a second
  owner. The page runs one action: the `forget` that its owner describes, or else the one described
  by the owner of `madeWith`, or else the owner's `forgets`, or else `kernel.forget`. No module owns
  an action, so for one the page takes the `forget` that any module describes, such as the code
  module's for a code run. When two modules describe one, the page forgets nothing and says why.
- The confirmation lists what else the forget takes. After the forget, the page offers nothing more.
- The files module owns every file and names no feature. For a file that a code run wrote, it gives
  the code run as `madeWith`. The code module then lists the code run's other files, and gives
  `code.forget` as the action.
- A message that sent a file of a code run is forgotten alone. The conversation's module says that
  the file stays, and that you can forget it on the Files page.
- When you forget a rule, a task or a part of the instructions in another tab while its form is
  open, the form closes if you changed nothing in it. If you changed something, the form keeps what
  you wrote until you leave.
- When another feature's events change what a feature shows, the distribution's web entry adds a
  module that holds only that watch. The list of tasks is read again on the events of `time` this
  way.

### A press

- One ID lasts from the press until nixie answers. Any answer ends it, a refusal included, except
  two: an act refused for a tap is pressed again under the same ID, and so is one answered `stopped`
  before anything began.
- After no answer, or a 408, 429 or 5xx, the client tries again with the same ID for up to a minute.
  Then it says that nixie may have done it, and keeps the ID for the same press in the next 2
  minutes, from any page. Once the page shows something newer, the same press takes a new ID, so
  nixie never gives it an old answer. A change back counts as newer: after a pause and a resume, the
  next pause is a new press. So each button gives `usePress` what the page shows of the thing that
  the button changes.
- When the browser refuses to open the passkey sheet without a new press, the press stays at
  `waiting-for-tap` and keeps its options. `PressWait` shows a button, "Use your passkey", which
  opens the sheet at once, under the same ID. Options that have lapsed are asked for again.
- A changed input takes a new ID.
- When the session ends, the client stops retrying its presses.
- The client sends an ID with every change and with no read, because a kept read would fill
  activity.
- `failed` or `tooLate` with `mayHaveGone` reads as "this may have gone out", and never as "nothing
  went".

### Locked secrets

The vault's module does all of this. The system half of the client knows nothing of a lock.

- The browser opens each new copy of the lock's key once before it sends the copy.
- It shows a recovery code only after it has read the stored copy back and found it the same. After
  a lost reply it shows none, and says to make a new one.
- When a passkey that holds a copy allows a new passkey, the browser makes the new one's copy in the
  same two prompts. If the new passkey can't take the key as it is made, the page offers to add the
  copy straight after.
- A passkey added with a host code opens no locked secret. The page says so and offers the recovery
  code.

### Unsent messages

- A message is stored before its first send.
- After a reload or a lost answer, the client asks `operations.find` before it sends. A posted
  message leaves the list. A failed one shows as refused, with nixie's reason, and your Send gives
  it a new ID.
- When the feed says that something was forgotten, the client asks `find` again about each message
  it keeps. Every tab drops a message whose record was forgotten. When an action ends, the client
  asks again about each message that waited for your approval.
- A message shows as maybe sent, with Discard alone, when nixie may have posted it or no longer
  keeps its result.
- A message written over 2 minutes ago waits for Send or Discard, and shows its age. The client asks
  `find` before it shows one as unsent.
- A message that another session wrote waits too, whatever its age, and the page says that it may
  already be posted. Sending it takes a new ID.
- Only one tab of a session at a time sends the messages about one thing. A lock of the browser's
  own, named for the session and the thing, decides which.
- A message that you chose to send keeps trying by itself.
- A request that stays open for a minute counts as unanswered, so the client tries again. An upload
  gets a minute, plus a second for each 64 KB. Each try that got no answer doubles the time for its
  bytes, until it allows for 2 KB a second.
- At its limit, the client stops an upload. It never stops a post, because nixie may be posting it.
  An answer that comes after the limit changes nothing.
- Messages about one thing go one after another, in the order you wrote them, and show on its page.
  A held or refused one stops no other.
- A file is uploaded before its message, and a retry reuses the upload. When a post is refused with
  `no-file`, the client uploads again and posts once more under a new ID. A second `no-file` shows
  as refused.
- A page on screen keeps showing a message that another tab posted, until the page reads the
  conversation again.
- A discard reaches every tab through the browser's storage. The 500 newest discards are kept.
- Signing out removes every unsent message, after the page says how many there are. It also ends the
  session's other tabs, so none of them stores another message.
- With each `find`, the client checks that the browser still holds the page's own session. When
  another tab has signed in anew, the old page ends.
- A lock hides unsent messages, and nothing is sent while the browser is locked.
- When the browser's storage is full or refused, the page says that the message is kept only until
  you close it.

### What arrives in the middle

| Arrives                | A press                                                 | An unsent message                                                                         | A forget's confirmation                           |
| ---------------------- | ------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------- |
| a forget               | The page reads again, and the press gets nixie's answer | A posted one that was forgotten leaves the list                                           | The subject is already gone, and the page says so |
| a pause                | nixie answers that it is held                           | It posts, because the conversation runs while nixie is paused                             | Runs                                              |
| a crash or restart     | Tries again with the same ID                            | `find` first, then the same ID                                                            | Opens again and asks each module again            |
| a silent service       | Tries again with growing pauses, up to a minute         | Tries again with growing pauses. Once nixie answers, one over 2 minutes old waits for you | Names the feature it couldn't check               |
| the same request twice | One action                                              | One message                                                                               | The second forget finds nothing left              |

## Shared with other pieces

| Contract                                             | Owner                                             | Who relies on it                    |
| ---------------------------------------------------- | ------------------------------------------------- | ----------------------------------- |
| `WebModule`, `startWeb` and the two `describe` hooks | the web client                                    | each feature's module               |
| The list of modules, and the generated types         | the distribution                                  | the web client                      |
| `act`, `find`, `live` and the file route             | [the web server](web-server.md)                   | the web client                      |
| `madeWith` on a listed file                          | [files](files.md)                                 | `describeFile` and `describeForget` |
| What a forget erases                                 | [events and forgetting](events-and-forgetting.md) | the confirmation's words            |

## Designer's calls and assumptions

- **`describeForget` gives an action and not only a subject.** Every forget is an operation, and the
  page can't know which one removes a code run.
- **An old message is looked up before it is sent.** Sending again with the same ID is safe too, but
  it would post an old message before you could discard it.
- **Unsent messages stay on the device you typed them on.** A signed-out device keeps none.

## Accepted risks

- **A message can read as not sent after it was posted and forgotten.** This takes a lost answer,
  then a forget, and then a new sign-in in this browser. The new session can't ask about the old
  session's message, so the page says that it may already be posted, and you discard it.
- **A file can be uploaded twice when the answer to its upload is lost.** The second upload takes
  time. The [files](files.md) service removes the first after an hour, because no message arrives
  for it.
- **A message can leave the page for a moment when the browser's storage is full.** This happens
  only when a second open tab posts the message and has no room to tell the first. The message comes
  back when the page next reads the conversation.
- **A picture is lost when the browser clears its own database.** You see the message with its files
  marked missing, and add them again.
- **A press whose answer never came is lost on a reload.** The page shows what nixie holds, and you
  press again. Only messages are kept over a reload.

## Builder decides

- The names of the browser's storage keys, and the layout of an unsent message.

## Not built yet

- **`AfterForget`.** It is to be an optional part of a module: one line under a forget that is done.
  [Backups](../features/backups.md) needs it.
- **A feature that uses `Notice` or the microphone.** [Backups](../features/backups.md) needs the
  first, and [calls](../features/calls.md), [voice](../features/voice.md) and
  [wall screens](../features/wall-screens.md) the second.
- **The `forget` of an action.** The page takes a described `forget` only from the owner of the
  subject or of `madeWith`. So for an action it runs `kernel.forget`, whatever a module describes.
- **A message that waits in a pause.** The conversation answers you while nixie is paused, and is to
  wait until you resume.
- **Notes in a task's timeline.** Only the conversation draws what `useTimelineNotes` gives.
  [Moments](../features/moments.md) and [tasks](../features/tasks.md) need it on a task's page.
- **`describeThread`**, an optional field of a module. It gives the label and the link of a thread
  that the module's feature owns. The [conversation](../features/conversation.md) and
  [tasks](../features/tasks.md) need it.

  ```ts
  // { label: 'the task "Seed order"', to: '/tasks/6f1c' }, or null for a thread of another feature.
  // atMs: the moment in the thread that the link opens at
  describeThread?: (
    asked: { threadID: string; atMs: number },
    read: ReadAct,
  ) => Promise<{ label: string; to: string } | null>;
  ```

- **A card above every page.** You find a new open card on the questions page, and the conversation
  links to it with a count. Nothing brings it above the page you are on.
- **A page for limits** in the system half. [Devices](../features/devices.md) is to add its own
  pages.
- **A module's lines about a forget,** for every feature but the conversation, files, code runs and
  the notebook, such as memory and tasks.
- **The spans of an unsent message.** The composer can't tell a paste from typing, so a message that
  waits keeps no spans.
- **A box to write to a task on its page.** The page shows the task and takes no message.
- No test answers a card on one device while another shows it on screen. One test covers a page that
  was hidden meanwhile.

## Out of scope

- How a feature draws something rich inside the conversation.
- What each feature's page looks like.
