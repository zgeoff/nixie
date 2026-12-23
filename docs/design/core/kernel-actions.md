# Actions, questions and answers

- **Decision records:** [0002](../../decisions/0002-approvals.md),
  [0059](../../decisions/0059-the-rules-are-the-consent.md),
  [0066](../../decisions/0066-presence-is-opaque-evidence.md),
  [0068](../../decisions/0068-an-action-runs-once-under-its-callers-key.md),
  [0078](../../decisions/0078-one-check-before-the-rules.md)
- **Read with:** [sends](sends.md), which owns everything after an action leaves nixie, and
  [events and forgetting](events-and-forgetting.md)

Everything nixie does is an action: a call to one operation, judged by the rules, recorded, and
shown to you as a card when the rules ask. The path from a call to its result is built, and
[features and operations](../../architecture/features.md) describes it. Five things are missing. You
change a card and the assistant never learns what you changed. Words that the assistant marked
private can't be opened. A feature can't tell what its caller may do, or see which cards wait on
something it owns. The rules never hear your answers. This design adds those, and settles what
happens when something interrupts an action.

## Shape

```mermaid
flowchart LR
  call --> check
  check --> rules
  rules -->|allow| prepare
  rules -->|deny| result
  rules -->|ask| card
  card -->|reject, expiry, withdrawal| result
  card -->|"approve, with your edits"| claim
  claim -->|onAnswered| prepare
  prepare --> apply
  apply --> result["result, with the edits"]
```

The claim is the commit that takes your answer. Everything that must happen exactly once for an
answer happens there.

## Behaviours

| What v1 does                                                                                   | v2                   | v1 test to carry across, or the reason for a change                                                                         |
| ---------------------------------------------------------------------------------------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Checks an answer against the card you saw, its edits included                                  | kept, built          | `it refuses a mail edit against a stale action hash before it reads the edit`                                               |
| Queues the card as shown when an edit equals it                                                | kept                 | `it queues the card as shown when the edit equals it`                                                                       |
| Tells the assistant which part of a mail you changed                                           | kept, for every card | `it sends only the part of a mail that changed`. v1 did it for mail alone                                                   |
| Refuses an edit beside a rejection                                                             | kept, built          | `it refuses a mail edit on a decline`                                                                                       |
| Runs an approved call once, with the version you approved                                      | kept, built          | `it runs the approved call once, with the step run, the sequence of the stored call and the approval`                       |
| Gives a kind of card its own time to lapse, and a card you put off a full one after it returns | kept, built          | `it takes the lapse of a family from the config`, `it lapses a deferred proposal one lapse interval after its return time`  |
| Refuses to put a card off past the action's deadline                                           | kept, built          | `it refuses a deferral that ends at or after the deadline`                                                                  |
| Returns a card you put off after quiet hours                                                   | changed              | You name the time, so it returns then. Only a notification waits for the morning                                            |
| Joins two tasks that ask for the same thing in one card                                        | changed              | Each action is its own, as record 0068 says. Two tasks give two cards                                                       |
| Closes an older card about the same thing from the same asker                                  | kept, built          | `it keeps the open proposal of the same thing from another proposer`                                                        |
| Lets whoever asked take a card back                                                            | kept, built          | `it refuses a caller that holds no stake`                                                                                   |
| Answers several routine cards in one press, each apart                                         | kept                 | `it asks for one approve per routine row against the hash its line shows`. The page sends one `kernel.answer` for each card |
| Counts a card as seen after 2 seconds on screen                                                | kept, built          | `it reports a card that stayed on screen for 2 seconds`                                                                     |
| Suggests a rule after 3 approvals, and stays quiet after a no                                  | kept                 | The kernel tells the rules each answer. [Rules](rules.md) holds the tests                                                   |
| Leaves a private note closed until you press, and lets the assistant see when you opened it    | kept                 | v1's notebook tests hold it. Here it works for a card and an activity row of any feature                                    |
| Counts, on an activity row, a call whose words were forgotten                                  | kept, built          | The record stays, with no words                                                                                             |
| Lets the assistant ask to forget a call of its own thread                                      | kept                 | v1's test that the forget tool reaches a tool result of the thread that calls it. `tx.forget` takes such an action, below   |

## Contracts

### What you changed on a card

