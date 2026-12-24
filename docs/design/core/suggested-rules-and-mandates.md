# Suggested rules and mandates

- **Decision records:** [0061](../../decisions/0061-a-jobs-yes-is-a-rule-change.md),
  [0063](../../decisions/0063-rules-are-a-feature.md)
- **Read with:** [rules](rules.md), which owns what a rule matches, and
  [cards and answers](../../architecture/cards-and-answers.md), which tells the rules each answer

A rule can come from you, from a card, or from nixie. After you approve the same thing three times,
nixie suggests a rule for it. A mandate is a set of rules that the assistant proposes for one piece
of work, and that ends by itself. Suggestions and mandates are built.

## Shape

```mermaid
flowchart LR
  answer[your answer] -->|recordAnswer| kept[kept answers]
  kept --> round[the round]
  round -->|three alike| suggest[rules.suggest]
  suggest --> card
  card -->|approve| rule[a rule]
  card -->|reject or expiry| quiet[quiet time]
```

## Behaviours

| What v1 does                                                                                    | v2          | v1 test to carry across, or the reason for a change                                                                                                                                                               |
| ----------------------------------------------------------------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Suggests a rule after 3 alike approvals in 30 days                                              | kept        | `it proposes once the approvals are in, with no decline, no open proposal and no quiet time`, `it builds a rule that every counted call matches`                                                                  |
| Stays quiet for 30 days after a suggestion is declined or lapses                                | kept        | `it proposes once the quiet time is past`                                                                                                                                                                         |
| Withdraws a suggestion when you decline an action it covers, and leaves forgotten approvals out | kept        | The builder writes both                                                                                                                                                                                           |
| You can edit a suggested rule before you approve it                                             | kept        | The builder writes one                                                                                                                                                                                            |
| A mandate ends at the next midnight unless it names an end, at most 24 hours on                 | kept, built | `it ends the mandate at the next midnight of the zone by default`                                                                                                                                                 |
| Ends a whole mandate at once                                                                    | kept        | `it lists a mandate in force with its rule and ends it with End now`                                                                                                                                              |
| Tells the assistant when a mandate starts, ends early or runs out                               | kept        | `it tells the conversation that a mandate started, with its end in the zone of the owner`, `it tells the next turn that the timer ended the mandate`, `it writes one ended record when the timer follows End now` |
| You propose a mandate from a page, and approve it on a card                                     | changed     | Your own action needs no card, so it starts at once                                                                                                                                                               |
| Refuses an edit of a mandate's rule                                                             | changed     | You can edit it. The rule then leaves the mandate. Replaces `it refuses an edit of a mandate rule`                                                                                                                |

## Contracts

### How an offered rule pins an argument

```ts
// A check beside eq and matches. In an allow it fits one plain command that starts with these
// words, and never a text that starts a second command. In an ask or a deny it fits a text where
// any command holds these words in a row, even after another command such as sudo.
{ arg: 'command', op: 'first-words', value: 'git status' }

// It fits an action that doesn't give the argument.
{ arg: 'environment', op: 'left-out' }
```

An operation's `pins` say which check each plain argument gets: the exact value when it says
nothing, the first words of a command, or none, because the place is limit enough. An argument that
the action left out gets `left-out`, unless its pin is none, so the rule covers no later action that
gives it.

### Answers, and the rules they suggest

```ts
createRules({
  // …the options in rules.md
  suggest: { approvals: 3, windowDays: 30, quietDays: 30 }, // left out, suggests nothing
  news: { threadID: CONVERSATION_THREAD_ID }, // left out, stays silent
  maxMandateHours: 24,
});

// The kernel calls it in the commit of each approval or rejection.
rules.recordAnswer(wired, answered);
```

```ts
// The worker rules.suggest-round acts it under the suggestion's ID, so a crash gives one card.
await context.act('rules.suggest', { suggestionID, body, approvals }, { once: suggestionID });

'rules.suggest': {
  impact: (input) => ({
    changesData: true,
    undoable: false,
    widensAccess: true, // so the rules ask you
    destinations: [],
    uses: [{ type: 'rules.suggestion', id: input.suggestionID }],
  }),
  describe: (input) => ({
    sentence: 'Allow this from now on?',
    fields: [
      {
        label: 'Rule',
        value: words, // the body, in words
        edit: { kind: 'schema', path: ['body'], schema: ruleBodyJSONSchema },
      },
      { label: 'With any', value: 'pages' }, // the arguments it leaves open
      { label: 'Covers', value: '3 approvals: 2, 9 and 11 December' }, // of the body as suggested
    ],
  }),
  // check: the suggestion is still open, and the condition check, on the edited body
  // apply: writes the rule, and ends the suggestion as approved
}
```

