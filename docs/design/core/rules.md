# Rules

- **Decision records:** [0059](../../decisions/0059-the-rules-are-the-consent.md),
  [0062](../../decisions/0062-the-kernel-holds-mechanism.md),
  [0063](../../decisions/0063-rules-are-a-feature.md)
- **Read with:** [outside access](outside-access.md), which owns where work may go,
  [suggested rules and mandates](suggested-rules-and-mandates.md), and the
  [rules sketch](../features/rules.md), which owns the pages and the cards

You write a rule once, and nixie acts inside it without asking. The rules also judge the sites a
request goes to, ask every time about the effects that the distribution lists, and say how strong a
tap an answer takes. Every cautious choice is in the distribution's configuration.

## Shape

```mermaid
flowchart LR
  feature[a feature's impact] --> kernel
  work[background work's places] --> kernel
  kernel -->|policy input| policy[rules.policy]
  stored[(your rules)] --> policy
  consent[the distribution's consent] --> policy
  places[lists of places] --> policy
  policy -->|"allow, ask or deny"| kernel
```

## Behaviours

v2 does every row, except where a row says otherwise. The tests named are v1's. v2 covers them under
its own titles, except the two named under [Not built yet](#not-built-yet).

| What v1 does                                                                                                                | v2        | v1 test, or the reason for a change                                                                                                                                                                                                                                                                 |
| --------------------------------------------------------------------------------------------------------------------------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A deny beats an ask, and an ask beats an allow, however narrow each is                                                      | kept      | `it picks a deny over an ask and an allow that match the same call`, `it picks an ask over an allow that matches the same call`                                                                                                                                                                     |
| An allow must cover every place, and an ask or a deny catches any one                                                       | kept      | It holds for contacts too, by [the table below](#matching-the-sites-a-request-goes-to)                                                                                                                                                                                                              |
| A condition that fails skips an allow, and asks for an ask or a deny                                                        | kept      | `it asks at stage 9 and lists the error when the condition of an allow rule errors`, `it asks with the cause condition_error at stage 6 when the condition of a deny rule errors`                                                                                                                   |
| Reads and fetches go anywhere that no deny blocks, and never ask                                                            | changed   | The starter rule `allow-reads` covers them. An ask rule that you add catches a read too, and approving its card runs the read. A read with a secret in its input can't wait on a card, so it fails. Reading the memory a turn opens with never asks, as in v1                                       |
| A deny or an ask on a site also catches its subdomains, and never a lookalike                                               | kept      | `it names a typed domain with its subdomains`, `#isPlaceCovered covers every subdomain with subdomains and never a lookalike`                                                                                                                                                                       |
| `@known`, `@owner` and `@assistant` stand for places nixie looks up                                                         | kept      | `it lets @known in an ask rule ask for a call to a place you know, past an allow rule`. Built in part: `placeLists` is ready, and nothing fills it                                                                                                                                                  |
| `@task` stands for the places that a job's definition lists                                                                 | changed   | A rule names the task and the place, so one page shows every grant                                                                                                                                                                                                                                  |
| Widening a rule, raising a budget and adding a site to a saved password always ask                                          | changed   | `it asks at stage 4 for a spend call with another always-ask effect`. Built in part: widening asks. `alwaysAsk` is empty until a feature has such an effect, such as adding a site to a saved password. nixie has no budget to raise                                                                |
| Approving one of those takes a tap, and a tap in the last 10 minutes will do                                                | kept      | `tapLevels` can ask for a new one                                                                                                                                                                                                                                                                   |
| (new)                                                                                                                       | new       | A batch takes only routine cards, so you look at each of the others                                                                                                                                                                                                                                 |
| Asks again when an approved routine action has since come to always ask                                                     | changed   | Your answer stands against all but a deny                                                                                                                                                                                                                                                           |
| Approving the use of a locked secret takes a new tap                                                                        | not built | No action opens a locked secret yet, so `tapLevels` has no `vault.open-locked`                                                                                                                                                                                                                      |
| Blocking a place, dropping a place from an allow and removing an allow take no tap                                          | kept      | `it takes an edit that drops a destination, which narrows`, `it refuses an edit that adds a destination, which widens`. `it never calls a change that matches a call on the wider side a narrowing, over rules with blocks`                                                                         |
| Never offers a standing rule for a click or a form fill in the browser                                                      | not built | `neverStanding` is ready, and nothing drives a browser                                                                                                                                                                                                                                              |
| "Always allow" for a command covers its first words and never a chained command, and for a screen act covers the host alone | kept      | `it offers a rule that allows git status and refuses a chained command`, `it offers a screen act a rule that names the host alone, with no check`, `it leaves a screen click on another host to ask`. Built in part: no operation pins the first words of a command, and no feature clicks a screen |
| Offers "mark known" on a card whose places are one place                                                                    | kept      | `it offers to mark known the one place that every destination of a held call names`, `it offers no place for a call whose destinations are in two places`. Built in part: `cardOffers` is ready, and nothing gives it an offer                                                                      |
| Offers a new task's rules on one card, and takes them back when the task ends                                               | kept      | v2 has its own tests                                                                                                                                                                                                                                                                                |
| Judges where the words came from                                                                                            | dropped   | The owner dropped it                                                                                                                                                                                                                                                                                |
| Checks an argument for one value, a list of values or a pattern                                                             | changed   | A rule also checks the first words of a command, a number above or below a limit, and that an argument was left out                                                                                                                                                                                 |
| Matches a call by its tool's name, or by an effect that several tools share, such as `memory_write`                         | changed   | A rule names effects alone, and each write to memory has its own, such as `memory.remember`                                                                                                                                                                                                         |
| Returns a mandate's ID when the assistant proposes it                                                                       | changed   | The mandate exists only after your yes, and a message brings its ID then                                                                                                                                                                                                                            |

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
  effects: ['mail.send'], // what this one action does, out of those the operation lists
  uses: [account], // things a rule can name; an operation that sends always says, and [] is none
  price: 12.5, // in the distribution's currency; null when it is unknown, and 0 for a free send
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
    alwaysAsk: ['vault.add-site', 'vault.open-locked', 'wallet.open-locked', 'tasks.give-own-note'],
    neverAsk: ['memory.context'],
    neverStanding: ['computer.send'],
    tapLevels: {
      'devices.issue-code': 'none',
      'devices.revoke-passkey': 'every-time',
      'devices.set-auto-lock': 'every-time',
      'secrets.reveal': 'every-time',
      'vault.set-up-lock': 'every-time',
      'vault.add-lock-copy': 'every-time',
      'vault.replace-recovery-copy': 'every-time',
      'vault.open-locked': 'every-time',
      // This one, and each other effect that opens or unlocks a locked secret.
      'wallet.open-locked': 'every-time',
    },
    isPresent: devices.isPresent, // from devices
    latestWordWins: true,
    questionLimitMs: 72 * HOUR_MS,
  },
  placeLists: {
    '@known': places.isKnown,
    '@blocked': places.isBlocked,
    '@owner': places.isOwn,
    '@assistant': mail.isOwnAddress,
  },
  cardOffers: places.readOffers,
  readZone: threading.readZone,
  grants, // { read }, or null when no feature has a grant to offer
  // …and suggest, news and maxMandateHours, for suggested rules and mandates
});

