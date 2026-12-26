# Rules, mandates and approvals

## What you get

You write rules that say what nixie may do. Each rule allows an action, asks you about it or refuses
it, and the assistant works inside the rules without asking. When nothing covers an action, you get
a card. You answer it once, or press "Always allow" and never see that question again.

For a short while you can give more freedom with a mandate, a set of allow rules that ends at a
time. When you keep approving the same thing, nixie offers you the rule. You can read every rule in
plain words. The assistant can propose a mandate or a lasting rule, and you approve it on a card.

## The whole feature in code

```ts
// You write a rule. The assistant then sends these mails without a card.
const body = {
  name: 'allow-mail-to-sam',
  ruling: 'allow',
  effects: ['mail.send'],
  impact: { destinations: [{ kind: 'address', in: ['sam@shop.example'] }] },
};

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
- **A mandate that you start yourself starts at once.** In v1 you approve your own proposal. In v2
  no rule judges what you do yourself, so there is nothing to approve.
- **An ask or a deny catches a text in any capitals.** A deny on the topic `Health` stops `health`
  too. An allow still covers the exact text alone. So does a condition that you write, in any rule.
  To catch each spelling there, compare `args.topic.lowerAscii()` with a text in lower case.
- **A card that you put off returns at the time you chose, even in quiet hours.** In v1 it returns
  when they end. Only the phone stays quiet. You asked for this, so that a card is never late.
- **The app holds the list of what always asks.** v1 fixes it in the code of its rules. In v2 the
  rules know no other feature, so the app hands them the names.
- **The card for an unknown outcome has no "It did not happen".** In v1 that answer gives a charge
  back. In v2 no action with a charge raises this card, because each one ends as failed when no
  answer comes.

Two things are additions:

- The assistant can propose a lasting rule. In v1 it proposes only a mandate. A change that lets
  nixie do more is a card, with a tap, unless a rule that you wrote
  [lifts the question](#what-always-asks). Any other change follows your rules, and is a card until
  a rule allows it.
- You can edit any field that its feature marks, and the assistant hears what you changed. v1 does
  this for a mail, a suggested rule, the text of a memory and a list of places. In v2 each feature
  declares the fields of its card, so one way of editing serves them all.

Everything else stays as in v1. Four things are easy to miss: a condition that fails skips an allow
but holds for an ask or a deny, one rejection stops a suggestion for 30 days, ending a mandate takes
no tap, and a mandate's rules stop on time even while nixie is off.

## What shouldn't come along

- **Rule files, and the page that settles their conflicts.** v2 keeps rules in its own store, so you
  change every rule in the client.
- **Rules that depend on whether nixie read outside content.** They need every feature to track
  where each word came from. You write a rule about the place or the action in their place.
- **The warning about a rule that lifts an "always ask".** v1 shows it on the card of a rule that
  the assistant proposed. Here only a rule that you wrote lifts one, so no card could show it.

## What always asks

Some actions ask you every time, and "Always allow" never shows on their cards. The app lists them:

| What asks                                                              | Name in the code                               | In v1 |
| ---------------------------------------------------------------------- | ---------------------------------------------- | ----- |
| a rule or a mandate that lets nixie do more                            | none, because all that lets nixie do more asks | asks  |
| marking places known or blocked, when the assistant proposes it        | `places.propose`                               | asks  |
| marking one contact known, when the assistant proposes it              | `places.propose-contact`                       | asks  |
| adding a site to a saved password                                      | `vault.add-site`                               | asks  |
| opening a locked password                                              | `vault.open-locked`                            | asks  |
| opening a locked card                                                  | `wallet.open-locked`                           | asks  |
| a payment that repeats an unconfirmed one                              | `wallet.repeat-unconfirmed`                    | asks  |
| a payment whose total nixie can't be sure of, or with no exchange rate | `wallet.unclear-total`                         | asks  |
| a task that may write facts about the assistant itself in Memory       | `tasks.give-own-note`                          | asks  |

Anything else that lets nixie do more asks too, on the list or not.

**Only a rule that you wrote yourself lifts the question,** and only in one of two ways:

- It names each effect of the action that asks, in full and with no `*`, such as
  `wallet.repeat-unconfirmed`. When the action asks because it lets nixie do more, the rule names
  every effect of the action.
- It says outright that it covers what lets nixie do more, with `impact: { widensAccess: true }`.

A rule for `wallet.*`, or one that names no action, still asks. The rest follows from that:

- A rule that the assistant proposed never lifts a question, also after your yes. The same goes for
  a mandate that it proposed, a suggested rule, and a rule that a task's card added.
- A rule counts as yours when you were the last to write, edit or restore it. So a rule of the
  assistant's that you edit on the rules page counts as yours from then on. A rule of yours that the
  assistant restores counts as the assistant's, and lifts nothing until you restore or edit it
  yourself. When a task ends, or you undo its card, nixie takes the task's exception out of the
  rule. That edit counts for nobody, so a rule that was yours stays yours.
- A rule that the app ships never lifts one either. nixie writes those rules in your name when it is
  installed. So `makeStarterRules` refuses the installation (NEW) when a shipped rule allows with
  `widensAccess: true`, or names an effect that always asks. A test of the app refuses a shipped
  rule that names an action which lets nixie do more. The consent option `widenByRule` holds that
  test's exceptions: what the host's commands may do by rule alone.
- A deny and an ask rule still win over such a rule.
- A rule with `widensAccess: true` also covers `rules.propose-mandate`, `rules.suggest` and
  `rules.grant`. A mandate, a suggested rule and a new task's rules then count at once, with no
  card.
- A rule for `vault.open-locked` doesn't open the lock, because only your passkey can. The action
  then waits for your tap.
- The app lists an effect only when it installs the feature that has it.

## The wiring

```ts
// modules/rules, built. It imports no other feature.
const rules = createRules({
  consent, // every default below
  maxMandateHours: settings.mandatesMaxHours, // 24
  suggest: settings.proposedRules, // { approvals: 3, windowDays: 30, quietDays: 30 }
  news: { threadID: CONVERSATION_THREAD_ID }, // where a mandate's start and end are told
  readZone,
  readNamedUses: vault.readNamedGroups, // built. The names that a rule's words show for a short ID
  grants: { read: readGrant }, // built. What a task was given, so its rules come on one card. null: no grants
  placeLists, // built, wired by the places port: '@known', '@blocked', …
  cardOffers, // the same: "Mark shop.example known"
  // NEW: how rules reads the cards that wait, for `rules.waiting`
  waiting: { readQuestions: ports.readWaitingQuestions, leavesOut: ['notifications.push'] },
});

