# Rules

- **Decision records:** [0059](../../decisions/0059-the-rules-are-the-consent.md),
  [0061](../../decisions/0061-a-jobs-yes-is-a-rule-change.md),
  [0062](../../decisions/0062-the-kernel-holds-mechanism.md),
  [0063](../../decisions/0063-rules-are-a-feature.md)
- **Read with:** [outside access](outside-access.md), which owns where work may go, and the
  [rules sketch](../features/rules.md), which owns the pages and the cards

You write a rule once, and nixie acts inside it without asking. The engine that matches rules is
built and stays as it is. This design adds what the ports need from it: judging the sites a request
goes to, effects that always ask, how strong a tap an answer takes, suggested rules, and news of a
mandate. Every cautious choice stays in the distribution's configuration.

## Shape

```mermaid
flowchart LR
  feature[a feature's impact] --> kernel
  kernel -->|policy input| policy[rules.policy]
  stored[(your rules)] --> policy
  consent[the distribution's consent] --> policy
  places[lists of places] --> policy
  policy -->|"allow, ask or deny"| kernel
  kernel -->|onAnswered| kept[kept answers]
  kept --> suggest[rules.suggest]
  suggest -->|a card| kernel
```

## Behaviours

| What v1 does                                                                                    | v2          | v1 test to carry across, or the reason for a change                                                                                                                          |
| ----------------------------------------------------------------------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A deny beats an ask, and an ask beats an allow, however narrow each is                          | kept, built | Covered by the built ruling tests                                                                                                                                            |
| An allow must cover every place, and an ask or a deny catches any one                           | kept        | Built for destinations. Contacts are new                                                                                                                                     |
| A condition that fails skips an allow, and asks for an ask or a deny                            | kept, built | Covered by the built ruling tests                                                                                                                                            |
| Reads and fetches go anywhere that no deny blocks, and never ask                                | kept        | Built only for reads inside nixie. The starter rule changes                                                                                                                  |
| A deny or an ask on a site also catches its subdomains, and never a lookalike                   | kept        | `it names a typed domain with its subdomains`, `#isPlaceCovered covers every subdomain with subdomains and never a lookalike`                                                |
| `@known`, `@owner` and `@assistant` stand for places nixie looks up                             | kept        | `it lets @known in an ask rule ask for a call to a place you know, past an allow rule`. The port is built and nothing fills it                                               |
| `@task` stands for the places that a job's definition lists                                     | changed     | A rule names the task and the place, so one page shows every grant                                                                                                           |
| Widening a rule, raising a budget and adding a site to a saved password always ask              | kept        | `it asks at stage 4 for a spend call with another always-ask effect`. A raise is an operation that only you have                                                             |
| Approving one of those takes a tap, and a tap in the last 10 minutes will do                    | kept        | v2 is built for a new tap each time. `tapLevels` says which                                                                                                                  |
| Approving the use of a locked secret takes a new tap                                            | kept        | The tests come with the passkeys                                                                                                                                             |
| Blocking a place, dropping a place from an allow and removing an allow take no tap              | kept        | `it takes an edit that drops a destination, which narrows`, `it refuses an edit that adds a destination, which widens`. The built check calls any change of match a widening |
| Never offers a standing rule for a click or a form fill in the browser                          | kept        | The builder writes one. `neverStanding` says which effects                                                                                                                   |
| Suggests a rule after 3 alike approvals in 30 days                                              | kept        | `it proposes once the approvals are in, with no decline, no open proposal and no quiet time`, `it builds a rule that every counted call matches`                             |
| Stays quiet for 30 days after a suggestion is declined or lapses                                | kept        | `it proposes once the quiet time is past`                                                                                                                                    |
| Withdraws a suggestion when you decline an action it covers, and leaves forgotten approvals out | kept        | The builder writes both                                                                                                                                                      |
| Offers "mark known" on a card whose places are one place                                        | kept        | `it offers to mark known the one place that every destination of a held call names`, `it offers no place for a call whose destinations are in two places`                    |
| A mandate ends at the next midnight unless it names an end, at most 24 hours on                 | kept, built | Carried across                                                                                                                                                               |
| Ends a whole mandate at once                                                                    | kept        | The builder writes one: every rule of the mandate still as it was written retires                                                                                            |
| Tells the assistant when a mandate starts, ends early or runs out                               | kept        | The builder writes one                                                                                                                                                       |
| You propose a mandate from a page, and it starts at once                                        | kept        | Your own action needs no card. The operation's row in the table names you too                                                                                                |
| You can edit a suggested rule before you approve it                                             | kept        | The builder writes one                                                                                                                                                       |
| Offers a new task's rules on one card, and takes them back when the task ends                   | kept, built | Covered by the built grant tests                                                                                                                                             |
| Judges where the words came from                                                                | dropped     | The owner dropped it                                                                                                                                                         |