// The standard distribution has alwaysAsk: [], neverStanding: [] and
// leftOutOfOfferedRules: ['tasks.run'], and passes no placeLists and no cardOffers, until the
// features that they name exist.

const plan = {
  features: [rules.feature],
  policy: rules.policy, // the host puts the devices guard in front of it
  onAnswered: rules.recordAnswer,
};
```

```ts
// The rules module.
interface RulesOptions {
  grants: GrantWiring | null; // leaving it out is a type error
  consent: ConsentOptions;
  placeLists?: Readonly<Record<`@${string}`, ListKeeper>>;
  cardOffers?: WiredReadPort<[asked: PolicyInput], readonly CardOffer[]>;
  readZone: WiredReadPort<[], string>;
}

// rules.grant offers the rules of a subject of any type on one card. Only the rules' own worker calls
// it. The distribution asks the feature that owns the subject what it was given.
interface GrantWiring {
  // null for a subject with no grant, such as one that is missing or has ended
  read: WiredReadPort<[subject: SubjectRef], Grant | null>;
}

// The rules answer for the subject they asked about, so a reader can't name another.
interface Grant {
  name: string; // in full words, as a card's sentence holds them: the task "Sort mail"
  runType: string; // 'tasks.run'
  actorID: string; // whom its runs act as
  runsAgain: boolean; // a subject with one run and no more is offered no rules
  operations: readonly string[]; // each one it was given by name; none when it was given everything
  places: readonly string[]; // what its tools may reach outside nixie, as parseGrantPlaces gives them
  settings: readonly GrantSetting[]; // each limit, skill and account that its card shows
  had: { operations; places } | null; // before a change that gives it more. null: its first card
}

