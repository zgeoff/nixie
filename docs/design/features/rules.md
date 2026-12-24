# Rules, mandates and approvals

Rules are your standing consent: each allows, asks about or refuses the actions that match it. The
assistant works inside them without asking. A mandate is a set of allow rules that ends at a time.
An approval card asks you about one action, and can turn your answer into a rule. nixie also notices
when you keep approving the same thing, and offers a rule for it.

The rules feature owns the rules and the policy built from them. The kernel owns questions and
answers, and the distribution owns every default. Two decisions hold the reasons:
[the rules are the consent](../../decisions/0059-the-rules-are-the-consent.md) and
[a task's yes is a rule change](../../decisions/0061-a-jobs-yes-is-a-rule-change.md).

## Behaviours

| v1                                                                                                                                                                                       | v2                                                                                                                                           |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| A refusal beats an ask, and an ask beats an allow                                                                                                                                        | Kept, built                                                                                                                                  |
| Match on action, effect, actor, task, place, plain arguments, price and a written condition, with exceptions                                                                             | Kept, built. A price is in the distribution's one currency                                                                                   |
| A condition that fails skips an allow and holds for an ask or a refusal                                                                                                                  | Kept, built                                                                                                                                  |
| Read a rule in the app, narrow or remove an allow rule there, and write rules in a repo                                                                                                  | Changed: write, edit, retire, restore and test any rule in the app. Built                                                                    |
| "Always allow" on a card writes the rule and approves the action                                                                                                                         | Kept, built                                                                                                                                  |
| No "always allow" for a click or a form fill on a web page                                                                                                                               | Kept, open, as a list in the distribution's configuration                                                                                    |
| Suggest a rule after 3 single approvals of the same kind in 30 days                                                                                                                      | Kept, open                                                                                                                                   |
| Stay quiet for 30 days after you decline a suggestion or let it lapse. Withdraw one when you decline such an action, and suggest none while a decline is among the last 30 days' answers | Kept, open                                                                                                                                   |
| Offer a new task the rules it would keep asking about, on one card                                                                                                                       | Kept, built. nixie takes them back when the task ends                                                                                        |
| A mandate holds 1 to 10 rules, ends at the next midnight unless set, and lasts 24 hours at most. A refusal names the latest end                                                          | Kept, built                                                                                                                                  |
| A rule can name places by a list: the ones you marked known, your own, the assistant's own and a job's. A card can mark a place known, and you can block one                             | Kept, open. [Places](places.md) keeps the lists, and the distribution hands them to rules. A task's own places go, as [tasks](tasks.md) says |
| The assistant proposes a mandate with an end, and you approve it                                                                                                                         | Kept, built                                                                                                                                  |
| Propose a mandate yourself from a page                                                                                                                                                   | Kept, open. It starts at once, because your own change needs no card                                                                         |
| List mandates, and end a whole one at once                                                                                                                                               | Kept, open                                                                                                                                   |
| Tell the assistant when a mandate starts, ends early or expires                                                                                                                          | Kept, open                                                                                                                                   |
| Widening access, raising a budget and a new site on a saved password always ask, whatever a rule allows                                                                                  | Kept, open, as a list in the distribution's configuration. Only you can raise an allowance, so it needs no entry                             |
| Edit a mail, a memory's text or a suggested rule before you approve it. A suggested rule shows the approvals it came from                                                                | Changed: you can edit any field that its feature marks. Built, and a suggested rule keeps its examples                                       |
| Approve, reject with a note, or put off until a time, which quiet hours can delay                                                                                                        | Changed: a card comes back at its time even in quiet hours, and only the phone stays quiet. Built                                            |
| An action's card lapses after 3 days, and a rule, skill or prompt card after 14. A card you put off lapses one interval after it returns                                                 | Kept, open                                                                                                                                   |
| One list holds every card, also for an unknown outcome and a locked entry. It shows which task asks, and an answer from another device closes the card                                   | Kept, open                                                                                                                                   |
| Approve the selected cards, or all routine ones, at once                                                                                                                                 | Kept, open. A batch takes routine cards alone, so you look at each of the others                                                             |
| A pop-up for a new card, and marked changes in a card's words                                                                                                                            | Kept, open                                                                                                                                   |
| An approval that widens access, or that always asks, takes a passkey. One tap covers 10 minutes, except for a locked entry, which needs a new one                                        | Kept, open. The distribution sets the tap for each effect                                                                                    |
| A card whose subject changed refuses the old answer and refreshes                                                                                                                        | Changed: the card closes, and the assistant asks again if it still wants to. Built                                                           |
| nixie tells the assistant what you edited on a mail card                                                                                                                                 | Changed: on any card. Open                                                                                                                   |
| The rules page shows when each rule last decided an action                                                                                                                               | Kept, open                                                                                                                                   |
| A rule can depend on whether outside content was read                                                                                                                                    | Dropped by the owner                                                                                                                         |
| Rule files in a repo, their conflicts, and undo on a rule change                                                                                                                         | Dropped by the owner                                                                                                                         |
| Mark a card that always asks, and show the bounds of a rule that lifts such an ask before you can approve it                                                                             | Open. A card shows every line at once, with no mark                                                                                          |
| Show each picture that an action would send on its card                                                                                                                                  | Open. The card names the file                                                                                                                |
| Open the approvals page at one card from a link                                                                                                                                          | Open                                                                                                                                         |
| Set the times that a card offers for putting it off                                                                                                                                      | Open. A card offers an hour, 18:00 and 08:00 in your zone, or a time you pick                                                                |
| List each step that led to a card, from the first message to the task                                                                                                                    | Open. One sentence says what it came from                                                                                                    |
| Group the cards under headings, and fold each card, its long lists and those you put off                                                                                                 | Changed: one list of whole cards, in the same order. Built                                                                                   |
| Say in a fixed sentence why a card asks, and count down to when it lapses                                                                                                                | Changed: a card shows the words of the rule that asks, and the date and time to answer by. Built                                             |
| Take a second press to decline, and offer "Not now" with no note on a suggested rule                                                                                                     | Changed: Reject takes one press on every card, with the note beside it. Built                                                                |
| Hide the buttons of a card whose details are gone                                                                                                                                        | Changed: you can still reject it, and nixie refuses an approval. Built                                                                       |

## In code

The contracts are in two core designs: [rules](../core/rules.md) and
[suggested rules and mandates](../core/suggested-rules-and-mandates.md). This sketch shows how the
distribution, the cards and the pages use them.

### What the distribution wires

```ts
const rules = createRules({
  consent: {
    ...CONSENT, // alwaysAsk, neverStanding, tapLevels and the rest
    you: actors.owner.id,
    isPresent: signedIn.isPresent,
  },
  placeLists,
  cardOffers,
  readZone: threading.readZone,
  readTask,
  maxMandateHours: 24,
  suggest: { approvals: 3, windowDays: 30, quietDays: 30 },
  news: { threadID: CONVERSATION_THREAD_ID },
});

const plan = { policy: signedIn.guard(rules.policy), onAnswered: rules.recordAnswer /* … */ };
```

Rules words its own rulings. The distribution passes `renderHeld` to the assistant's tools, so the
model reads which rule held an action.

### A suggestion

Rules hears each answer in the commit that takes it, as the kernel's `AnsweredAsk`. The worker
`rules.suggest-round` finds three alike, and acts once for each suggestion:

```ts
await context.act('rules.suggest', { suggestionID, body, approvals }, { once: suggestionID });
```

The rule widens access, so the policy asks you. The card shows the rule in words, a form to edit it,
and the approvals it came from. The action uses `{ type: 'rules.suggestion', id }`, so a later
rejection of an alike action finds the open card and withdraws it.

### Mandates

```ts
await you.act('rules.end-mandate', { mandate: 'man_4k2' }); // → { retired: [...], kept: [...] }
await you.act('rules.list-standing', {}); // each rule, under its mandate when it has one
```

A mandate that you propose from the page starts at once. The rules carry their own end, so they stop
on time even when nixie is off. The assistant reads on its next turn that a mandate started or
ended, and nothing wakes it for that.

### A card

A card draws what the kernel's question holds, and the detail that rules put in its reason:

| The card shows                               | From                                                                 |
| -------------------------------------------- | -------------------------------------------------------------------- |
| what the action does, and lines you can edit | `description`                                                        |
| what changed in a text                       | an `html` line that the feature draws, with old and new words marked |
| "Always allow", with the rule in words       | `detail.always` and `detail.alwaysWords`                             |
| "Mark shop.example known"                    | `detail.offers`. The page runs the offer as you, then approves       |
| whether approving takes a tap                | `detail.answerTakes`: `'none'`, `'recent'` or `'fresh'`              |
| the task or thread that waits                | the question's `cause`                                               |

The pop-up for a new card belongs to the system half of the web client.

For several cards, the page sends one `kernel.answer` for each, with the version it drew. A stale
card fails without undoing the others. "Approve all routine" takes the cards whose `answerTakes` is
`'none'`.

The assistant reads what you edited in `edits` on the action's result, late or not:
`{ path, label, value?, isPrivate? }`. An approval that you edited never counts toward a suggestion.

### The rules page

The page lists the rules in force and the mandates, and lets you write, edit, test, retire and
restore a rule. Each rule shows when it last decided an action, from `tx.readLastCredited`. An edit
that widens takes a tap, and one that narrows takes none.

## A suggestion, with everything in the middle

You approved two mails to a library, and a third card is open.

1. **You approve during a pause.** nixie holds the answer. When you resume, the claim commits, and
   `recordAnswer` keeps the answer with the time you gave it. The round then finds three alike.
2. **A crash after `rules.suggestion-made`.** The next round acts the same suggestion under the same
   ID, so there is one card.
3. **You forget one of the three mails.** Its kept answer goes with it, and the round withdraws the
   suggestion.
4. **You answer the same card on two devices.** The first answer counts. The second gets `closed`,
   and rules hears one answer.
5. **You reject a fourth mail while the suggestion is open.** The same commit withdraws the
   suggestion, and rules suggests nothing alike while that rejection is inside the window.
6. **`recordAnswer` throws.** Your answer stands, it counts toward nothing, and nixie's health shows
   the fault.

Rules reaches no outside service, so a silent one can't stop it.

## Core designs it uses

- [Rules](../core/rules.md), and
  [suggested rules and mandates](../core/suggested-rules-and-mandates.md).
- [Cards and answers](../../architecture/cards-and-answers.md): `onAnswered`, edits, and which cards
  wait. The assistant's tools word your edits, and a held action through `renderHeld`.
- [Devices and taps](../core/devices-and-taps.md): the guard, the window after a tap, and
  `isPresent`.
- [Threads and triggers](../core/threads-and-triggers.md): the news of a mandate, and `readZone`.
- [The web client](../core/web-client.md): the pages.

## Open choices

- **Which actions always ask.** Beyond widening access, the standard list names a new site on a
  saved password, a locked entry, and a task that may write the assistant's own notes. Each feature
  that reaches outside nixie proposes its entries, and the owner picks.