## Contracts

### What a feature declares

A rule can only judge what the feature says. The kernel's `Impact` is the whole of it.

```ts
impact: (input, tx) => ({
  changesData: true,
  undoable: false,
  widensAccess: false,
  destinations: [{ kind: 'address', id: 'robin@shop.example' }], // whom it reaches
  contacts: ['https://api.mail.example'], // where the request goes
  effects: ['mail.send'], // what this one call does, out of those the operation lists
  uses: [account], // things a rule can name
  price: 12.5, // in the distribution's currency; null when no rate is known
}),
content: ['body'], // on the operation: free text, which no condition reads and no offered rule pins
```

### Building the rules

```ts
const rules = createRules({
  consent: {
    you: actors.owner.id,
    widensAccess: 'ask',
    widenByRule: [{ actorID: actors.host.id, operations: ['devices.issue-operator-code'] }],
    alwaysAsk: ['vault.add-site', 'vault.open-locked', 'tasks.give-own-note'],
    neverStanding: ['computer.click', 'computer.fill'],
    tapLevels: { 'vault.open-locked': 'fresh', 'devices.issue-code': 'none' },
    isPresent, // the devices module exports it
    latestWordWins: true,
    questionLimitMs: 72 * HOUR_MS,
  },
  placeLists: { '@known': places.isKnown, '@owner': places.isOwn, '@assistant': mail.isOwnAddress },
  cardOffers: places.readOffers,
  readZone: time.readZone,
  maxMandateHours: 24,
  suggest: { approvals: 3, windowDays: 30, quietDays: 30 },
  news: { threadID: conversation.threadID },
  readTask,
});

const plan = {
  features: [rules.feature],
  policy: signedIn.guard(rules.policy), // the devices design owns the guard
  onAnswered: rules.recordAnswer,
};
```

```ts
// The rules module.
interface RulesOptions {
  // …existing maxMandateHours and readTask
  consent: ConsentOptions;
  placeLists?: Readonly<Record<`@${string}`, ListKeeper>>;
  cardOffers?: WiredReadPort<[asked: PolicyInput], readonly CardOffer[]>;
  readZone: WiredReadPort<[], string>;
  suggest?: { approvals: number; windowDays: number; quietDays: number }; // left out, suggests nothing
  news?: { threadID: string }; // left out, a mandate starts and ends in silence
}

// Everything the distribution chooses about consent. The package has no default for any of it.
interface ConsentOptions {
  // …existing you, widensAccess, widenByRule, latestWordWins, questionLimitMs and
  // questionLimitByOperationMs

  // An action of anyone but you with one of these effects asks, whatever an allow rule says.
  alwaysAsk: readonly Effect[];

  // No card offers a standing rule for these effects, and no suggestion covers them.
  neverStanding: readonly Effect[];

  // The tap that approving an action takes, and that doing it yourself takes, by an effect or an
  // operation. One that widens access or always asks takes 'recent' when no name here says otherwise.
  // 'none' for the whole table: nixie has no way to take a tap, so nothing needs one.
  tapLevels: 'none' | Readonly<Record<Effect, Tap>>;

  // Whether the evidence is good enough. It replaces `presence` and `isFreshTap`.
  isPresent: (presence: Presence, level: 'recent' | 'fresh') => boolean;
}

// 'recent': a tap inside the window. 'fresh': a tap made for this one action.
type Tap = 'none' | 'recent' | 'fresh';

// Something else a card can do about the action, such as marking its one place known. The client runs
// it as you, then approves the action.
interface CardOffer {
  label: string; // 'Mark shop.example known'
  operation: string;
  input: JsonValue;
}
```

### What a ruling tells a card

```ts
// The detail of an ask, which the kernel passes on unread.
{
  answerTakes: 'none' | 'recent' | 'fresh', // on every ask
  held: { by: 'no-rule' }, // …or the rule, or the failed condition, as today
  always: { name: 'always mail.send', ruling: 'allow' /* … */ }, // left out when nothing is offered
  alwaysWords: 'Let the assistant …',
  offers: [{ label: 'Mark shop.example known', operation: 'places.mark-known', input: { … } }],
}

// The detail of a deny that a tap would lift. An answer without it changes nothing.
{ needs: 'presence', level: 'recent' | 'fresh' }
```