// In the commit that writes the subject. The rules' worker then opens the card.
// → { changes, mayStillAsk, refused, … } in words, or null when no card is due
// The cause is what led to the offer, or left out. The card keeps it, so it opens in the conversation
// that asked.
rules.offerGrant(wired, subject, grant, cause);
rules.takeBackGrant(wired, subject); // the feature that owns the subject calls it as the subject ends

// The log's place of the event that put the place on the list, or null when it isn't on it.
type ListKeeper = (wired: WiredRead, place: Destination) => Promise<{ sinceSeq: number } | null>;

// Everything the distribution chooses about consent. The package has no default for any of it.
interface ConsentOptions {
  // …existing you, widensAccess, widenByRule, latestWordWins, questionLimitMs and
  // questionLimitByOperationMs

  // An action of anyone but you with one of these effects asks, whatever an allow rule says.
  alwaysAsk: readonly Effect[];

  // Reads that nixie makes by itself, such as the memory a turn opens with, by operation: only a deny
  // stops one. The list does nothing for an action that changes data or widens access, and alwaysAsk
  // wins over it. The assistant can't choose an operation listed here.
  neverAsk: readonly string[];

  // No card offers a standing rule for these effects, and no suggestion covers them.
  neverStanding: readonly Effect[];

  // The types of thing that come and go, such as one run of a task. nixie counts them when it judges
  // an action, but leaves them out of each rule it offers or suggests, so the rule outlasts them. A
  // rule that would then name nothing the action uses keeps them.
  leftOutOfOfferedRules: readonly string[];

  // The tap that approving an action takes, and that doing it yourself takes, by an effect or an
  // operation. One that widens access or always asks takes 'recent' when no name here says otherwise.
  // 'none' for the whole table: nixie has no way to take a tap, so nothing needs one.
  tapLevels: 'none' | Readonly<Record<Effect, Tap>>;

  // The actors whose approval counts as a 'recent' tap and never as an 'every-time' one, such as the
  // host's.
  recentWithoutTap?: readonly string[];

  // Whether the evidence is good enough. Devices already checked what it covers.
  isPresent: (presence: Presence, level: 'recent' | 'every-time') => boolean;
}

// 'recent': a tap inside the window. 'every-time': a tap made for this one action.
type Tap = 'none' | 'recent' | 'every-time';

// Something else a card can do about the action. The client runs it as you, then approves the action.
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
  answerTakes: 'none' | 'recent' | 'every-time', // on every ask
  held: { by: 'no-rule' }, // …or the rule, or the failed condition
  always: { name: 'always mail.send', ruling: 'allow' /* … */ }, // left out when nothing is offered
  alwaysWords: 'Let the assistant …',
  offers: [{ label: 'Mark shop.example known', operation: 'places.mark', input: { /* … */ } }],
}

