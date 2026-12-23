# Cards and answers

- **Decision records:** [0002](../../decisions/0002-approvals.md),
  [0059](../../decisions/0059-the-rules-are-the-consent.md)
- **Read with:** [actions](kernel-actions.md), which owns the path before and after a card, and
  [rules](rules.md), which decide what asks

When the rules ask, nixie shows you a card and waits. Asking and answering are built. Four things
are missing. You change a card and the assistant never learns what you changed. Words that the
assistant marked private can't be opened. A feature can't see which cards wait on something it owns.
The rules never hear your answers. This design adds those.

## Shape

```mermaid
flowchart LR
  ask[the rules ask] --> card
  card -->|reject, expiry, withdrawal| result
  card -->|"approve, with your edits"| claim
  claim -->|onAnswered| hook[the rules hear it]
  claim --> prepare
  prepare --> apply
  apply --> result["result, with the edits"]
```

The claim is the commit that takes your answer. Everything that must happen exactly once for an
answer happens there.

## Behaviours

| What v1 does                                                                                            | v2                    | v1 test to carry across, or the reason for a change                                                                                                              |
| ------------------------------------------------------------------------------------------------------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Checks an answer against the card you saw, its edits included                                           | kept, built           | `it refuses a mail edit against a stale action hash before it reads the edit`                                                                                    |
| Queues the card as shown when an edit equals it                                                         | kept                  | `it queues the card as shown when the edit equals it`                                                                                                            |
| Tells the assistant which part of a mail you changed                                                    | kept, for every card  | `it sends the edited subject and text of an approved edit and gives them back as edited`. v1 did it for mail alone                                               |
| Refuses an edit beside a rejection                                                                      | kept, built           | `it refuses a mail edit on a decline`                                                                                                                            |
| Gives a kind of card its own time to lapse, and a card you put off a full one after it returns          | kept, built           | `it takes the lapse of a family from the config`, `it lapses a deferred proposal one lapse interval after its return time`                                       |
| Leaves out times past the action's deadline when you put a card off                                     | changed               | The kernel refuses them too. `it refuses a deferral that ends at or after the deadline`                                                                          |
| Returns a card you put off after quiet hours                                                            | changed               | You name the time, so it returns then. Only a notification waits for the morning                                                                                 |
| Closes an older card about the same thing from the same asker, and keeps another asker's                | kept, built           | `it withdraws the open proposal of the same thing from the same proposer`, `it keeps the open proposal of the same thing from another proposer`                  |
| Lets whoever asked take a card back                                                                     | kept, built           | `it refuses a caller that holds no stake`                                                                                                                        |
| Answers several routine cards in one press, each apart                                                  | kept                  | `it asks for one approve per routine row against the hash its line shows`. The page sends one `kernel.answer` for each card                                      |
| Lists cards that always ask first, then routine ones by task, then those you put off, each oldest first | kept, not built       | The builder writes one. The client sorts by `answerTakes` and `laterUntilMs`. A card on screen keeps its place                                                   |
| Counts a card as seen after 2 seconds on screen                                                         | kept, built           | `it reports a card that stayed on screen for 2 seconds`                                                                                                          |
| Names, on a closed card, the browser that answered it                                                   | kept, not built       | The builder writes one. `answeredFrom` gives the session                                                                                                         |
| Shows, for an unknown outcome, why nixie can't tell and what each check found                           | kept, not built       | [Sends](sends.md) gives the reason and the probes. The card shows each with its time                                                                             |
| Takes a tap to send an always-ask action again, and none for "it happened"                              | kept, not built       | `#approvals.answerUnknownOutcome asks for a passkey to retry an always-ask action`, `#approvals.answerUnknownOutcome lets it happened through without a passkey` |
| Leaves a private note closed until you press, and lets the assistant see when you opened it             | kept, for any feature | `it hides a private note and every link to it until Show private is on`, `it shows ownerOpenedAt on a private note only`                                         |

Counting a call in activity after its words were forgotten is built, and new in v2.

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

// On every kind of ActionResult that ends or sends an approved action. Left out when you changed
// nothing.
type ActionResult = /* …existing kinds */ { edits?: readonly UserEdit[] };

// The sealed part of the event that keeps the edited input today.
'kernel.action-edited': { input: StoredInput; edits: readonly UserEdit[] };
```

### Words the assistant marked private

```ts
describe: (input) => ({
  sentence: 'Write a private note.', // never holds the private words
  fields: [{ label: 'Text', value: input.body, isPrivate: true }], // any kind of line takes it
}),
content: ['body'], // the argument behind the line, so no offered rule repeats it

// What a client gets, for a card or an activity row
const [card] = await you.act('kernel.questions', { state: 'open' });
// card.description.value.fields → [{ label: 'Text', isPrivate: true }]

const opened = await you.act('kernel.result', { actionID, showPrivate: true });
// → { result, input, card } with the words, and nixie notes that you opened them

