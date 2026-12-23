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

| v1                                                                                                                                                                                       | v2                                                                                                               |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| A refusal beats an ask, and an ask beats an allow                                                                                                                                        | Kept, built                                                                                                      |
| Match on action, effect, actor, task, place, plain arguments, price and a written condition, with exceptions                                                                             | Kept, built. A price is in the distribution's one currency                                                       |
| A condition that fails skips an allow and holds for an ask or a refusal                                                                                                                  | Kept, built                                                                                                      |
| Read a rule in the app, narrow or remove an allow rule there, and write rules in a repo                                                                                                  | Changed: write, edit, retire, restore and test any rule in the app. Built                                        |
| "Always allow" on a card writes the rule and approves the action                                                                                                                         | Kept, built                                                                                                      |
| No "always allow" for a click or a form fill on a web page                                                                                                                               | Kept, open, as a list in the distribution's configuration                                                        |
| Suggest a rule after 3 single approvals of the same kind in 30 days                                                                                                                      | Kept, open                                                                                                       |
| Stay quiet for 30 days after you decline a suggestion or let it lapse. Withdraw one when you decline such an action, and suggest none while a decline is among the last 30 days' answers | Kept, open                                                                                                       |
| Offer a new task the rules it would keep asking about, on one card                                                                                                                       | Kept, built. nixie takes them back when the task ends                                                            |
| A mandate holds 1 to 10 rules, ends at the next midnight unless set, and lasts 24 hours at most. A refusal names the latest end                                                          | Kept, built                                                                                                      |
| A rule can name places by a list: the ones you marked known, your own, the assistant's own and a job's. A card can mark a place known, and you can block one                             | Kept, open. Rules take lists by name from the distribution. A task's own places go, as [tasks](tasks.md) says    |
| The assistant proposes a mandate with an end, and you approve it                                                                                                                         | Kept, built                                                                                                      |
| Propose a mandate yourself from a page                                                                                                                                                   | Kept, open. It starts at once, because your own change needs no card                                             |
| List mandates, and end a whole one at once                                                                                                                                               | Kept, open                                                                                                       |
| Tell the assistant when a mandate starts, ends early or expires                                                                                                                          | Kept, open                                                                                                       |
| Widening access, raising a budget and a new site on a saved password always ask, whatever a rule allows                                                                                  | Kept, open, as a list in the distribution's configuration. Only you can raise an allowance, so it needs no entry |
| Edit a mail, a memory's text or a suggested rule before you approve it. A suggested rule shows the approvals it came from                                                                | Changed: you can edit any field that its feature marks. Built, and a suggested rule keeps its examples           |
| Approve, reject with a note, or put off until a time, which quiet hours can delay                                                                                                        | Changed: a card comes back at its time even in quiet hours, and only the phone stays quiet. Built                |
| An action's card lapses after 3 days, and a rule, skill or prompt card after 14. A card you put off lapses one interval after it returns                                                 | Kept, open                                                                                                       |
| One list holds every card, also for an unknown outcome and a locked entry. It shows which task asks, and an answer from another device closes the card                                   | Kept, open                                                                                                       |
| Approve the selected cards, or all routine ones, at once                                                                                                                                 | Kept, open                                                                                                       |
| A pop-up for a new card, and marked changes in a card's words                                                                                                                            | Kept, open                                                                                                       |
| An approval that widens access, or that always asks, takes a passkey. One tap covers 10 minutes, except for a locked entry, which needs a new one                                        | Kept, open with passkeys                                                                                         |
| A card whose subject changed refuses the old answer and refreshes                                                                                                                        | Changed: the card closes, and the assistant asks again if it still wants to. Built                               |
| nixie tells the assistant what you edited on a mail card                                                                                                                                 | Changed: on any card. Open                                                                                       |
| A rule can depend on whether outside content was read                                                                                                                                    | Dropped by the owner                                                                                             |
| Rule files in a repo, their conflicts, and undo on a rule change                                                                                                                         | Dropped by the owner                                                                                             |

## In code

### Hearing each answer

The policy already runs when an answer comes, and can only read. A suggestion needs the answer kept,
in the same commit.

```ts
startHost(installation, {
  // …existing plan
  policy: ruling.policy,
  onAnswered: ruling.recordAnswer, // NEW: WiredPort<[answered: AnsweredQuestion], void>
});

interface AnsweredQuestion {
  readonly questionID: QuestionID;
  readonly actionID: ActionID;
  readonly choice: 'approve' | 'reject'; // a put-off is no answer
  readonly answeredBy: Actor;
  readonly wasEdited: boolean;
  readonly reason: RulingReason; // why it asked, as the policy worded it
  readonly asked: Omit<PolicyInput, 'check' | 'presence'>; // as asked, before any edit
}
```