### Matching the sites a request goes to

```ts
// The rules module, inside RuledAction.impact.
contacts: readonly RuledPlace[] | 'any'; // each as { kind: 'host', id: 'api.mail.example', lists }
```

| The rule says                         | It covers or catches the action when                                            |
| ------------------------------------- | ------------------------------------------------------------------------------- |
| allow, with no list of places         | always, `'any'` included                                                        |
| allow, with a list that names no host | every destination fits. The card and the record name each contact that differs  |
| allow, with a list that names hosts   | every destination fits, every contact fits a host entry, and it isn't `'any'`   |
| any ruling, with `'none'`             | it has no destination and no contact                                            |
| ask or deny, with a list              | one destination or one contact fits. `'any'` fits an entry that is a kind alone |

An `except` block reads the lists the other way to its rule, as it does today.

### Answers, and the rules they suggest

```ts
// The kernel calls this with its AnsweredAsk, in the commit of each approval or rejection.
rules.recordAnswer(wired, {
  questionID,
  actionID,
  choice: 'approve', // or 'reject'
  answeredBy,
  isEdited: false,
  reason, // the ruling that asked
  asked, // the policy input as asked, contacts included, without check and presence
});

// Exported for each surface that words a held action. Null when no rule held it.
renderHeld(reason); // → 'Held by the rule ask-exports.'
```

```ts
// A worker acts it, so the rules ask you, because it widens access.
await context.act('rules.suggest', { suggestionID, body, approvals: [actionID, actionID, actionID] });

'rules.suggest': {
  impact: (input) => ({
    changesData: true,
    undoable: false,
    widensAccess: true,
    destinations: [],
    uses: [{ type: 'rules.suggestion', id: input.suggestionID }],
  }),
  // describe: the rule in words, which you can edit, and "covers 3 approvals: 2, 9 and 11 December"
  // apply: writes the rule
}
```

### Mandates

```ts
await capability.act('rules.end-mandate', { mandate: 'man_4k2' });
// → { retired: ['rul_3k9a', 'rul_8b1c'], kept: ['rul_5d0e'] } // kept: you changed it since
//   or { code: 'missing' }, or { code: 'ended' }
```

| Event                                      | Clear                                     | Sealed                                                                 |
| ------------------------------------------ | ----------------------------------------- | ---------------------------------------------------------------------- |
| `rules.answer-kept`, on `rules.answer`     | choice, when                              | operation, effects, actor, cause types, places, price, plain arguments |
| `rules.mandate-opened`, on `rules.mandate` | the proposal's action, each rule, the end | nothing. The title is in the proposal and on its rules                 |
| `rules.mandate-ended`, on `rules.mandate`  | ended or expired                          | nothing                                                                |

### The standard starter rules

```ts
{ name: 'allow-reads', ruling: 'allow', impact: { changesData: false }, note: 'Reading never asks.' }
```

Only this rule changes: it loses `destinations: 'none'`. Each feature that goes outside brings its
own starter rules with its port, such as a send to `@known`, `@owner` and `@assistant`.

## Two cases against the contract

**A mail to a shop you know.** The impact names `robin@shop.example` and the contact
`https://api.mail.example`. The starter rule allows a send to `@known`. It names no host, so the
contact doesn't stop it. You write a deny on the host `mail.example`. The next attempt is refused,
because a deny catches a contact and a subdomain. The mailbox's poll is refused within a minute, by
the same rule.

**A card number at a shop.** The assistant asks to pay with a locked card. An allow rule covers the
shop and the price. `vault.open-locked` is on the `alwaysAsk` list, so nixie asks anyway. The card
says that the answer takes a fresh tap and offers no standing rule. You answer with a tap from two
minutes ago, and the policy refuses the answer with `level: 'fresh'`. The question stays open, and
the client asks for the tap.

## Constraints

### The ruling

- The order is fixed: your own action, then your answer, then a deny, then widening access, then
  `alwaysAsk`, then an ask, then an unknown price, then an allow. With none of them, nixie asks.
- A deny refuses an action on the `alwaysAsk` list, with no question.
- `alwaysAsk` is checked against the effects of the one call, not against all that its operation
  lists.
- Your own action never meets a rule or the `alwaysAsk` list. It takes the tap that approving it
  would.
- After you approve, only a deny changed since then stops an attempt.
- A place found on the way is judged with no answer standing in for it.
- A rule that can't be read asks about every action, and no `allow` gets past it.
- The policy reads only the store. It never calls a model or the network.

