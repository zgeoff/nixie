# Rules, mandates and approvals

## What you get

You write rules that say what nixie may do. Each rule allows an action, asks you about it or refuses
it, and the assistant works inside the rules without asking. When nothing covers an action, you get
a card. You answer it once, or press "Always allow" and never see that question again.

For a short while you can give more freedom with a mandate, a set of allow rules that ends at a
time. When you keep approving the same thing, nixie offers you the rule. You can read every rule in
plain words, see when it last decided something, and test a change before you save it. The assistant
can propose a mandate or a lasting rule, and you approve it on a card.

## The whole feature in code

```ts
// You write a rule. The assistant then sends these mails without a card.
const body = {
  name: 'allow-mail-to-sam',
  ruling: 'allow',
  effects: ['mail.send'],
  impact: { destinations: [{ kind: 'address', in: ['sam@shop.example'] }] },
};

await you.act('rules.test', { draft: { body }, action }); // what it would do, before you save it
await you.act('rules.change', { kind: 'write', body });
await you.act('rules.change', { kind: 'edit', rule: 'rul_3k9a', base: 4, body });
await you.act('rules.change', { kind: 'retire', rule: 'rul_3k9a', base: 5 }); // or 'restore'

// The assistant asks for more freedom. Each of these is a card.
await assistant.act('rules.change', { kind: 'write', body }); // NEW for the assistant
await assistant.act('rules.propose-mandate', { title: 'Sort the calendar', until, rules });
```

## What changes from v1, and why

- **You write any rule in the client.** v1 lets you narrow or remove an allow rule there, and keeps
  the rest in files. v2 has one place to change a rule.
- **A mandate that you start yourself starts at once.** In v1 you approve your own proposal.
- **A new card pops up on every page of nixie.** v1 shows it on the conversation it came from.
- **An ask or a deny catches a text in any capitals.** A deny on the topic `Health` stops `health`
  too. An allow still covers the exact text alone. So does a condition that you write, in any rule.
  To catch each spelling there, compare `args.topic.lowerAscii()` with a text in lower case.
- **A card closes when what it was about has changed.** v1 refuses your answer and redraws the card.
  The assistant asks again if it still wants to.
- **A card that you put off returns at the time you chose, even in quiet hours.** In v1 it returns
  when they end. Only the phone stays quiet, so the card is never late.
- **The list of what always asks is configuration.** v1 fixes it in the code.
- **You lose the group "Waiting for a tap".** In v1 it holds each approved action whose locked
  secret has to be opened again. Here that card stands with the others that always ask, and you
  learn that it takes a tap when you press.
- **You lose the answer "It did not happen"** on the card of an action whose outcome nixie can't
  tell. In v1 it gives a charge back. You can say that it happened, try it again, or drop it. The
  [wallet](wallet.md) has its own button for a payment that was never charged.
- **The host's commands wait on a choice.** v1 lists rules, lists and answers cards, and lists and
  ends mandates from the host. The page on [deployment](deployment.md) asks which commands come
  back.

Two things are additions:

- The assistant can propose a lasting rule. In v1 it proposes only a mandate. A change that lets
  nixie do more is always a card, with a tap. Any other change follows your rules, and is a card
  until a rule allows it.
- You can edit any field that its feature marks, and the assistant hears what you changed. v1 does
  this for a mail alone.

Everything else stays as in v1. Four things are easy to miss: a condition that fails skips an allow
but holds for an ask or a deny, one rejection stops a suggestion for 30 days, ending a mandate takes
no tap, and a mandate's rules stop on time even while nixie is off.

## What shouldn't come along

- **Rule files, and the page that settles their conflicts.** You change every rule in the client.
- **Rules that depend on whether nixie read outside content.** They need every feature to track
  where each word came from. You write a rule about the place or the action in their place.
- **The warning about a rule that lifts an "always ask".** A broad rule never lifts one, so the
  warning would never show.

## A choice only you can make

**May a rule allow the seven actions that ask you every time?** My pick is yes, when the rule names
that exact action. A rule for `wallet.*` then still asks, and a rule for `wallet.repeat-unconfirmed`
doesn't. A broad rule would otherwise allow each of them without a word:

| What asks                                                        | Name in the code            | In v1                      |
| ---------------------------------------------------------------- | --------------------------- | -------------------------- |
| adding a site to a saved password                                | `vault.add-site`            | asks                       |
| opening a locked password                                        | `vault.open-locked`         | asks                       |
| opening a locked card                                            | `wallet.open-locked`        | asks                       |
| a payment that repeats an unconfirmed one                        | `wallet.repeat-unconfirmed` | asks                       |
| a payment whose total nixie can't be sure of                     | `wallet.unclear-total`      | asks                       |
| a task that may write facts about the assistant itself in Memory | `tasks.give-own-note`       | asks                       |
| a task on a model that you marked to ask first                   | `tasks.use-guarded-model`   | no task can use that model |