```ts
// The user approved "Water the beans" after changing the time.
await tasks.notice(late);
// late.result → { kind: 'done', actionID, value, edits: [{ path: ['at'], label: 'When', value: '10:00' }] }

// A feature that treats your words apart from the assistant's
const isWordedByYou = isUser(tx.action.actor) || tx.action.edits.length > 0;
```

```ts
// The kernel module.
interface UserEdit {
  path: readonly (string | number)[]; // in the operation's input
  label: string; // the card's line
  value?: JsonValue; // the new value. Left out for a private line, except on tx.action
  isPrivate?: true;
}

interface ApplyTx<S extends Scope, Intent> {
  action: { /* …existing fields */ edits: readonly UserEdit[] }; // [] when you changed nothing
}

// On every kind of ActionResult that ends or sends an approved action: done, refused, denied, failed,
// revoked, sending and sent. Left out when you changed nothing.
type ActionResult = /* …existing kinds */ { edits?: readonly UserEdit[] };

// The sealed part of the event that keeps the edited input today.
'kernel.action-edited': { input: StoredInput; edits: readonly UserEdit[] };
```

### Words the assistant marked private

```ts
describe: (input) => ({
  sentence: 'Write a private note.', // never holds the private words
  fields: [{ label: 'Text', value: input.body, isPrivate: true }], // any kind of line takes it
});

// What a client gets, for a card or an activity row
const [card] = await you.act('kernel.questions', { state: 'open' });
// card.description.value.fields → [{ label: 'Text', isPrivate: true }]

const opened = await you.act('kernel.result', { actionID, showPrivate: true });
// → { result, input, card } with the words, and nixie notes that you opened them

await tx.readPrivateOpenedAtMs(note); // → 1766450000000, or null
```

```ts
interface ResultRequest {
  actionID: ActionID;
  showPrivate?: true;
}

interface ResultOutput {
  // …existing fields: result, input
  card: Description | null; // the open card with its private lines, only with showPrivate
}

interface ReadTx<S extends Scope> {
  // …existing members
  // When you last opened the private words of an action that read, wrote or used the subject.
  readPrivateOpenedAtMs: (subject: OwnSubject<S>) => Promise<number | null>;
}

'kernel.private-opened': { byActorID: string }; // in clear, on the action
```

### Who is asking

```ts
// The code feature gives a script your notes only when its caller may read them.
const text = tx.action.holds('notebook.read', [note]) ? await notes.readText(tx.wired, note) : null;
```

```ts
interface ActionOrigin {
  // …existing fields: actor, cause
  onlyUses: readonly UseLimit[]; // such as the one account a task is held to
  // Whether the caller can call the operation now, on each of the things when any are named.
  holds: (operation: string, uses?: readonly SubjectRef[]) => boolean;
}

// check, impact, prepare and apply all get it.
interface ApplyTx<S extends Scope, Intent> {
  action: ActionOrigin & {/* …existing fields */};
}

interface UntypedCapability {
  // …existing members
  origin: ActionOrigin; // for a service that calls a port in the caller's name
}
```

### Which cards wait

```ts
const cards = await tx.readOpenQuestions({ uses: desktop }); // cards about what the feature owns
```

```ts
interface ReadTx<S extends Scope> {
  // By cause, as today, or by a subject of this feature's own that the action uses.
  readOpenQuestions: (about: SubjectRef | { uses: OwnSubject<S> }) => /* …as today */;
}

// Every open question, for a notifier. Only the distribution makes the port.
const ports = createKernelPorts();
createNotifications({ readWaiting: ports.readWaitingQuestions });
startHost(installation, { /* …existing plan */ ports });

type ReadWaitingQuestions = WiredReadPort<[], readonly WaitingQuestion[]>;

interface WaitingQuestion {
  questionID: QuestionID;
  shortID: string;
  actionID: ActionID;
  operation: string;
  actorID: string;
  cause: readonly SubjectRef[]; // tells whether a thread waits on a card
  why: 'ruling' | 'send' | 'unknown-send';
  raisedAtMs: number;
  seenAtMs: number | null;
  laterUntilMs: number | null; // no event says that it is back, so wake by this time
  expiresAtMs: number | null;
}

```

### Hearing each answer