const plan = { policy: rules.policy, onAnswered: rules.recordAnswer /* … */ };

// The standard choices, in the app
const consent = {
  you: actors.owner.id,
  widensAccess: 'ask', // whatever lets nixie do more asks
  widenByRule: [{ actorID: actors.host.id, operations: HOST_CODE_OPERATIONS }], // NEW: 'kernel.answer'
  alwaysAsk: [], // each port adds its entries, listed in the table above
  neverStanding: [], // no "Always allow". The computer port adds its clicks and form fills
  neverAsk: ['memory.context'],
  leftOutOfOfferedRules: ['tasks.run'],
  tapLevels: TAP_LEVELS, // which actions need no passkey tap, or a new one each time
  isPresent: devices.isPresent,
  latestWordWins: true,
  questionLimitMs: settings.approvalsLapseDays.action * DAY_MS, // 3 days
  questionLimitByOperationMs, // 14 days for a skill, an instruction, a rule. NEW: 'rules.suggest'
};

// NEW, from rules. The app hands it to notifications.
rules.waiting; // { wakesOn: ['kernel.question'], read }
```

```ts
// The capabilities table
'rules.list': ['you', 'host'], // NEW: 'host', here and below, for its commands
'rules.change': ['you', 'conversation'], // NEW: 'conversation'
'rules.history': ['you'],
'rules.test': ['you'],
'rules.read-later-times': ['you'], // NEW: the times a card offers when you put it off
'rules.list-standing': ['you', 'conversation', 'host'],
'rules.propose-mandate': ['you', 'conversation'],
'rules.end-mandate': ['you', 'host'],
'rules.grant': [], // CHANGED: only rules' own worker. Today you and the conversation may call it
'rules.take-back-grant': ['you'], // NEW
'rules.suggest': [], // only the feature's own worker
```

[Notifications](notifications.md) says what each waiting card counts as. A routine card is one whose
`detail.answerTakes` is `none`, as on the approvals page.

### Settings

These are in the [settings file](deployment.md#images-and-settings), as in v1:

| Setting                            | Unless you set it | What it sets                                                              |
| ---------------------------------- | ----------------- | ------------------------------------------------------------------------- |
| `proposed_rules_approvals`         | 3                 | how many approvals of the same kind bring a suggested rule                |
| `proposed_rules_window_days`       | 30                | how far back those approvals count                                        |
| `proposed_rules_quiet_days`        | 30                | how long nixie stays quiet after **Not now**, or a suggestion that lapsed |
| `mandates_max_hours`               | 24                | the latest end of a mandate                                               |
| `approvals_defer_default_minutes`  | 60                | the "1 hour" choice when you put a card off                               |
| `approvals_defer_evening_at`       | 18:00             | "This evening"                                                            |
| `approvals_defer_morning_at`       | 08:00             | "Tomorrow morning"                                                        |
| `approvals_lapse_days_action`      | 3                 | how many days the card of an action waits                                 |
| `approvals_lapse_days_skill`       | 14                | the same, for a skill                                                     |
| `approvals_lapse_days_rule_change` | 14                | the same, for a rule                                                      |
| `approvals_lapse_days_prompt`      | 14                | the same, for an instruction                                              |

Until nixie reads a settings file, set each one in the environment, as `NIXIE_` and its name in
capitals, such as `NIXIE_MANDATES_MAX_HOURS`. The client calls `rules.read-later-times` for the 3
times that a card offers when you put it off.

### The host's commands

You can read the rules and answer a card on nixie's own machine, as in v1:

| Command                             | The operation it calls through `act` |
| ----------------------------------- | ------------------------------------ |
| `rules list`                        | `rules.list`                         |
| `proposals list`                    | `kernel.questions`                   |
| `proposals approve`                 | `kernel.answer`                      |
| `proposals reject`, with `--reason` | `kernel.answer`                      |
| `mandates list`                     | `rules.list-standing`                |
| `mandates end`                      | `rules.end-mandate`                  |

`HOST_ACTIONS` and the capabilities table name these five operations for the host. The base rule
`allow-host-approvals` (NEW) allows them for the host, and `widenByRule` names `kernel.answer` for
it. An approval from the host counts as a recent tap and never as a fresh one (NEW in the policy of
rules). So a card that takes a new tap for that one action waits for your browser.

## The rules page

The page is `/rules`. What is built is a list, a rule's page, an editor for an existing rule, a
tester and a history. The tester and the history stay as they are. The rest of this section is new.

**The list** shows each rule in words, with its name and whether it allows, asks or refuses. Under
that come its problems and its end. An ask or a deny that reached its end says so, because nixie may
do more from then on. The rules of a mandate sit under the mandate.

`rules.list` returns two more fields for each rule:

```ts
// the words the cards use. null when the rule can't be read. A condition's words say who wrote its
// note, 'you' or 'nixie', and the page shows it as "Your note" or "nixie's note"
words: RuleWords | null,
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
such as `eq`, `in` and `matches`. When a row has a value and no argument, the form says so and saves
nothing. v1 dropped such a row. A value is a number only when it is written as the number prints, so
`0412` stays text. An ask or a deny takes `13` and the text "13" as the same. Lines with the same
kind of place become one entry. A field that the form can't show, such as `actors`, `uses` or a
price with a lowest amount, stays in the JSON box, so saving never drops one.