The other ways:

- **No rule lifts one.** This is what v1 does and what is built. You then answer each time, whatever
  you wrote.
- **An empty list.** Your rules are then the whole of your consent. The cost is that a broad rule
  can pay twice, and you hear nothing.

My pick needs a small change in rules, and the rest of this page describes what is built.

The app's list also holds `places.propose`, so that a task's card names it under "May still ask".
Under all three, nixie asks before anything that lets it do more, whatever a rule says. Two examples
are marking a place known and adding a site to a saved password. So `vault.add-site` asks under each
of them. You can shorten the list later, because it is one line of the app for each entry.

## The wiring

```ts
// modules/rules, built. It imports no other feature.
const rules = createRules({
  consent, // every default below
  maxMandateHours: 24,
  suggest: { approvals: 3, windowDays: 30, quietDays: 30 },
  news: { threadID: CONVERSATION_THREAD_ID }, // where a mandate's start and end are told
  readZone,
  readTask, // what a task may do, so a new task's rules come on one card
  onTaskAnswered: tasked.recordGrantAnswer, // NEW: a yes, a no, or that no card was needed
  placeLists, // built, wired by the places port: '@known', '@blocked', …
  cardOffers, // the same: "Mark shop.example known"
  // NEW: how rules reads the cards that wait, for `rules.waiting`
  waiting: { readQuestions: ports.readWaitingQuestions, leavesOut: ['notifications.push'] },
});

const plan = { policy: signedIn.guard(rules.policy), onAnswered: rules.recordAnswer /* … */ };

// The standard choices, in the app
const consent = {
  you: actors.owner.id,
  widensAccess: 'ask', // whatever lets nixie do more asks, whatever a rule allows
  alwaysAsk: [], // each port adds its entries, listed in the table above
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

// NEW, from rules. The app gives it a label and a page, and hands it to notifications.
rules.waiting; // { wakesOn: ['kernel.question'], read }
```

```ts
// The capabilities table
'rules.list': ['you'],
'rules.change': ['you', 'conversation'], // NEW: 'conversation'
'rules.history': ['you'],
'rules.test': ['you'],
'rules.list-standing': ['you', 'conversation'],
'rules.propose-mandate': ['you', 'conversation'],
'rules.end-mandate': ['you'],
'rules.grant-task': [], // NEW: only rules' own worker, so your yes is always to a card that you saw
'rules.take-back-task': ['you'], // NEW
'rules.suggest': [], // only the feature's own worker
```

[Notifications](notifications.md) says what each waiting card counts as. A routine card is one whose
`detail.answerTakes` is `none`, as on the approvals page.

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
of JSON on the built page, and works as v1's rule form does:

| Field           | Rule body             | How you fill it                                            |
| --------------- | --------------------- | ---------------------------------------------------------- |
| Name            | `name`                | one line                                                   |
| Ruling          | `ruling`              | allow, ask or refuse                                       |
| Actions         | `effects`             | one a line, such as `mail.send` or `mail.*`                |
| Places          | `impact.destinations` | one a line, such as `address sam@shop.example`, or nowhere |
| Part of         | `cause`, `subjects`   | one a line: `tasks.run` for any task, or one task's ID     |
| Price           | `impact.price`        | at most, in dollars                                        |
| Ends            | `expiresAtMs`         | a date and time, or never                                  |
| Checks          | `checks`              | a row each: the argument, the test and the value           |
| Note            | `note`                | your own words. A condition needs one                      |
| Everything else | the other fields      | a JSON box, for exceptions, a condition and more           |

**Add a check** and **Remove check** work as in v1, and the tests are the ones that a rule can hold,
such as `eq`, `in` and `matches`. Lines with the same kind of place become one entry. A field that
the form can't show, such as `actors`, `uses` or a price with a lowest amount, stays in the JSON
box, so saving never drops one.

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
same form. With no end it stops at the next midnight, and 24 hours is the most. The form refuses a
rule that you leave empty, because it would allow everything. It takes a tap.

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
- **A new card pops up.** It shows whole, above any page but this one and the page of one card, with
  a link that counts the others as actions. The card in front stays until you answer or dismiss it,
  so a newer one never lands under your finger. Dismissing hides it in this tab, and it still waits
  on the page. It closes when you answer it on another device. A card that you put off pops up when
  it returns.

