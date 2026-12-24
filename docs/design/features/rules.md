# Rules, mandates and approvals

## What you get

You write rules that say what nixie may do. Each rule allows an action, asks you about it or refuses
it, and the assistant works inside the rules without asking. When nothing covers an action, you get
a card. You answer it once, or press "Always allow" and never see that question again.

For a short while you can give more freedom with a mandate, a set of allow rules that ends at a
time. When you keep approving the same thing, nixie offers you the rule. You can read every rule in
plain words, see when it last decided something, and test a change before you save it. The assistant
can propose a mandate too, and you approve it on a card.

## The whole feature in code

```ts
// modules/rules, built. It imports no other feature.
const rules = createRules({
  consent, // every default below
  maxMandateHours: 24,
  suggest: { approvals: 3, windowDays: 30, quietDays: 30 },
  news: { threadID: CONVERSATION_THREAD_ID }, // where a mandate's start and end are told
  readZone,
  readTask, // what a task may do, so a new task's rules come on one card
  placeLists, // built, wired by the places port: '@known', '@blocked', …
  cardOffers, // the same: "Mark shop.example known"
});

const plan = { policy: signedIn.guard(rules.policy), onAnswered: rules.recordAnswer /* … */ };

// The standard choices, in the app
const consent = {
  you: actors.owner.id,
  widensAccess: 'ask', // whatever lets nixie do more asks, whatever a rule allows
  alwaysAsk: [], // each port adds its entries, listed under "Choices"
  neverStanding: [], // no "Always allow". The computer port adds its clicks and form fills
  neverAsk: ['memory.context'],
  neverNamed: ['tasks.run'],
  tapLevels: TAP_LEVELS, // which actions need no passkey tap, or a new one each time
  isPresent: signedIn.isPresent,
  latestWordWins: true,
  questionLimitMs: 72 * HOUR_MS,
  questionLimitByOperationMs, // 14 days for a skill, an instruction, a rule. NEW: 'rules.suggest'
};

// NEW, from rules. The app calls it at start, where it calls its own check of one list today.
const issue = rules.findNameIssue({ features: plan.features, services: plan.services });
// → "alwaysAsk names vault.add-sites, which vault doesn't have", and nixie refuses to start
```

```ts
await you.act('rules.change', { kind: 'write', body });
await you.act('rules.change', { kind: 'edit', rule: 'rul_3k9a', base: 4, body });
await you.act('rules.change', { kind: 'retire', rule: 'rul_3k9a', base: 4 }); // or 'restore'
await you.act('rules.test', { draft: { rule: 'rul_3k9a', body }, action });
await assistant.act('rules.propose-mandate', { title: 'Sort the calendar', expires, rules });

// The capabilities table
'rules.list': ['you'],
'rules.change': ['you', 'conversation'], // NEW: 'conversation', if you make the second choice below
'rules.history': ['you'],
'rules.test': ['you'],
'rules.list-standing': ['you', 'conversation'],
'rules.propose-mandate': ['you', 'conversation'],
'rules.end-mandate': ['you'],
'rules.grant-task': ['you', 'conversation'],
'rules.take-back-task': ['you'], // NEW
'rules.suggest': [], // only the feature's own worker
```

## What changes from v1, and why

- **You write any rule in the client.** v1 lets you narrow or remove an allow rule there, and the
  rest live in files. With one place to change a rule, no two copies can disagree.
- **A mandate that you start yourself starts at once.** v1 makes you approve your own proposal.
- **A card closes when what it was about has changed.** v1 refuses your answer and redraws the card.
  The assistant asks again if it still wants to.
- **A card that you put off returns at the time you chose, even in quiet hours.** Only the phone
  stays quiet, so the card is never late.
- **You can edit any field that its feature marks, and the assistant hears what you changed.** v1
  does this for a mail alone.
- **The list of what always asks is configuration.** v1 fixes it in the code.
- **nixie refuses to start when one of those lists has a wrong name.** Otherwise a renamed action
  would stop asking, and nobody would notice.

Everything else stays as in v1. Four things are easy to miss: a condition that fails skips an allow
but holds for an ask or a deny, one rejection stops a suggestion for 30 days, ending a mandate takes
no tap, and a mandate's rules stop on time even while nixie is off.

## What shouldn't come along

- **Rule files, and the page that settles their conflicts.** You change every rule in the client.
- **Rules that depend on whether nixie read outside content.** They need every feature to track
  where each word came from. You write a rule about the place or the action in their place.
- **The warning about a rule that lifts an "always ask".** It is dead in v1 too. v1 asks before it
  reads any allow rule, so no such rule ever lets an action through.

## Choices only you can make

1. **What asks you every time, even when a rule allows it?** I'd keep the list short, for actions
   that a broad rule would allow by accident:
   - adding a site to a saved password
   - opening a locked password or card
   - a payment that repeats an unconfirmed one
   - a task that may write the assistant's own notes, or use a model that you marked to ask first

   The other way is an empty list, where a rule can allow anything except more access.