// A deny that a tap would lift. It uses up no key, so the same press works after the tap.
{
  kind: 'deny',
  canRetry: true,
  reason: { text, credits: [], detail: { level: 'recent' | 'every-time' } },
}

// Exported for each surface that words a held or refused action. Null when no rule had a part in it.
// The name is the one you set, as it opens a sentence.
renderHeld(reason, 'held', 'Robin'); // → 'It asks because of the rule `ask-exports`, …', and a line for each condition that failed
renderHeld(reason, 'denied', 'Robin'); // → "Robin's rule `no-exports` refuses this call, so it did not run: …", with the same lines, and never null

// For the feature that keeps groups. True when, for some action that uses the second in place of
// the first, an allow in force comes to cover the action, or an ask or a deny in force stops
// catching it. Moving a thing there then widens access.
rules.isWider: WiredReadPort<[from: SubjectRef, to: SubjectRef], boolean>;
```

### Matching the sites a request goes to

```ts
// The rules module, inside RuledAction.impact.
contacts: readonly RuledPlace[] | 'any';
// plain https on the usual port → { kind: 'host', id: 'api.mail.example', lists }
// anything else → { kind: 'origin', id: 'http://192.168.1.20:11434', within: '192.168.1.20/32', lists }

// In a rule, beside its other entries
destinations: [{ kind: 'origin', in: ['http://192.168.1.20:11434'], within: '192.168.1.20/32' }]
```

| The rule says                                   | It covers or catches the action when                                                                                |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| allow, with no list of places                   | always, `'any'` included                                                                                            |
| allow, with a list that names no host or origin | every destination fits, and `'any'` comes with at least one. The card and the record name each contact that differs |
| allow, with a list that names one               | every destination fits, every contact fits an entry, and it isn't `'any'`                                           |
| any ruling, with `'none'`                       | it has no destination and no contact                                                                                |
| ask or deny, with a list                        | one destination or one contact fits. `'any'` fits an entry that is a kind alone                                     |

An `except` block reads the lists the other way to its rule.

### The standard starter rules

The first six rows are built, and hold ten rules. The rows that name a feature's page come with that
feature. None covers `devices.sign-out-all`, because the [devices guard](devices-and-taps.md) always
allows it from the host. A feature's page owns the starter rules of that feature.

| Starter rules                                                                                                 | With no question, they let                                                                                           |
| ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `allow-reads`                                                                                                 | anyone read, outside nixie too                                                                                       |
| `allow-undoable-changes`                                                                                      | a change happen inside nixie that you can undo                                                                       |
| `allow-reminder-cancel`                                                                                       | a reminder be cancelled, or one of its times skipped                                                                 |
| `allow-sign-in`, `allow-host-codes`, `allow-host-approvals`, `allow-log-export`, `allow-host-passkey-removal` | a device sign in, and the host make a code, read and answer what the rules hold, export the log and remove a passkey |
| `allow-tasks`                                                                                                 | a task be created, messaged, stopped or ended, and its time skipped or moved                                         |
| `allow-skills`                                                                                                | a skill be written, edited or retired                                                                                |
| of [mail](../features/mail.md)                                                                                | a mail go to `@known`, `@owner` or `@assistant`                                                                      |
| of [places](../features/places.md)                                                                            | a place be blocked or removed. Another rule denies `@blocked`                                                        |
| of [the wallet](../features/wallet.md)                                                                        | a payment go out. One with a locked card still asks                                                                  |
| of [images](../features/images.md), [notifications](../features/notifications.md)                             | a picture be drawn, and a notice be pushed                                                                           |
| of [coding](../features/coding.md), [wall screens](../features/wall-screens.md)                               | input reach a session you joined, a session nixie started stop, and a screen show and report                         |

Erasing a note asks you. No starter rule asks about everything that can't be undone, because an ask
beats an allow, so "always allow" would do nothing. When you move from v1, your own v1 rules become
the starter rules in place of these, as [Import from v1](../features/import-from-v1.md) says. With
`allow-tasks`, a schedule that waits for your yes in v1 would start.

## A card number at a shop

The assistant asks to pay with a locked card, and an allow rule covers the shop and the price.
`wallet.open-locked` is on `alwaysAsk`, so nixie asks. The card wants a fresh tap and offers no
standing rule. You answer with a tap from two minutes ago, and the policy refuses it with
`level: 'every-time'` and `canRetry`. The client asks for the tap, and the same press goes through.

## Constraints

### The ruling

- The order for a new action is fixed: your own action, then a deny, then widening access, then
  `alwaysAsk`, then an ask, then an allow. With none of them, nixie asks.
- Each other check asks less:

| The kernel checks                            | Rules decide by                                          |
| -------------------------------------------- | -------------------------------------------------------- |
| your answer to a card                        | the tap it takes, and a later deny, as in the next row   |
| an attempt of an action you approved         | a later deny, or a deny that can't be checked            |
| an attempt of an action that a rule allowed  | the rules alone, with no ask for widening or `alwaysAsk` |
| a place found on the way, such as a redirect | the same, and your answer doesn't stand in for it        |
| the place of background work                 | the same, as the work's own name                         |

- A later deny is one that changed after your answer, in the order of the log. The clock plays no
  part, because it can be set back.
- A pause can hold your answer for hours. When a later deny then stops the action, the card opens
  again.
- A condition that reads an argument marked as free text fails when the action gives that argument.
  So does a condition that asks whether that argument is there, or that counts the arguments.
- A deny refuses an action on the `alwaysAsk` list, with no question.
- A read on the `neverAsk` list runs unless a deny refuses it, or a deny can't be checked. An ask, a
  rule that can't be read and a missing allow don't hold it, and its record credits none of them.
- Put an action on the `neverAsk` list by the name of its operation, never by an effect. The list
  does nothing for an action that changes data or widens access, and `alwaysAsk` wins over it.
- `alwaysAsk` is checked against the effects of the one action, not against all that its operation
  lists.
- An allow rule that you wrote yourself lifts the ask for widening and for `alwaysAsk`, as the
  [rules sketch](../features/rules.md#what-always-asks) says. A deny and an ask rule still win over
  it.
- Your own action never meets a rule or the `alwaysAsk` list. It takes the tap that approving it
  would.
- A rule that can't be read asks about every action, and no `allow` gets past it. `neverAsk` does.
- When `readZone` throws, a condition that reads the time counts as failed.
- In `effects`, write a connected server's tool as your name for the server, a dot and the tool's
  name exactly as the server spells it, such as `garden.getSoil_v2`. The case has to match.
- `price.atMost` and `price.over` judge one action. No rule adds amounts up.
- An unknown price is `price: null`, and never raises a question by itself. A rule that names no
  price is judged without it. An allow rule that names a price doesn't match an unknown one, and an
  ask or a deny rule that names a price does (NEW: today null asks ahead of every allow, and no rule
  that names a price matches it).
- The policy reads only the store. It never calls a model or the network.
- An update of the CEL library gets its own pull request, and `renovate.json` keeps it from merging
  by itself, because a new version can change what a condition answers.

### Places

- An ask or a deny on a host entry with no `*` covers that host and its subdomains, on any port and
  range. `shop.example` covers `www.shop.example`, and never `myshop.example`. Case never matters.
- An allow on the same entry covers that host alone, over plain https on the usual port. Write
  `*.shop.example` for its subdomains, and an `origin` entry for any other port, scheme or range.
- A site that an action reaches only through contacts that each fit an allow is covered too. So an
  `origin` entry alone covers an action whose one contact is that origin.
- An `origin` entry is compared with a site's contacts when the action names any for it, and with
  plain https on the usual port when it names none.
- An ask or a deny on an `origin` entry with no `within` catches that origin in any range. An allow
  on it covers the origin only when the contact has no range.
- An `except` block on an allow follows the ask reading, and a block on an ask or a deny the allow
  one.
- A list name that nothing keeps matches no place, and the rule shows an issue. A keeper that throws
  counts as a failed condition.
- A list is read in the policy's own transaction. A deny that matches through a list counts as
  changed when the rule or the place on it did, whichever comes later in the log. So a place you
  block after an approval stops the next attempt.
- A `cardOffers` offer runs before the approval, as its own action. When the approval then fails,
  what the offer did stays, and the card is drawn again.
- An allow leaves `payment-frame` destinations out when it checks its places, so a rule for a shop
  covers its checkout. An ask or a deny on one still catches it, and the card names it.
- In a rule, you can write a site in capitals, in letters outside ASCII, or as an IP address in
  another notation. You can also write an origin or a payment frame with its usual port or a
  socket's scheme. The rule then matches the [one form](outside-access.md#judging-places) that an
  action writes. nixie reads a stored rule the same way. A name that holds more, such as a path, a
  user name or a port on a host, matches no place, and the rule shows an issue. The same goes for a
  name with a `*` in the same label as a letter outside ASCII, or in an IP address with a part in
  octal or hex.
- `rules.test` gives the ruling that a real action would get, with what the distribution adds:
  widening, `alwaysAsk` and `neverAsk`. It takes `contacts`, `uses` and `price`, where null means an
  unknown price. With no `contacts`, the action has none. With no `effects`, it has all that its
  operation lists.
- A condition reads `destinations` and never `contacts`.

### Work with no action

- A `reach` check is judged as the name of its work, such as `mail.poll`, for the feature's own
  actor, as a read whose one destination is the place.
- Its ask carries no offer, no tap and no end, because nobody will see it.
  [Background network](background-network.md) decides what an ask means there.
- A rule can name the work as an effect, so `deny mail.poll` stops one poll and nothing else. The
  installed names include each work, so such a rule shows no issue.

### Taps

- `kernel.answer` takes the tap of the action that it lets run, worked out from `answers` and that
  action's impact. So the check of your press and the check of your answer agree.
- An answer whose tap is too weak is denied with `canRetry`, and the question stays open.
- Rejecting, putting off, "it happened" and "drop it" take no tap, because they send nothing. "Send
  it again" takes the tap that approving would.
- A card is routine when its `answerTakes` is `'none'`. "Approve all routine" takes those and no
  others. A card with no `answerTakes`, from an older store, isn't routine.
- When several names in `tapLevels` fit one action, the strongest level wins. A name that fits
  replaces the default of `'recent'`, up or down.

### Widening and narrowing

- An edit that keeps every other match field narrows an allow when it only takes values from
  `effects`, takes values from the `in` of an entry, or takes a whole entry from the places while
  the list still names a host or an origin, if it did before. It narrows an ask or a deny when it
  only adds such values or entries to a list that is there already.
- Taking the last entry of a type from an allow's `uses` widens, because the rule then ignores that
  type.
- A list or an `in` left empty is refused.
- A stronger ruling, an earlier end for an allow, and a later end for an ask or a deny narrow too,
  alone or beside the changes above.
- Adding an `except` block to an allow narrows it, and so does removing one from an ask or a deny.
- Any other change to what a rule matches widens, a condition and a check included.
- Forgetting a rule always widens, an allow and a retired rule included. The feature declares it
  once for every rule, and a rule may be a deny.
- When an ask or a deny rule reaches its end, nixie records it once for each version of the rule,
  because access widens at that moment. The rules page shows it.

### What arrives in the middle

| Arrives                | A ruling                                                                                                                                                                                 |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| a forget               | An action whose input is gone is never allowed again                                                                                                                                     |
| a pause                | Rulings go on, because answers and holds still need them                                                                                                                                 |
| a crash or restart     | Nothing is half done: a ruling and its record are one commit                                                                                                                             |
| a silent service       | It calls none                                                                                                                                                                            |
| the same request twice | The kernel returns the first ruling's action, except after a deny with `canRetry`                                                                                                        |
| an older store         | A stored allow can cover less, and never more: `'none'` now also means no contact, and a list with a host now binds contacts. An action with no `contacts` is judged by its destinations |
| a rule changed         | The next check reads it. An approval stands against all but a deny                                                                                                                       |

## Contracts shared with other pieces

| Contract                                                               | Owner                                       | Who uses it                                                                                                                           |
| ---------------------------------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `Impact`, `Ruling` with `canRetry`, `answers`, `pins`, `readInstalled` | the [kernel](../../architecture/actions.md) | rules reads them, and every feature declares its impact                                                                               |
| `contacts`, and what a card says of them                               | [outside access](outside-access.md)         | rules matches them                                                                                                                    |
| The `reach` check                                                      | [background network](background-network.md) | rules answers it                                                                                                                      |
| `answerTakes`, `always`, `offers`, `level` and `renderHeld`            | rules                                       | cards, "approve all routine", the web server, the assistant's tools, and the distribution, which gives a routine card a silent notice |
| `isPresent`, the guard and the window                                  | [devices](devices-and-taps.md)              | rules                                                                                                                                 |
| `placeLists` and `cardOffers`                                          | rules declares, the distribution wires      | the [places feature](../features/places.md), mail                                                                                     |
| `readZone`                                                             | [threads](threads-and-triggers.md)          | conditions, mandates                                                                                                                  |

## Designer's calls and assumptions

- **A contact doesn't stop an allow that names only people.** You approve a person, and shouldn't
  have to know their provider's address. A deny on the provider still works. Turned down: every
  allow must name the provider too, which would make every mail ask.
- **Consent is complete when rules is built.** Turned down: handing it over later, which leaves a
  time when rules asks about everything.
- **An effect can name its own tap.** One payment opens a locked card and another doesn't, and only
  the distribution knows which effect that is. Turned down: a tap level by operation alone.

## Accepted risks

- **An allow for a person lets the feature's provider change unseen.** The record names each
  contact, and connecting a new provider is its own action.
- **Taking a place off a list stops no attempt you approved.** A keeper says when a place joined,
  and not when it left. So after you unmark a known place, a deny on every place but the known ones
  still lets an approved mail try again.
- **The assistant can word the memory search of a task it starts.** It writes the task's brief, and
  nixie looks up memory by those words as the task's turn begins, without asking. The memory goes to
  the model you chose for the task, and activity shows the read. To stop it, deny `memory.context`
  for `tasks.run`.
- **A deny on a command's first words doesn't stop every way to run it.** The same program has other
  spellings, such as its full path. Deny the operation to stop every command.
- **A deny on a shared host blocks every site under it.** You see the rule's name, and can add an
  `except`.

## Builder decides

- The wording of issues and refusals, and internal names.
- Whether to keep the parsed rules between decisions. Each decision now parses them all. Measure
  first, and drop what you kept in the commit that changes a rule.

## Not built yet

- **The starter rules of features that the standard distribution doesn't have:**
  [mail](../features/mail.md), [places](../features/places.md), [the wallet](../features/wallet.md),
  [images](../features/images.md), [notifications](../features/notifications.md),
  [coding](../features/coding.md) and [wall screens](../features/wall-screens.md).
- **The lists of places and the offers on a card.** No feature fills `placeLists` or `cardOffers`,
  so no rule can use `@known`, `@blocked`, `@owner` or `@assistant`, and no card offers "Mark
  known".
- **The effects that need `alwaysAsk`, `neverStanding` or a tap for a locked secret.** No feature
  has one yet.
- **The rest of a task's card.** [Tasks](../features/tasks.md) passes only the task's tools, so its
  card shows no places, skills or accounts. It passes no earlier grant either, so a change that
  gives a task more opens no card.
- Two of v1's tests have no v2 test: a screen click on another host is left to ask, and a card
  offers to mark one place known and offers none for two places.

## Out of scope

- The pages for rules, how a card looks, and who keeps the lists of places.
- A price limit over a day, a week or a month, which v1 has for no payment.
- A charge for a paid tool. [Spending](../features/spending.md) records it and refuses nothing.