- Saving an edit sends the version you started from. When the rule changed since, the page shows the
  new one and offers "Save over version 5". This is built.
- **Retire** and **Restore** each take one press. Either takes a tap when nixie may do more after
  it, such as when you retire a deny.
- **Forget** uses the client's shared forget. Forgetting any rule takes a tap.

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
- **A new card pops up in its own conversation.** It shows whole, over the thread that the card came
  from, and on no other page. Only a card from a [call](./calls.md#in-your-browser) pops up above
  other pages too, but never over the approvals page. A link goes to the approvals page, as
  "Approvals", or as "Approvals (2 more)" when others wait in the thread. The card in front stays
  while it is open. **Dismiss** hides it, and it still waits on the page. What you typed in a card
  stays when another card comes to the front. Once no card of the thread waits, the answered ones
  show what became of them.

**The list** is flat today, with whole cards. It takes v1's parts, in this order:

1. **Waiting for a tap**, for each approved action whose locked secret has to be opened again. **Tap
   and resume** takes your passkey, and the action goes on.
2. **Did it happen?**, for an action whose outcome nixie can't tell. You answer **It happened**,
   **Retry** or **Drop**.
3. **Always asks.**
4. **Routine**, with the cards of one task under its name. With two or more, each has a checkbox,
   for **Approve selected** beside **Approve all routine**. Both send one answer for each card. The
   answers that changed nothing are listed below the cards, so no card moves.
5. **Put off**, folded, with a count.

Each card in the last three parts is one line that opens. It folds again once you have answered it.

**An answered card** stays on the page while the page is open. It folds to what became of it, and
stands after the cards that wait. When you forget what it quotes, it loses its words and keeps how
it ended.

**A card** gets back these touches of v1:

- "Always asks" is marked on it.
- It says when it lapses, as "Lapses in 3 days", with the date beside it.
- **Reject** opens the note, and a second press sends it. **Keep it** goes back. A suggested rule
  has **Not now** in its place, which takes one press and no note.
- "How this came about" opens a list of each step, from your message to the task, by name.
- When the card changes while you look at it, it is drawn again and shows each changed line before
  and after. nixie refuses an answer to the old one, and your next press answers the new one.
- A field that its feature marks as a list folds under its count when it holds more than 5 items.
  Text that only looks like a list shows in full, because whoever asks could hide a line in it.
- The card of a rule change opens with the rule in words, the same words as on the rules page. The
  card of a mandate opens with all its rules. A rule's name and a mandate's title stand in quotes
  beside their label, because whoever asks writes them.
- A rule with a condition shows it in words and as written. The label of a rule's note shows who
  wrote the note, you or nixie. The writer is whoever made the version that last changed the note. A
  note of nixie's that you put back stays nixie's. The note of a starter rule is nixie's until you
  change it, though the rule is in your name. A note that you add on the card of a suggested rule is
  yours.
- The button is named for what your yes does: "Apply the rule change", "Start the mandate", "Allow
  this rule" or "Let the task run without asking".
- A card whose details are gone says so. It keeps **Reject** alone, so you can clear it.

**After you press "Always allow"**, the card says "Rule added", with the rule in words. **Undo**
retires it. **Edit** lets you untick places when it names more than one. It keeps at least one site
when the rule names one, because a rule that names no site allows contact with any. Both use
`rules.change`.

**A new task's card opens by itself.** Tasks calls `offerGrant` as it makes a task that starts later
or more than once. Rules keeps `rules.grant-offered`, and its worker runs `rules.grant` with
`{ subject }`, which opens the card, as it does for a suggested rule. Tasks passes what led to the
task as the card's cause, so the card pops up in the conversation that asked for the task. When you
stop the task run that made another task, that task's card stays open. When the card lapses, the
task goes on and asks about each action.

Tasks gives the task's name, its tools, its places, a line for each skill and account, and what your
rules covered before a change. `runsAgain` is true for a task with a single `when` too.

The card lists the task's places. It adds one rule for what has no destination and no contact, as
today, one for the sites among the places, and one for the rest. A list with a site in it holds each
contact to the list, so an address in the same rule would make every mail ask. An allow with a list
of places covers only an action that has a destination, or one that contacts nothing but sites on
the list, such as a read of a page there. This needs a change in how rules match (NEW). At the
task's places, the rule covers an effect in `neverStanding` too, such as a click, as in v1. That
holds for a place given as a pattern or a list, such as `*.shop.example` or `@known`. The rule never
holds an effect in `alwaysAsk`, so such an action still asks.

A change that gives a task more opens a card of its own, which shows each skill and account before
and after. The change itself applies at once. When the task changes while a card waits, nixie closes
the card and opens a new one. [Tasks](tasks.md#your-one-yes) says when. Only the worker calls
`rules.grant`. When a rule of yours lifts the question for it, the task gets its rules at once, and
no card opens.

**After you approve a new task's rules**, the card has **Undo**. It takes back what that approval
wrote, and nothing from another card for the same task. A rule that the card added stays when you
changed it since, and the page names it. From a rule of your own, only the exception that the card
added goes, whatever else you changed. When you have since turned that rule into an allow, the
exception stays until the task ends, because the allow would then cover the task's actions, and the
page names the rule:

```ts
await you.act('rules.take-back-grant', { grantActionID }); // NEW. The action of the approved card
// → { takenBack: ['rul_3k9a'], left: ['rul_8d2c'] }
```

It uses `takeBackGrant`, which takes a task's rules back when the task ends. That returns nothing
and goes by the task alone today, so it has to return the rules. The stored event
`rules.task-rule-written` keeps its name, and it and its table have to hold the card's action ID.

## What the assistant is told

- A held action says which rule holds it, and a refused one gives the rule's note. This is built.
- An approval says what you edited, by field.
- A mandate that starts or ends is a message that wakes nothing. This is built.
- `rules.list-standing` also gives each rule's body and version, so the assistant can propose an
  edit. Deny rules stay out of that list, as in v1.
- An edit made from an old version is refused with the current one, before it becomes a card. The
  check of `rules.change` does this. Today only the write does, after you approved.

## When something arrives in the middle

The engine's cases are built, and [rules](../core/rules.md) and
[suggested rules and mandates](../core/suggested-rules-and-mandates.md) hold them. The pages add
four:

- **You edit a rule while a card about some other action waits.** Your answer still counts, unless a
  deny came after it.
- **You edit a rule while a card to change that rule waits.** The card closes, because an edit made
  from the old version can no longer be written. `rules.change` names the rule in its impact's
  `uses`, and each change to a rule calls `tx.withdrawQuestions`.
- **You forget a rule on another device while its page is open.** The page says that the rule is
  gone. If you changed something in the form, your draft stays until you leave. If you changed
  nothing, the form closes.
- **The same press arrives twice.** The second returns what the first did, so one press never writes
  two rules.

Each action today also works out the problems that only the rules page shows. The policy stops doing
that and reads the rules alone.

## How it's built

The engine, its tables, events and workers are built. Eight steps are left:

1. Addresses that match in any capitals. `is-places-match.ts` compares them exactly today, so a deny
   on `Sam@shop.example` has to catch `sam@shop.example` before a feature sends mail. A pattern such
   as `*@Shop.example` ignores capitals too. Rules puts both addresses in one form first: trimmed,
   lower case and composed letters (NFC). The keeper of a list, such as `@blocked`, gets the address
   in that form. A condition reads its `destinations` in that form too, and an address that it
   compares with them takes the same form. Write a part of an address in a condition in lower case,
   such as `place.startsWith('sam')`. A part with a capital can never match, so the rule shows that
   as a problem.
2. Text that an ask or a deny catches in any capitals, in a check that compares a text or a pattern.
   An allow still covers the exact text alone. An operation can take two spellings as one name, as
   memory does with a topic, and a deny on `Health` must not miss `health`. Compare a pattern as it
   is written too, because lower case changes some letters by what follows them, such as a Greek
   sigma, and the pattern could then miss text that it catches today.
3. The rule of yours that lifts a question, in `modules/rules` alone. `readStoredRules` passes on
   who last wrote, edited or restored each rule. The table of changes holds the actor of each
   already, and the version alone names only its writer. `pickAlwaysAsk` gets the allow rules that
   matched, and gives no question when one of them lifts it, as
   [What always asks](#what-always-asks) says. Then the settings, the host's commands,
   `rules.suggest` on the 14-day list, and `rules.waiting`.
4. The new fields of `rules.list`, everyone's mandates in `rules.list-standing`, and a policy that
   works out no problems.
5. `rules.change` for the conversation, with its check of the version and the card that closes.
6. The rules page: words, the form, new, retire, restore and forget, and mandates.
7. The approvals page: one card, pictures, the rule form, offers, the parts of the list, the touches
   on a card, and the two undos.
8. The pop-up in the conversation.

Carry these v1 tests across:

- `apps/web/src/mandate/`: `mandate-form.test.tsx` and `to-mandate-expiry.test.ts`
- `apps/web/src/routes/`: `mandates.test.tsx` and `mandates.browser.test.ts`
- `apps/web/src/rule/`: `rule-condition.test.tsx` and `rule-draft.test.ts`
- `apps/web/src/approval/`: `approval-card.test.tsx`, `approval-controls.test.tsx`,
  `approval-digest.test.tsx`, `build-batch-answers.test.ts`, `collect-toast-approvals.test.ts` and
  `use-thread-approvals.test.tsx`

New tests cover an address in other capitals, a card that waits and one that you put off, a mandate
of the assistant's that you can see, a proposal from an old version that makes no card, and an undo
of one card that leaves the rules of another. Test an action that always asks under a broad rule of
yours, under one that names it, under one that names only one of its two effects, and under one with
`widensAccess: true`. Test that the same rules lift nothing when the assistant proposed them. Test
that your retired rule lifts nothing after the assistant restores it, and lifts again after you do.
Test that the installation refuses a shipped rule with `widensAccess: true` and one that names an
effect that always asks, and that no shipped rule names an action that lets nixie do more, apart
from `widenByRule`. Test a host's approval of a card that takes a fresh tap.

With `bun verify`, extend the maps for rules and approvals. Write a rule in the form, save it and
see the assistant act without a card. Start a mandate, then end it. Ask the assistant for a rule,
and approve its card. Edit a suggested rule on its card. Answer a card from the pop-up.