**The list** is flat today, with whole cards. It takes v1's parts, in this order:

1. **Did it happen?**, for an action whose outcome nixie can't tell.
2. **Always asks.** An approved action that has to open a locked secret again stands here too.
3. **Routine**, with the cards of one task under its name. With two or more, each has a checkbox,
   for **Approve selected** beside **Approve all routine**. Both send one answer for each card. The
   answers that changed nothing are listed below the cards, so no card moves.
4. **Put off**, folded, with a count.

Each card in the last three parts is one line that opens. It folds again once you have answered it.

**Nothing moves under your finger** while the page is open:

- An answered card stays unfolded while a card below it is open.
- A card that comes meanwhile, or comes back after you put it off, stands after all the others in a
  part of its own, "New since you opened this page". A line stays where a card you put off stood.
  The card takes its own part the next time you open the page.
- No card pops up on this page, so a count of the new ones floats over its foot, such as "2 new
  actions" or "1 new action". Press it to go to them.
- **Approve all routine** and **Approve selected** leave the new ones out, because you may not have
  seen them.

**A card** gets back these touches of v1:

- "Always asks" is marked on it.
- It says when it lapses, as "Lapses in 3 days", with the date beside it.
- **Reject** opens the note, and a second press sends it. **Keep it** goes back. A suggested rule
  has **Not now** in its place, which takes one press and no note.
- "How this came about" opens a list of each step, from your message to the task, by name.
- When the card changes while you look at it, it shows each changed line before and after.
- A field that its feature marks as a list folds under its count when it holds more than 5 items.
  Text that only looks like a list shows in full, because whoever asks could hide a line in it.
- The card of a rule change says in its first line what the rule does, and then gives the rule's
  name. Whoever asks for the rule writes the name, so a long or misleading one never comes first.
  `Change`, `Retire` and `Restore` take the same words as `Add`, and a change of the kind says both
  kinds. The name stays in quotes, and a rule that can't be read shows its short ID alone:

  ```text
  Add a rule that lets nixie act without asking: "seed mail"
  Add a rule that makes nixie ask you first: "seed mail"
  Add a rule that stops nixie from acting: "seed mail"
  Change a rule that makes nixie ask you first: "notes"
  Change a rule that makes nixie ask you first into one that lets nixie act without asking: "notes"
  ```

- A card whose details are gone says so. It keeps **Reject** alone, so you can clear it.

**After you press "Always allow"**, the card says "Rule added", with the rule in words. **Undo**
retires it. **Edit** lets you untick places when it names more than one. It keeps at least one site
when the rule names one, because a rule that names no site allows contact with any. Both use
`rules.change`.

**A new task's card opens by itself.** Tasks calls `offerTaskRules` as it makes a task that starts
later or more than once. Rules keeps `rules.task-offered`, and its worker opens the card, as it does
for a suggested rule. The tools `tasks_create` and `tasks_change` no longer tell the assistant to
ask for it. When the card lapses, the worker opens it again. The card lists the task's places. It
adds one rule for what has no destination and no contact, as today, one for the sites among the
places, and one for the rest. A list with a site in it holds each contact to the list, so an address
in the same rule would make every mail ask. An allow with a list of places covers only an action
that has a destination, or one that contacts nothing but sites on the list, such as a read of a page
there. This needs a change in how rules match (NEW). At a site among the places, the rule covers an
effect in `neverStanding` too, such as a click, when the card names each site in full. The rule
never holds an effect in `alwaysAsk`, even when you choose that a rule may allow one by name. A
change that gives a task more opens a card of its own, which shows each limit, cap, skill and
account before and after. When the task changes while a card waits, nixie closes the card and opens
a new one. [Tasks](tasks.md) says when.

**After you approve a new task's rules**, the card has **Undo**. It takes back what that approval
wrote, and nothing from another card for the same task. A rule that the card added stays when you
changed it since, and the page names it. From a rule of your own, only the exception that the card
added goes, whatever else you changed. When you have since turned that rule into an allow, the
exception stays until the task ends, because the allow would then cover the task's actions, and the
page names the rule:

```ts
await you.act('rules.take-back-task', { grantActionID }); // NEW. The action of the approved card
// → { takenBack: ['rul_3k9a'], left: ['rul_8d2c'] }
```

It uses the code that takes a task's rules back when the task ends. That code returns nothing and
goes by the task alone today, so it has to return the rules, and `rules.task-rule-written` and its
table have to hold the card's action ID.

**The times to put a card off to** are the app's configuration, as in v1: 60 minutes, 18:00 and
08:00 unless the app sets others.