2. **May the assistant propose a lasting rule?** I'd say yes. In v1 it proposes only a mandate, so
   you do the typing for a rule that stays. Each proposal is a card with the rule in words, and one
   that lets nixie do more takes a tap. No rule allows it to change a rule without the card.

## The rules page

The page is `/rules`, built as a list, a rule's page, an editor for an existing rule, a tester and a
history. The rest of this section is new.

**The list** shows each rule in words, with its name and whether it allows, asks or refuses. Under
that come its problems, its end and when it last decided an action. An ask or a deny that reached
its end says so, because nixie may do more from then on. The rules of a mandate sit under the
mandate.

`rules.list` returns three more fields for each rule:

```ts
words: RuleWords | null, // the words the cards use. null when the rule can't be read
lastDecidedAtMs: number | null, // from tx.readLastCredited
mandateID: string | null, // 'man_4k2' while a mandate holds the rule
```

**The form** makes a new rule at `/rules/new`, and edits one that is in force. It replaces the box
of JSON on the built page, and works as v1's mandate form does:

| Field           | Rule body             | How you fill it                                          |
| --------------- | --------------------- | -------------------------------------------------------- |
| Name            | `name`                | one line                                                 |
| Ruling          | `ruling`              | allow, ask or refuse                                     |
| Actions         | `effects`             | one a line, such as `mail.send` or `mail.*`              |
| Places          | `impact.destinations` | one a line, such as `email sam@shop.example`, or nowhere |
| Part of         | `cause`, `subjects`   | one a line: `tasks.run` for any task, or one task's ID   |
| Price           | `impact.price`        | at most, in dollars                                      |
| Ends            | `expiresAtMs`         | a date and time, or never                                |
| Note            | `note`                | your own words. A condition needs one                    |
| Everything else | the other fields      | a JSON box, for checks, exceptions, a condition and more |

Lines with the same kind of place become one entry. A field that the form can't show, such as
`actors`, `uses` or a price with a lowest amount, stays in the JSON box, so saving never drops one.

- Saving an edit sends the version you started from. When the rule changed since, the page shows the
  new one and offers "Save over version 5". This is built.
- **Retire** and **Restore** each take one press. Either takes a tap when nixie may do more after
  it, such as when you retire a deny.
- **Forget** uses the client's shared forget. A deny or an ask takes a tap.

**The tester** answers "what would happen if". You describe one action, and it shows the ruling with
the rules as they stand and with your draft. It gives the same answer as the real check, price
included. It works for a new rule too, and gains three fields that `rules.test` already takes:
`effects`, `contacts` and `cause`. Without them it can't answer for an action that names one effect
of several, or for a rule about a task. The result gains `draft.words`, so you can read what you
wrote.

**Mandates** sit at the top of the page, the ones in force first, each with its title, its rules in
words, its end and **End now**. **Start a mandate** takes a title, an end and 1 to 10 rules in the
same form. With no end it stops at the next midnight, and 24 hours is the most. It takes a tap.

The page reads mandates from `rules.list-standing`. That operation returns only the caller's own
mandates today, so you'd miss the assistant's and it would miss yours. It returns everyone's, as in
v1.

## The approvals page

The page is `/approvals`, in the system half of the client, and the core owns what
[a card holds](../../architecture/cards-and-answers.md). Reading, answering, editing text, putting
off, "Always allow", taps and "Approve all routine" are built. These are left:

- **Offers.** Each entry of `detail.offers` is a button, such as "Mark shop.example known". It runs
  the offered operation as you, then approves the card. When the operation is refused, the card
  stays open and shows why.
- **Editing a suggested rule.** The card's `Rule` field has `edit.kind: 'schema'`. The page opens
  the form above, filled from the action's input, and sends the whole body as one edit.
- **Pictures.** A field with a file that is a picture shows it, scaled to the card. A `point` draws
  a ring at that spot, such as where nixie wants to click. A file that was forgotten or can't load
  shows as its name, as today.
- **One card by itself.** `/approvals/$question` shows one card, whatever became of it.
- **A new card pops up.** It shows whole, above any page but this one, with a link that counts the
  others. The card in front stays until you answer or dismiss it, so a newer one never lands under
  your finger. Dismissing hides it in this tab, and it still waits on the page. It closes when you
  answer it on another device. A card that you put off pops up when it returns.

**The list** is one flat run of whole cards today. It goes back to v1's parts, in this order:

1. **Waiting for a tap**, for an approved action whose locked secret has to be opened again.
2. **Did it happen?**, for an action whose outcome nixie can't tell.
3. **Always asks.**
4. **Routine**, with the cards of one task under its name. Each has a checkbox, for **Approve
   selected** beside **Approve all routine**. Both send one answer for each card, and list each
   answer that changed nothing.