await tx.readPrivateOpenedAtMs(note); // → 1766450000000, or null
```

```ts
// A private line as a client gets it. The kernel takes its value out.
type DescriptionField = /* …existing kinds, each with isPrivate? */ { label: string; isPrivate: true };

interface ResultOutput {
  // …existing fields: result, input
  card: Description | null; // the open card with its private lines, only with showPrivate
}

interface ActionRecord {
  // …existing fields
  summary: { sentence: string; fields: readonly { label: string; value?: string; isPrivate?: true }[] } | null;
}

interface ReadTx<S extends Scope> {
  // …existing members
  // When you last opened the private words of an action that read, wrote or used the subject.
  readPrivateOpenedAtMs: (subject: OwnSubject<S>) => Promise<number | null>;
}

'kernel.private-opened': { byActorID: string }; // in clear, on the action. kernel.result records it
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

// What ports.readWaitingQuestions gives: every open question. The distribution turns each into an
// item for the notifier, and tells it when the next card returns.
interface WaitingQuestion {
  questionID: QuestionID;
  shortID: string;
  actionID: ActionID;
  operation: string;
  actorID: string;
  cause: readonly SubjectRef[]; // tells whether a thread waits on a card
  why: 'ruling' | 'send' | 'unknown-send';
  // The ruling's own, such as the tap an answer takes. null for a question that a send raised. It can
  // hold words of the card, so a reader takes what it needs and stores none of it.
  detail: RulingReason['detail'] | null;
  raisedAtMs: number;
  seenAtMs: number | null;
  laterUntilMs: number | null; // no event says that it is back, so look again then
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
  reason: RulingReason; // why the rules asked
  asked: Omit<PolicyInput, 'check' | 'presence'> | null; // null for an approval that you edited
}

// A closed question also says which session answered it, from the cause of the answer.
type ClosedQuestion = /* …existing fields */ { answeredFrom: SubjectRef | null };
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

- An edit that equals the stored input at its path isn't recorded. A field that an edit cleared
  isn't listed.
- The edits and the edited input commit with the claim, before `prepare`. An action that then fails,
  or that a rule denies in the commit, still shows the input you approved.
- When a rule denies an answer before the claim, the edits aren't kept and the card stays open.
- The kernel cuts known secrets out of a value before a caller reads it.
- An edit goes when the input goes: with a forget of the action, or of anything the card was drawn
  from. The result then has no `edits`.
- An action with a secret in its input can't wait on a card, so an edit never holds one.
- What you fill in for a send's own question isn't an edit. It goes to the next attempt.

### Private words

- Every copy of a card or a summary gives a private line its label alone: `kernel.questions`, a
  `stale` answer, `tx.readOpenQuestions`, activity, the search and a late notice, while the card
  waits and after it ends.
- The input and the card of an action with a private line go to you alone, with `showPrivate`.
  Whoever asked has what its own call returned.
- `kernel.answer` marks its own input private when an edit names a private line, or a line it can't
  find.
- A private line's edit starts at an argument that `content` lists, or the card fails to draw. A
  feature tests its private lines that take no edit.
- An action that its operation marks private, through `isPrivate`, hides its sentence too, as today.
  So does a record of an older store that was marked that way.
- You can approve, edit or reject a card without opening it first. The card says that it holds
  private words, and the answer needs the same version either way.
- `showPrivate` returns `forgotten` for what was forgotten, and notes no opening then.
- Only your own client holds `kernel.result`. Opening private words adds no row to activity.

### Answers

- `approve` and `retry` carry the impact of the action that they let run, and name it in `answers`.
  `reject`, `later`, `happened` and `drop` carry the impact of an answer alone, because they send
  nothing.
- The first answer that commits counts. Any other gets `closed`, with what became of the action.
- Several cards answered at once are several calls to `kernel.answer`. A stale one undoes no other.
- The proof of a tap covers the whole input of `kernel.answer`, so it covers the card's version, the
  choice and the edits. The version covers the lines that name contacts.
- The policy judges an answer in the write that holds it too, with the same `cause` and presence.
- A held answer keeps its tap, and a later one replaces it whole, edits included. When it runs, the
  policy judges it with the time you answered. When the passkey has ended since, the card opens
  again. A restore drops every held answer, so nixie asks again.
- A rejection records who rejected, the note and the time, and no edits. Whoever asked reads the
  note.
- A call that you rejected isn't asked again in the same stretch of work. Its result names the
  earlier card.

### Telling the rules

- `onAnswered` fires in the claim of an approval, or in the commit of a rejection. It doesn't fire
  for a later, an expiry, a withdrawal, or a question that a send raised.
- An approval counts even when a rule then denies the action in its commit, or a crash cuts
  `prepare`, because you said yes.
- The hook runs in a savepoint. When it throws, its writes roll back, your answer stands, and the
  fault shows in nixie's health. A hook that waits outside the database is skipped on the second
  try, and counts as a throw.
- For a rejection, the kernel works out the impact from the stored input at that moment. When that
  fails, the hook isn't called, and the fault shows in nixie's health.