```ts
startHost(installation, { /* …existing plan */ onAnswered: rules.recordAnswer });

// The kernel module.
interface HostPlan {
  onAnswered?: WiredPort<[AnsweredAsk], void>;
}

interface AnsweredAsk {
  questionID: QuestionID;
  actionID: ActionID;
  choice: 'approve' | 'reject';
  answeredBy: Actor;
  atMs: number; // when you answered
  isEdited: boolean;
  reason: RulingReason; // why the rules asked
  asked: Omit<PolicyInput, 'check' | 'presence'>; // before your edits
}
```

### What a feature offers

```ts
kit.feature({
  about: 'Your mailbox', // one line for the model's list of tool groups
  operations: {
    'mail.send': kit.operation({
      isOffered: (tx) => readHasMailbox(tx), // hides the tool. The operation still refuses by itself
      // …
    }),
    'memory.recall': kit.operation({
      recordsUse: ['memory.surfaced'], // the only kinds that this read may append
      impact: () => READS,
      // …
    }),
  },
});
```

```ts
interface UntypedCapability {
  listOffered: (wired: WiredRead) => Promise<readonly Listing[]>;
}

interface Listing {
  // …existing fields
  group: { name: string; about: string | null }; // the feature
}

interface WriteTx<S extends Scope> {
  // Also takes a call: an action whose cause names a subject of this feature's own, or one in the
  // cause of the action that forgets.
  forget: (subject: OwnSubject<S> | { type: 'kernel.action'; id: string }) => Promise<ForgetResult>;
}

interface WiredRead {
  // …existing members. For the rules, which judge a server's tool that arrives while nixie runs.
  readInstalled: () => {
    operations: readonly (Listing & { broughtBy?: string })[];
    subjectTypes: ReadonlySet<string>;
  };
}

interface Host {
  readStatus: () => Promise<Status>; // what kernel.status returns, for a health check
}
```

## Two cases against the contract

**A task writes a private note, and you change it.** The card says "Write a private note." with one
closed line. You press "Show private", and the page calls `kernel.result`. You change the text and
approve. The claim keeps the new input and the edit, sealed. `apply` reads `tx.action.edits` with
the words. The task reads that you changed "Text", and that the change is private. The activity row
shows the sentence and a closed line. No search finds the words. The assistant later reads that you
opened the note.

**You approve during a pause, and nixie restarts.** `kernel.answer` returns `held`, and nixie keeps
the answer with your edits and your tap. After the restart you resume. The kernel draws the card
again. When it differs from the one you saw, nixie asks again. When it is the same, the rules judge
the answer at the time you gave it, the claim commits, `onAnswered` fires once, and the action runs.

## Constraints

### Edits

- An edit that equals the card's value isn't recorded. A field that an edit cleared isn't listed.
- The edits and the edited input commit with the claim, before `prepare`. An action that then fails,
  or that a rule denies in the commit, still shows the input you approved.
- When a rule denies an answer before the claim, the edits aren't kept and the card stays open. The
  ruling is recorded, as today.
- The kernel cuts known secrets out of a value before a caller reads it.
- An edit goes when the input goes: with a forget of the action, or of anything the card was drawn
  from. The result then has no `edits`.
- An action with a secret in its input can't wait on a card, so an edit never holds one.
- What you fill in for a send's own question isn't an edit. It goes to the next attempt.

### Private words

- A private line gives `kernel.questions`, the kept summary, the search and a late notice its label
  and no words, while the card waits and after it ends.
- An action with a private line gives its input and result only to the actor who asked, and to you
  with `showPrivate`.
- An action that its operation marks private, through `isPrivate`, hides its sentence too, as today.
- You can approve, edit or reject a card without opening it first. The card says that it holds
  private words.
- `showPrivate` returns `forgotten` for what was forgotten, and notes no opening then.
- Only your own client holds `kernel.result`. The assistant's tools never list it.
- An answer to a card needs the same version whether or not you opened it.

### Who is asking

- `holds` answers for the capability that made the call: its operations, and its limits on what they
  may use. A question keeps both, so an action that runs after your answer gets the same reply.
- Narrowing a thread later doesn't change what a waiting action holds. The rules still judge it.
- `holds` is false for an operation that has gone, and for a question of an older store that kept no
  operations.
- `holds` never asks the rules. A feature uses it to leave something out, and never to allow
  something.

### Answers

- `onAnswered` fires in the claim of an approval, or in the commit of a rejection. It doesn't fire
  for a later, an expiry, a withdrawal, or a question that a send raised.