### Mandates

```ts
await capability.act('rules.end-mandate', { mandate: 'man_4k2' });
// → { retired: ['rul_3k9a', 'rul_8b1c'], kept: ['rul_5d0e'] } // kept: you changed it since,
//   or nixie can't read it
//   or { code: 'missing' }, or { code: 'ended' }
```

### Events

| Event                                           | Clear                                          | Sealed                                                                                                                                   |
| ----------------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `rules.answer-kept`, on `rules.answer`          | choice, when                                   | operation, effects, actor, cause types, `changesData`, `undoable`, `widensAccess`, places, contacts, used things, price, plain arguments |
| `rules.suggestion-made`, on `rules.suggestion`  | the IDs of the kept answers it counts          | the body, its actor, the arguments it leaves open, what makes answers alike, and when each approval came                                 |
| `rules.suggestion-ended`, on `rules.suggestion` | approved, rejected, expired or withdrawn, when | nothing                                                                                                                                  |
| `rules.mandate-opened`, on `rules.mandate`      | the proposal's action, each rule, the end      | nothing. The title is in the proposal and in the news                                                                                    |
| `rules.mandate-ended`, on `rules.mandate`       | whether you ended it early or it ran out       | nothing                                                                                                                                  |

## Constraints

### Offering a rule

- An offered rule pins each contact beside the destinations, so the next same action is covered and
  one through another provider asks.
- An action with `contacts: 'any'` gets no offer, unless `pins` holds one of its arguments to a
  command's first words and it reaches no site by name. That rule names the action's effects, the
  first words and each person the action reaches. Its words say that the command can contact any
  site, and that it can reach anyone when the rule names no person.

### Keeping an answer

- Rules keeps an answer only when the ruling asked because no rule matched, and "always allow" could
  have been offered for it. So an effect in `neverStanding`, unmarked free text, a list or an object
  as a plain argument, `contacts: 'any'` with no argument pinned by `first-words`, an unknown price,
  a place with a `*` or a space, and a used thing with no short ID each keep nothing.
- An approval that you edited isn't kept.
- A kept answer holds only the first words of a command, the same ones that a rule would hold.
- A kept answer copies its action, so forgetting the action erases it, and it no longer counts.
- `rules.drop-old-answers`, a worker with `runsWhileHeld`, drops the words of each kept answer that
  is older than the window.
- Only an answer that you give is kept, and never your answer to a suggestion.
- A throw in `recordAnswer` never undoes your answer.

### Suggesting

- Two answers are alike when their operation, effects, actor, cause types, destinations, contacts,
  used things and the first words of a command are the same, in any order, and either both have a
  price or neither does. So a rejected `rm` doesn't stop a suggestion for `git status`, and neither
  does an answer to another command between two approvals.
- The suggested rule names all of those, with a check on each plain argument as `pins` says, and the
  highest price among the approvals as `atMost`. An argument gets no check when its value differs
  between them, when it is free text, or when `pins` leaves it open, and the card names it as "any".
  An argument pinned by `first-words` never differs, because alike answers share those words. The
  rule covers every approval it counts.
- `rules.suggest-round` runs once a day and at the commit of each kept answer. It doesn't run while
  nixie is held.
- The round writes `rules.suggestion-made` first and then acts `rules.suggest`. When an approval
  that the suggestion counts was forgotten or is older than the window by then, the round raises no
  card and ends the suggestion as withdrawn.
- One rejection inside the window stops a suggestion, and withdraws the open one for alike answers
  in the same commit.
- `recordAnswer` writes the end of a suggestion that you reject, and `rules.suggest` that of one you
  approve. The round writes that of one that expired, with the time it expired. Both a rejection and
  an expiry keep alike answers quiet for `quietDays` from then. A suggestion that was withdrawn
  starts no quiet time.
- At most one suggestion is open for alike answers. No suggestion is made when the rules in force
  already decide each of them, whether they allow, ask or deny. A rule for one task doesn't count,
  because the suggestion is for every task.
- When a kept answer leaves out the argument that a rule in force turns on, that rule doesn't count
  as deciding the approval, because nixie asked you about the action and you approved it.
- An approval counts toward one rule. After you approve a suggestion, only the approvals you give
  later count toward the next one, even when you retire its rule. The suggestion's record names the
  answers it counted, so when you forget one of them, the others don't count again and the quiet
  time holds. Both last until none of the others is left in the window.
- The row of `rules.suggest` in the table of capabilities is empty. Only the worker acts it.

### Mandates