### Waiting

- A notifier wakes on the subject type `kernel.question`, as a worker can today, and at the earliest
  `laterUntilMs`. A card that is put off isn't waiting until then.

### What arrives in the middle

| Arrives                                           | A card is open                                                           | `prepare` runs after your approval                                                            | Your answer is held                              |
| ------------------------------------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| a forget of the action, or of what the card shows | withdrawn. The asker hears that it was                                   | cut off once. Ends as failed, and the edit is erased                                          | withdrawn, and the answer goes                   |
| a stop of the work                                | withdrawn                                                                | runs to its end, then `revoked`, and `apply` never starts                                     | withdrawn                                        |
| a pause                                           | stays. An approval is held, and a rejection counts at once               | goes on, and its send waits                                                                   | stays held until every hold on it goes           |
| a crash or restart                                | stays                                                                    | ends as failed, says that part of it may have run, and never runs again. The edits still show | goes on once nothing holds it                    |
| a silent outside service                          | nothing to see                                                           | `prepare` reaches nothing outside                                                             | nothing to see                                   |
| the same request twice                            | The second answer gets `closed`                                          | One claim, so one `prepare`                                                                   | The later answer takes the place of the held one |
| an older store                                    | `holds` is false, missing edits read as none, and the card isn't routine | can't be there                                                                                | runs as today                                    |
| a rule that changed                               | The answer is judged again. A deny leaves the card open                  | judged again in the commit                                                                    | judged again when it runs                        |
| a card that lapses                                | expires, and the asker hears it                                          | the answer came first, so it runs                                                             | doesn't lapse while the answer is held           |

## Contracts shared with other pieces

| Contract                                        | Owner                                   | Who uses it                                                                                                            |
| ----------------------------------------------- | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `UserEdit`, and `edits` on a result             | the kernel                              | The assistant's tools word it, for a success and a failure. Threads pass it on                                         |
| `isPrivate` on a line, `showPrivate`            | the kernel                              | the web client draws one closed part for a card and an activity row                                                    |
| `AnsweredAsk`                                   | the kernel                              | rules, through the distribution                                                                                        |
| `WaitingQuestion`                               | the kernel                              | the web client's list of what needs you, and the distribution, which turns it into items for the notifications feature |
| `answerTakes`, and what an answer needs         | [rules](rules.md)                       | the card, "approve all routine", and the order of the list                                                             |
| Whether a held tap still counts                 | [devices and taps](devices-and-taps.md) | the policy, when a held answer runs                                                                                    |
| The reason and the probes of an unknown outcome | [sends](sends.md)                       | its card                                                                                                               |
| What a card says of a place                     | [outside access](outside-access.md)     | every card                                                                                                             |

## What other pieces asked for

| Need                                                                 | Answer                                                                                                |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| A private line on a card                                             | Provided on every kind of line                                                                        |
| `showPrivate` on `kernel.result`                                     | Provided. It also returns the open card's lines, so private words never reach a page before you press |
| A record that you opened private words, which the assistant can read | Provided as `readPrivateOpenedAtMs`                                                                   |
| One record of what you changed                                       | Provided on the result and on `tx.action`, in place of three forms                                    |
| Open cards by what they use                                          | Provided on `readOpenQuestions`                                                                       |
| Every waiting card with its return time, and whether a thread waits  | Provided as `readWaitingQuestions`                                                                    |
| Each answer, to suggest a rule                                       | Provided as `onAnswered`, for a rejection too. A held approval fires when it runs                     |
| One answer for several cards                                         | Refused. The page sends several, so each stands apart                                                 |
| Asking again when a connected tool changed after your approval       | Refused here. The attempt compares the form that you approved, and refuses                            |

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
- The wording of reasons, and the names of internal functions, tables and tests.

## Out of scope

- How a card looks: the [rules sketch](../features/rules.md).
- A question that a send raises, and its answers: [sends](sends.md).

## Build order

Build steps 1 and 2 of [actions](kernel-actions.md#build-order) first. Then:

1. Edits written with the claim, then `onAnswered` in the same commit.
2. Private lines, over every copy of a card in one change.
3. `readOpenQuestions` by use, `readWaitingQuestions` and `answeredFrom`.
4. The order of the list, and the checks on the card of an unknown outcome.

## Done when

The first three are the first tests to write.

- After an edit, a failed `prepare`, a crash in it, and a deny in the commit each still give
  `edits`.
- One test puts a word on a private line, then searches the replies of `questions`, `activity`,
  `answer` (stale too) and `readOpenQuestions`, and finds it in none. `kernel.result` gives it with
  `showPrivate` alone.
- A hook that throws, and one that waits, leave the answer standing.
- "It happened" on an action that widens access goes through with no tap, and "send it again"
  doesn't.
- An approval held over a restart fires `onAnswered` once, and one whose passkey ended opens the
  card again.
- A card put off returns to the notifier with no event.
- The v1 tests named above pass in their v2 form.