### Places

- An ask or a deny on a host entry with no `*` covers that host and its subdomains. `shop.example`
  covers `www.shop.example`, and never `myshop.example`.
- An allow on the same entry covers that host alone. Write `*.shop.example` for its subdomains.
- An `except` block on an allow follows the ask reading, and a block on an ask or a deny the allow
  one.
- Host names are compared in lower case, with no port.
- A list name that nothing keeps matches no place, and the rule shows an issue.
- A list is read in the policy's own transaction, so a place you block or mark counts at the next
  check.
- A `cardOffers` offer runs before the approval, as its own action. When the approval then fails,
  what the offer did stays, and the card is drawn again.
- An offered rule pins each contact as a host, beside the destinations, so the next same call is
  covered and a call through another provider asks. An action with `contacts: 'any'` gets no offer.

### Work with no action

- A `reach` check is judged as the name of its work, such as `mail.poll`, for the feature's own
  actor, as a read whose one destination is the host.
- Its ask carries no offer, no tap and no end, because nobody will see it. The kernel decides what
  an ask means there.
- A rule can name the work as an effect, so `deny mail.poll` stops one poll and nothing else.

### Taps

- An answer whose tap is too weak is denied with `needs: 'presence'`, and the question stays open.
- A card is routine when its `answerTakes` is `'none'`. "Approve all routine" takes those and no
  others.
- Rejecting and putting off never take a tap.
- An approval that a pause held keeps its tap, and is judged by when you answered.
- When several names in `tapLevels` fit one action, the strongest level wins. A name that fits
  replaces the default of `'recent'`, up or down.
- With `tapLevels: 'none'`, no answer is refused for a tap.

### Widening and narrowing

- A change with the same ruling and the same end is narrowing when it only takes entries from one
  allow's list of effects, places or used things, or only adds entries to such a list of an ask or a
  deny. An entry left with an empty list is refused.
- Adding an `except` block to an allow narrows it, and so does removing one from an ask or a deny.
- Two such changes in one edit narrow when each does.
- Taking a whole list away, and any change to a condition, a check, an actor, a cause or a price,
  widens.
- A change nobody can prove narrower is a widening.

### Suggestions

- Rules keeps an answer only when the ruling asked because no rule matched, and the action has no
  `neverStanding` effect and marks its free text. It keeps an approval only when you didn't edit it.
- Two answers are alike when their operation, effects, actor, cause types, destinations and contacts
  are the same, in any order.
- The suggested rule names all of those, with a check on each plain argument that every approval
  shared, and the highest price among them as `atMost`. It covers every approval it counts.
- One rejection inside the window stops a suggestion, and withdraws the open one for alike answers
  in the same commit.
- A suggestion you reject, or that expires, keeps alike answers quiet for `quietDays` from then.
- At most one suggestion is open for alike answers. No suggestion is made when a rule in force
  already covers them.
- A kept answer copies its action, so forgetting the action erases it, and it no longer counts.
- The daily round drops the words of each kept answer that is older than the window.
- A throw in `recordAnswer` never undoes your answer.
- `rules.suggest` has no row for the assistant, a task or you. Only the worker acts it.

### Mandates

- Each rule carries the mandate's end, so it stops then even when nothing runs.
- Ending a mandate retires each of its rules that is still at the version the mandate wrote. It
  leaves the rest and names them.
- Ending a mandate narrows, so it takes no tap. Its row in the standard distribution names you.
- A mandate's news goes to the `news` thread with `wake: false`, once for each start and end.
- Retiring the last rule of a mandate one by one ends it, with the same news.

### Money

- `price.atMost` and `price.over` judge one action. No rule adds amounts up.
- What a paid tool may spend in a day or a month is the spending feature's own refusal, before the
  rules.

### What arrives in the middle

| Arrives                | A ruling                                                           | Keeping an answer, and suggesting                                                      | A mandate                                                                                     |
| ---------------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| a forget               | An action whose input is gone is never allowed again               | The kept answers go with their actions. A suggestion built on one is withdrawn         | The title goes with the proposal. The rules stay in force, listed with no name, and still end |
| a pause                | Rulings go on, because answers and holds still need them           | An answer is kept. No suggestion is made until nixie resumes                           | It ends on time. The news waits for the next turn                                             |
| a crash or restart     | Nothing is half done: a ruling and its record are one commit       | The answer and what is kept are one commit. The round looks again at every kept answer | A due end that was missed is written at the start, once                                       |
| a silent service       | It calls none                                                      | It calls none                                                                          | It calls none                                                                                 |
| the same request twice | The kernel returns the first ruling's action                       | One question has one answer. A repeat of the round finds its open suggestion           | A second end answers `ended`                                                                  |
| an older store         | An input with no `contacts` is judged by its destinations          | Nothing was kept, so counting starts now                                               | One from before has no ID. It runs out within 24 hours, or you retire its rules               |
| a rule changed         | The next check reads it. An approval stands against all but a deny | A suggestion that a rule now covers is withdrawn at the next round                     | A rule you edit leaves the mandate, and keeps the end you gave it                             |