## What the assistant is told

- A held action says which rule holds it, and a refused one gives the rule's note. This is built.
- An approval says what you edited, by field. A private field says only that it changed.
- A mandate that starts or ends is a message that wakes nothing. This is built.
- `rules.list-standing` also gives each rule's body and version, so the assistant can propose an
  edit. Deny rules stay out of that list, as in v1.
- An edit made from an old version is refused with the current one, before it becomes a card. The
  check of `rules.change` does this. Today only the write does, after you approved.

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
- A name whose feature isn't installed is no issue, so an app can leave a feature out. A name that
  no feature could have is an issue, such as `Vault.add-site` in capitals, because nothing left out
  explains it. A test of each app checks that it installs the feature of every name in its own
  lists, so a slip in the feature's name is found too.
- It lives in rules, because rules defines the lists, and every app with rules needs the check. It
  replaces the app's `find-consent-issue.ts`.
- It comes before the first port that fills `alwaysAsk`.

## When something arrives in the middle

The engine's cases are built, and [rules](../core/rules.md) and
[suggested rules and mandates](../core/suggested-rules-and-mandates.md) hold them. The pages add
four:

- **You edit a rule while a card about some other action waits.** Your answer still counts, unless a
  deny came after it.
- **You edit a rule while a card to change that rule waits.** The card closes. `rules.change` names
  the rule in its impact's `uses`, and each change to a rule calls `tx.withdrawQuestions`.
- **You forget a rule on another device while its page is open.** The page says that it's gone, and
  your draft stays until you leave.
- **The same press arrives twice.** The second returns what the first did, so one press never writes
  two rules.

Each action today also works out the problems that only the rules page shows. The policy stops doing
that and reads the rules alone.

## How it's built

The engine, its tables, events and workers are built. Eight steps are left:

1. Addresses that match in any capitals. `is-places-match.ts` compares them exactly today, so a deny
   on `Sam@shop.example` has to catch `sam@shop.example` before a feature sends mail. A pattern such
   as `*@Shop.example` ignores capitals too. Rules puts both addresses in one form first: trimmed,
   lower case, composed letters (NFC) and the domain in its own letters, so `xn--bcher-kva.example`
   reads as `bücher.example`. The keeper of a list, such as `@blocked`, gets the address in that
   form. A condition reads its `destinations` in that form too, and an address that it compares with
   them takes the same form. Write a part of an address in a condition in lower case, such as
   `place.startsWith('sam')`. A part with a capital can never match, so the rule shows that as a
   problem.
2. Text that an ask or a deny catches in any capitals, in a check that compares a text or a pattern.
   An allow still covers the exact text alone. An operation can take two spellings as one name, as
   memory does with a topic, and a deny on `Health` must not miss `health`. Compare a pattern as it
   is written too, because lower case changes some letters by what follows them, such as a Greek
   sigma, and the pattern could then miss text that it catches today.
3. `findNameIssue`, `rules.suggest` on the 14-day list, and `rules.waiting`.
4. The new fields of `rules.list` and `rules.test`, everyone's mandates in `rules.list-standing`,
   and a policy that works out no problems.
5. `rules.change` for the conversation, with its check of the version and the card that closes.
6. The rules page: words, the form, new, retire, restore and forget, the tester's fields, mandates.
7. The approvals page: one card, pictures, the rule form, offers, the parts of the list, the touches
   on a card, and the two undos.
8. The pop-up.

Carry these v1 tests across:

- `apps/web/src/mandate/`: `mandate-form.test.tsx` and `to-mandate-expiry.test.ts`
- `apps/web/src/routes/`: `mandates.test.tsx` and `mandates.browser.test.ts`
- `apps/web/src/rule/`: `rule-condition.test.tsx` and `rule-draft.test.ts`
- `apps/web/src/approval/`: `approval-card.test.tsx`, `approval-controls.test.tsx`,
  `approval-digest.test.tsx`, `build-batch-answers.test.ts`, `collect-toast-approvals.test.ts` and
  `use-thread-approvals.test.tsx`

New tests cover an address in other capitals, a wrong name in each consent list, a name whose
feature is left out, a card that waits and one that you put off, a tester that agrees with the real
check for one named effect, a mandate of the assistant's that you can see, a proposal from an old
version that makes no card, and an undo of one card that leaves the rules of another.

With `bun verify`, extend the maps for rules and approvals. Write a rule in the form, test it, save
it and see the assistant act without a card. Start a mandate, then end it. Ask the assistant for a
rule, and approve its card. Edit a suggested rule on its card. Answer a card from the pop-up.