- Each rule carries the mandate's end, so it stops then even when nothing runs. Its state is read
  from that end. `rules.mandate-ends`, a worker with `runsWhileHeld`, writes `rules.mandate-ended`
  and the news in one commit, so the assistant hears only once that a mandate ran out.
- A mandate is active while one of its rules is still at the version it wrote. `rules.list-standing`
  lists those rules under it, the others as standing rules, and gives the `man_` ID, or `null` for
  one that you haven't approved.
- Each rule is named "mandate rule", never by the title, so a forget of the proposal leaves no copy
  of the title.
- `rules.mandate-rule-written` holds the version of each rule that the mandate wrote.
- A rule you edit leaves the mandate, and keeps the end you gave it.
- Ending a mandate retires each rule that it still holds, and names the ones you changed. It leaves
  out a rule that you had already retired, and names one it can't read beside those you changed.
  Retiring or editing its last rule ends it too.
- Ending a mandate narrows, so it takes no tap. Its row in the standard distribution names you.
- A mandate ends at the time that its card showed, even when your zone has changed before you
  approve it.
- When `readZone` throws, a mandate that names no end is refused, and one that names its end shows
  its times in UTC.
- News goes out through the threads service's messages with `wake: false`, one type, `mandate-news`,
  keyed by the mandate and its start or end. So each is said once.

### What arrives in the middle

| Arrives                | Keeping an answer, and suggesting                                                                        | A mandate                                                                                         |
| ---------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| a forget               | The kept answers go with their actions. A suggestion built on one is withdrawn                           | The title goes with the proposal. The rules stay in force, listed as mandate rules, and still end |
| a pause                | An answer is kept, and old words still go. No suggestion is made until nixie resumes                     | It ends on time. The news waits for the next turn                                                 |
| a crash or restart     | The answer and what is kept are one commit. The next round acts a suggestion that was made and not asked | News of an end that came while nixie was down goes out at the start, once                         |
| a silent service       | It calls none                                                                                            | It calls none                                                                                     |
| the same request twice | One question has one answer. A repeat of the round finds its open suggestion                             | A second end answers `ended`                                                                      |
| a rule changed         | A suggestion that a rule now covers is withdrawn at the next round                                       | A rule you edit leaves the mandate                                                                |

## Contracts shared with other pieces

| Contract                                           | Owner                              | Who uses it                       |
| -------------------------------------------------- | ---------------------------------- | --------------------------------- |
| `onAnswered`, and `once` on a worker's `act`       | the kernel                         | rules                             |
| `threads.messages.use` and `readZone`              | [threads](threads-and-triggers.md) | rules                             |
| `man_`, `rules.end-mandate`, `rules.list-standing` | rules                              | the assistant and the rules pages |

## Designer's calls and assumptions

- **An answer is kept whole and compared when it counts.** Turned down: a stored digest of the
  places. Anyone could guess an address from it, and it would outlive a forget.
- **Suggestions compare contacts and used things too.** Two actions through different providers or
  accounts are different consent.
- **A mandate has its own short ID**, because one card can write several rules and you end them
  together. Turned down: naming it by its question, which a forget or an expiry can take away.

## Accepted risks

- **A rule from actions with no price also covers a later one that has a price.** To prevent this,
  an operation that prices some of its actions has to give the others a price of 0, which the rule
  then sets as the most a later one may cost.
- **A rule for a command's first words covers whatever that command can start.** A rule for `bash`
  covers every script. The card shows the words before you approve them.
- **A suggestion can come a little late.** A round that failed runs again the next day, and your
  approvals go on asking until then.

## Builder decides

- How the round finds alike answers, as long as it reads only the window.
- The wording of a mandate's news, internal names, files and test layout.

## Out of scope

- The pages for mandates and suggestions: the [rules sketch](../features/rules.md).

## Build order

1. Kept answers and the worker that drops old ones.
2. The round, `rules.suggest` and the quiet time.
3. `rules.end-mandate`, the change to `rules.list-standing`, and the news.

## Done when

The first two are the first tests to write.

- Three approvals of `git status`, with other words after it, suggest a rule for `git status` and
  not for every command.
- Three approvals from one account suggest a rule that covers all three and no other account.
- A crash between `rules.suggestion-made` and its card gives one card, and none when an approval it
  counts was forgotten.
- A rejection withdraws the open suggestion in its own commit, and nixie stays quiet for the time
  set after you reject one or let it lapse.
- A kept answer older than the window has no words, also in a long pause.
- A mandate with one edited rule stays active for the others, and ending it leaves the edited one.
- Each start and each end is told once, over a restart too.
- The v1 tests named above pass in their v2 form.