## Contracts shared with other pieces

| Contract                                                                             | Owner                                  | Who uses it                                           |
| ------------------------------------------------------------------------------------ | -------------------------------------- | ----------------------------------------------------- |
| `Impact`, `contacts`, the `reach` check, `Ruling`                                    | the kernel                             | rules reads them all, and every feature declares them |
| `onAnswered`                                                                         | the kernel                             | rules                                                 |
| The installed operations and subject types, read inside the policy                   | the kernel                             | rules, for issues and offers                          |
| `answerTakes`, `always`, `offers` and `needs` in a ruling's detail, and `renderHeld` | rules                                  | cards, "approve all routine", sign-in taps            |
| `isPresent`, the guard and the window                                                | devices                                | rules                                                 |
| `placeLists` and `cardOffers`                                                        | rules declares, the distribution wires | the places feature, mail                              |
| `readZone`                                                                           | time                                   | conditions, mandates                                  |
| Every value in `consent`, and the starter rules                                      | the distribution                       | rules                                                 |

## What other pieces asked for

| Need                                              | Answer                                                                                             |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Effects that always ask                           | Provided as `consent.alwaysAsk`. The kernel holds nothing                                          |
| No standing rule for a click or a form fill       | Provided as `consent.neverStanding`                                                                |
| What an answer takes, for a card                  | Provided as `answerTakes`, with `recent` and `fresh` in place of `tap` and `fresh-tap`             |
| Rules that judge the provider's site              | Provided by matching `contacts`                                                                    |
| A read of a connected service that doesn't ask    | Provided by the starter rule for reads                                                             |
| Hearing each answer                               | Used as asked, and rejections are heard too                                                        |
| Your addresses and the assistant's own, in a rule | Provided as `placeLists`, with `@owner` and `@assistant`                                           |
| A price limit over a day, a week or a month       | Refused. v1 has none for payments, and the owner turned it down. `price.atMost` limits one payment |
| A charge for a paid tool, held by the rules       | Refused. The spending feature refuses a call with no room left                                     |

## Designer's calls and assumptions

- **A contact doesn't stop an allow that names only people.** You approve a person, and shouldn't
  have to know their provider's address. A deny on the provider still works. Turned down: every
  allow must name the provider too, which would make every mail ask.
- **Consent is complete when rules is built.** Turned down: handing it to the policy later, as
  today, which leaves a time when rules knows no operation and asks about everything.
- **An answer is kept whole and compared when it counts.** Turned down: a stored digest of the
  places. Anyone could guess an address from it, and it would outlive a forget.
- **Suggestions compare contacts too.** Two calls through different providers are different consent.
- **An effect can name its own tap.** A tap that opens a locked secret is made for that one action,
  and only the distribution knows which effect that is. Turned down: a tap level by operation alone,
  because one payment opens a locked card and another doesn't.
- **A mandate has its own short ID**, because one card can write several rules and you end them
  together. Turned down: naming it by its question, which a forget or an expiry can take away.
- **Assumes that the policy can read what is installed inside its transaction.** The builder first
  writes a test where a connected server's tool arrives while nixie runs, and is judged at once.
  When the kernel can't offer that, `createRules` takes a function that reads it, as today.

## Accepted risks

- **An allow for a person lets the feature's provider change unseen.** The card isn't shown for an
  allowed action. The record names each contact, and connecting a new provider is its own action.
- **A deny on a shared host, such as a site builder's domain, blocks every site under it.** You see
  the refusal and the rule's name, and can add an `except`.

## Builder decides

- How the round finds alike answers, as long as it reads only the window.
- The wording of issues, refusals and a mandate's news.
- Internal names, files and test layout.

## Out of scope

- The pages for rules, mandates and suggestions, and how a card looks.
- Who keeps the lists of known, blocked and own places, and their page. That is a feature of its
  own.
- Which starter rules each feature brings.