- It runs in a savepoint. When it throws, its writes roll back, your answer stands, and the fault
  shows in nixie's health.
- For a rejection, the kernel works out the impact from the stored input at that moment. When that
  fails, the hook isn't called, and the fault shows in nixie's health.
- The first answer that commits counts. Any other gets `closed`, with what became of the action.
- Several cards answered at once are several calls to `kernel.answer`. A stale one undoes no other.
- The proof of a tap covers the whole input of `kernel.answer`, so it covers the card's version, the
  choice and the edits.
- A held answer keeps its tap. The rules judge it with the time you answered, and refuse one whose
  passkey you have removed since. A restore drops every held answer, so nixie asks again.
- A rejection records who rejected, the note and the time, and no edits. Whoever asked reads the
  note.
- A call that you rejected isn't asked again in the same stretch of work. Its result names the
  earlier card.

### Reads that record their own use

- An action whose impact says that it changes nothing may append only the kinds in `recordsUse`, and
  only of its own feature. Any other event fails it, as today.
- Such an action is still a read to the rules, and still routine in activity.

### Offered operations

- `isOffered` hides an operation from `listOffered` alone. A call by name still runs its check and
  the rules. When `isOffered` throws, the operation shows.
- `findAction` answers for an operation that a release removed or that a feature took away, whether
  or not a feature that brings others is installed.
- The kernel's own operations carry no word for a model about a thread or a task, and no `toolName`.
  The assistant's tools name and word them, exactly as they read now.

### Waking and waiting

- A notifier wakes on the subject type `kernel.question`, as a worker can today, and by the earliest
  `laterUntilMs`.
- `readWaitingQuestions` throws when it is called before `startHost` takes the ports.
- `kernel.activity({ actionID })` returns that one record, however old, with a null summary when its
  words were forgotten, and an empty page for an ID that names nothing.

### What arrives in the middle

| Arrives                                           | Before the claim, or with no card                                             | A card is open                                             | `prepare` runs                                                                                | Your answer is held                              |
| ------------------------------------------------- | ----------------------------------------------------------------------------- | ---------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| a forget of the action, or of what the card shows | ends as failed, and keeps nothing                                             | withdrawn. The asker hears that it was                     | cut off once. Ends as failed, and the edit is erased                                          | withdrawn, and the answer goes                   |
| a stop of the work                                | ends as `revoked`                                                             | withdrawn                                                  | runs to its end, then `revoked`, and `apply` never starts                                     | withdrawn                                        |
| a pause                                           | a call inside nixie runs, and a send waits                                    | stays. An approval is held, and a rejection counts at once | goes on, and its send waits                                                                   | stays held until every hold on it goes           |
| a crash or restart                                | A call that didn't commit never happened, and its key finds nothing           | stays                                                      | ends as failed, says that part of it may have run, and never runs again. The edits still show | goes on once nothing holds it                    |
| a silent outside service                          | `prepare` reaches nothing outside, so it can't wait on one                    | nothing to see                                             | the same                                                                                      | nothing to see                                   |
| the same request twice                            | One action under one key. A second waits for the first, then reads its result | The second answer gets `closed`                            | One claim, so one `prepare`                                                                   | The later answer takes the place of the held one |
| an older store                                    | A missing `edits` reads as none                                               | `holds` is false                                           | can't be there                                                                                | runs as today                                    |
| a rule that changed                               | judged by the new rule                                                        | The answer is judged again. A deny leaves the card open    | judged again in the commit                                                                    | judged again when it runs                        |
| a card that lapses                                | nothing to lapse                                                              | expires, and the asker hears it                            | the answer came first, so it runs                                                             | doesn't lapse while the answer is held           |

## Contracts shared with other pieces