Rules keeps each answer, a yes or a no, to an action that asked because no rule matched. A yes
counts only when you did not edit the action. A no closes the group's open suggestion, and stops a
new one while it is within the window. Declining a suggestion, or letting it lapse, starts the quiet
time. The group is the action, the actor, the kind of work and the set of places. It keeps the plain
arguments sealed, as a copy of the action, so a forget of the action erases them. An action marked
as content throughout gets no suggestion, as it gets no "always allow", unless another feature
brought it, such as a connected server's tool. The rule then covers the group's action and places
alone.

### Suggesting

```ts
kit.worker({
  name: 'suggestions',
  everyMs: DAY_MS,
  wakesOn: { kinds: ['rules.answer-kept'] },
  work: async (context) => {
    for (const group of await context.read(readRipeGroups)) {
      await context.act('rules.suggest', { groupID: group.id });
    }
  },
});

'rules.suggest': {
  // uses names the group, a subject of type rules.group, so withdrawing finds the open card
  impact: ({ groupID }) => ({
    changesData: true, undoable: false, destinations: [], widensAccess: true, uses: [toGroup(groupID)],
  }),
  // describe: the rule in words, and the approved actions it came from
  // apply: writes the rule, once you approve
}
```

A worker acts as its own feature, so the policy asks you, because the rule widens access. The group
is a subject that the action uses. A later decline closes the open card with
`tx.withdrawQuestions(group)`.

### Mandates

```ts
'rules.end-mandate': { mandateID } // retires each of its rules that is still in force
createRules({ maxMandateHours, readTask, home: { threadID }, suggest: { approvals: 3, windowDays: 30, quietDays: 30 } })
```

A mandate gets a subject of its own, `rules.mandate`, with a short ID. A timer marks its end. Rules
delivers `mandate-started` and `mandate-ended` to the home thread with `wake: false`, so the
assistant reads the news on its next turn. The rules carry their own end, so they stop on time even
when nixie is off.

### Always asking

```ts
interface RulesPolicyConfig {
  // …existing choices

  // An action with any of these effects asks, whatever an allow rule says.
  readonly alwaysAsk: readonly Effect[];

  // No card offers a standing rule for these, and no suggestion covers them, such as a click.
  readonly neverStanding: readonly Effect[];
}

// How a card says what its answer takes, in the policy's own detail, which the kernel never reads.
reason.detail = { answerTakes: 'nothing' | 'tap' | 'fresh-tap' };
```

A refusal still wins over the list. The list stops an "always allow" offer on those actions, which
would have no effect.

### Answering several cards

The client sends one `kernel.answer` for each card it shows, with the version of the description it
drew. Each answer stands alone, so a stale card fails without undoing the others. "All routine"
takes the open cards whose detail says that the answer takes nothing.

### Telling the assistant about an edit

```ts
interface LateNotice {
  readonly question?: {
    readonly shortID: string;
    readonly approvedAtMs?: number;
    readonly edits?: readonly { readonly label: string; readonly value: JsonValue | null }[]; // NEW
  };
}
```

`label` is the field's label on the card. `value` is null for a secret or a forgotten field. An
action that finishes while the assistant still waits for it carries the same `edits` on its result.

### Stored data

| Event                                         | Clear                           | Sealed          |
| --------------------------------------------- | ------------------------------- | --------------- |
| `rules.answer-kept`                           | group digest, choice, action ID | plain arguments |
| `rules.suggested`, `rules.suggestion-closed`  | group digest, outcome           | the rule        |
| `rules.mandate-opened`, `rules.mandate-ended` | end, why it ended               | title           |

## What it needs from the core

- **Kernel:** `onAnswered`, in the commit of the answer.
- **Kernel:** your edits, on a late notice and on a result.
- **Passkeys:** whether an answer's evidence is a tap bound to that question.
- **Tool package:** words for your edits, and for a mandate's news.
- **Web package:** a slot for a new card's pop-up above every page.

## Open choices

- **Which actions always ask.** The standard list is empty beyond what
  [the consent decision](../../decisions/0059-the-rules-are-the-consent.md) names: widening access,
  a new site on a saved password, and a locked entry. Each feature that reaches outside nixie
  proposes its entries, and the owner picks.