5. **Deferred**, folded, with a count.

Each card in the last three parts is one line that opens. It folds again once you have answered it.

**A card** gets back these touches of v1:

- "Always asks" is marked on it.
- It says when it lapses, as "Lapses in 3 days", with the date beside it.
- **Reject** opens the note, and a second press sends it. **Keep it** goes back. A suggested rule
  has **Not now** in its place, which takes one press and no note.
- "How this came about" opens a list of each step, from your message to the task, by name.
- When the card changes while you look at it, it shows each changed line before and after.
- A field that lists many items folds under its count.
- A card whose details are gone says so. It keeps **Reject** alone, so you can clear it.

**After you press "Always allow"**, the card says "Rule added", with the rule in words. **Undo**
retires it. **Edit** lets you untick places when it names more than one. Both use `rules.change`.

**After you approve a new task's rules**, the card has **Undo**. It takes back what that approval
wrote and leaves each rule that you changed since, by name:

```ts
await you.act('rules.take-back-task', { taskID }); // NEW. It wraps the built takeBackTask
// → { takenBack: ['rul_3k9a'], left: ['rul_8d2c'] }
```

**The times to put a card off to** are the app's configuration, as in v1: 60 minutes, 18:00 and
08:00 unless the app sets others.

## What the assistant is told

- A held action says which rule holds it, and a refused one gives the rule's note. This is built.
- An approval says what you edited, by field. A private field says only that it changed.
- A mandate that starts or ends is a message that wakes nothing. This is built.
- With the second choice, `rules.list-standing` also gives each rule's body and version, so the
  assistant can propose an edit. A proposal made from an old version is refused with the current
  one. Deny rules stay out of that list, as in v1, so only you change one.

## Names in the consent lists

`rules.findNameIssue` reads every name in the consent options against the features that the app
installs:

| List                                                                      | Must name                               |
| ------------------------------------------------------------------------- | --------------------------------------- |
| `alwaysAsk`, `neverStanding`                                              | an effect                               |
| `tapLevels`                                                               | an effect or an operation               |
| `neverAsk`, `questionLimitByOperationMs`, the operations of `widenByRule` | an operation                            |
| `neverNamed`                                                              | a type of thing that a feature declares |

- It returns one sentence with each wrong name and its list, or null. nixie then refuses to start,
  with the reason `consent`, as it does today for the 14-day list.
- A name whose feature isn't installed is no issue, so an app can leave a feature out.
- It lives in rules, because rules defines the lists, and every app with rules needs the check. It
  replaces the app's `find-consent-issue.ts`.
- It comes before the first port that fills `alwaysAsk`.

## When something arrives in the middle

The engine's cases are built, and [rules](../core/rules.md) and
[suggested rules and mandates](../core/suggested-rules-and-mandates.md) hold them. The pages add
three:

- **You edit a rule while a card waits.** Your answer still counts, unless a deny came after it.
- **You forget a rule on another device while its page is open.** The page says that it's gone, and
  your draft stays until you leave.
- **The same press arrives twice.** The second returns what the first did, so one press never writes
  two rules.

Each action today also works out the problems that only the rules page shows. The policy stops doing
that and reads the rules alone.

## How it's built

The engine, its tables, events and workers are built. Six steps are left:

1. `findNameIssue`, and `rules.suggest` on the 14-day list.
2. The new fields of `rules.list` and `rules.test`, everyone's mandates in `rules.list-standing`,
   and a policy that works out no problems.
3. `rules.change` for the conversation, with the second choice.
4. The rules page: words, the form, new, retire, restore and forget, the tester's fields, mandates.
5. The approvals page: one card, pictures, the rule form, offers, the parts of the list, the touches
   on a card, and the two undos.
6. The pop-up.

Carry these v1 tests across:

- `apps/web/src/mandate/`: `mandate-form.test.tsx` and `to-mandate-expiry.test.ts`
- `apps/web/src/routes/`: `mandates.test.tsx` and `mandates.browser.test.ts`
- `apps/web/src/rule/`: `rule-condition.test.tsx` and `rule-draft.test.ts`
- `apps/web/src/approval/`: `approval-card.test.tsx`, `approval-controls.test.tsx`,
  `approval-digest.test.tsx`, `build-batch-answers.test.ts`, `collect-toast-approvals.test.ts` and
  `use-thread-approvals.test.tsx`

New tests cover a wrong name in each consent list, a name whose feature is left out, a tester that
agrees with the real check for one named effect, and a mandate of the assistant's that you can see.

With `bun verify`, extend the maps for rules and approvals. Write a rule in the form, test it, save
it and see the assistant act without a card. Start a mandate, then end it. Ask the assistant for a
rule, and approve its card. Edit a suggested rule on its card. Answer a card from the pop-up.