| Contract                                                     | Owner                                                     | Who uses it                                                                    |
| ------------------------------------------------------------ | --------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `UserEdit`, and `edits` on a result                          | the kernel                                                | The assistant's tools word it, for a success and a failure. Threads pass it on |
| `isPrivate` on a line, `showPrivate`                         | the kernel                                                | the web client draws one closed part for a card and an activity row            |
| `ActionOrigin` and `capability.origin`                       | the kernel                                                | the agent and threads, when they call a feature's port for a thread            |
| `AnsweredAsk`, `readInstalled`                               | the kernel                                                | rules, through the distribution                                                |
| `WaitingQuestion`                                            | the kernel                                                | the web server's list of what needs you, and notifications                     |
| `listOffered`, `group`, the words of the kernel's operations | the kernel gives them, the assistant's tools word them    | every surface for a model                                                      |
| `ForgetResult`, and what a forget follows                    | [events and forgetting](events-and-forgetting.md)         | `tx.forget` of a call                                                          |
| Whether a held tap still counts                              | [devices and taps](devices-and-taps.md)                   | the policy, when a held answer runs                                            |
| `Status`                                                     | the kernel                                                | [backup and health](backup-and-health.md)                                      |
| `Impact.contacts`, `heldBy`, and what a card says of a place | [outside access](outside-access.md) and [sends](sends.md) | every card                                                                     |

## What other pieces asked for

| Need                                                                 | Answer                                                                                                                  |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| A private line on a card                                             | Provided on every kind of line                                                                                          |
| `showPrivate` on `kernel.result`                                     | Provided. It also returns the open card's lines, so private words never reach a page before you press                   |
| A record that you opened private words, which the assistant can read | Provided as `readPrivateOpenedAtMs`                                                                                     |
| One activity record by its ID                                        | Provided on `kernel.activity`                                                                                           |
| One record of what you changed                                       | Provided on the result and on `tx.action`, in place of three forms                                                      |
| `holds` and `onlyUses` for a feature                                 | Provided as asked                                                                                                       |
| Open cards by what they use                                          | Provided on `readOpenQuestions`                                                                                         |
| Every waiting card with its return time, and whether a thread waits  | Provided as `readWaitingQuestions`                                                                                      |
| Each answer, to suggest a rule                                       | Provided as `onAnswered`, for a rejection too. A held approval fires when it runs, because a restore can drop it before |
| Failures outside an action                                           | Provided as `host.readStatus`                                                                                           |
| A read that records its use                                          | Provided as `recordsUse`                                                                                                |
| A tool hidden until it is of use, and a line about a group           | Provided as asked                                                                                                       |
| The assistant's forget of a call in its own thread                   | Provided on `tx.forget`. `kernel.forget` stays yours alone                                                              |
| A cost on a result                                                   | Refused. The spending feature's port charges and settles                                                                |
| One answer for several cards                                         | Refused. The page sends several, so each stands apart                                                                   |
| Asking again when a connected tool changed after your approval       | Refused here. The attempt compares the form that you approved, and refuses                                              |

## Designer's calls and assumptions

- **The assistant reads your new words, and not that you opened a card's public lines.** Turned
  down: saying only which line changed, which makes the assistant ask you what you wrote.
- **A private line hides its words from a page until you press.** Turned down: sending them closed.
  It costs one request, and there is then one way in and one record of it.
- **An answer counts for a suggestion when it takes effect.** Turned down: when you press during a
  pause, because the card may be asked again.
- **Nothing in the kernel says that a card is routine.** The rules put it in the ruling's `detail`,
  because another distribution can judge it differently.
- **`kernel.answer` keeps its three choices.** Always allow and marking a place known are separate
  actions that the page sends first, so each has its own rule and its own record.
- **Assumes that the list of a capability's operations is small.** It is kept once for each card.
  The builder measures one with every tool of three connected servers. Above 16 KB, keep a digest
  and the list once.

## Accepted risks

- **The assistant may miss that you edited a card.** When a crash cuts a step and you answer before
  nixie is back, the step can read the result from its key. The result holds the edits, but text
  that the model already wrote doesn't. Your words are what ran, and activity shows them.
- **Someone at your unlocked browser can open private words.** They can open everything else there
  too. The browser lock is the guard.
- **A feature can put private words in the sentence by mistake.** You would see them on the card,
  and a test in that feature should stop it.

## Builder decides

- How the kernel finds the actions of a subject for `readPrivateOpenedAtMs`.
- Where a question keeps the operations that its caller holds.
- The wording of reasons, and the names of internal functions, tables and tests.

## Out of scope

- What the rules decide, what they always ask about, and which card is routine: [rules](rules.md).
- Attempts, probes, lanes and a question that a send raises: [sends](sends.md).
- What a forget erases and what it leaves: [events and forgetting](events-and-forgetting.md).
- How a card looks, and in what order cards stand.
