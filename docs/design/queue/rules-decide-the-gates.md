# Rules decide the gates

- **Status:** draft
- **Work items:**
  [review every gate against "the rules are the consent"](https://linear.app/zgeoff/issue/GEO-2974),
  built in the 5 pull requests that [Work split](#work-split) lists
- **Decision records:** [0059](../../decisions/0059-the-rules-are-the-consent.md),
  [0008](../../decisions/0008-memory-write-review.md)

Several gates make you, or the assistant, prove something before nixie acts: a model judges whether
you asked for a call, a destination needs a permission from a ladder you never wrote, a memory waits
for review unless a quote of your typed words backs it, a passkey tap guards vault writes that give
nixie nothing, and a package install always asks. This design removes each gate that
[0059](../../decisions/0059-the-rules-are-the-consent.md) gives no reason for. Your rules decide
every action and every destination, the places directory becomes a list of facts that rules name,
and nixie keeps outsiders out on its own: a memory names the events it came from, and code labels it
from those events.

## Shape

```mermaid
flowchart LR
  call[tool call] --> deny[deny rules, stage 3]
  deny -->|match| refuse[refuse]
  deny --> ask4[always-ask effects, stage 4]
  ask4 -->|"policy_widen, budget_raise, account_origin"| ask9[ask, stage 9]
  ask4 --> rules[ask and allow rules, stages 6 and 7]
  rules -->|ask rule| ask9
  rules -->|"no allow rule covers every destination"| ask9
  rules -->|allow| run[run or queue]
  dir[(places directory: names, known, self)] -->|"@known, @self"| rules
```

Stage 5, the destination ladder, is gone. So are stage 8, the consent checker, and the memory gate
that sat beside it.

## Contracts

### The decision point

```ts
// modules/policy
alwaysAskEffects; // Set { 'account_origin', 'policy_widen', 'budget_raise' }
// install_package leaves the set.

decide(call);
// → { outcome: 'ask', stage: 9, cause: 'no_rule' } when no allow rule covers the call
// → { outcome: 'allow', stage: 7, verdict } naming the allow rule that covered it
```

`DestinationPermission`, `pickDestinationPermissions`, the cause `outside_steering` and the
decision's `permissions` go. An allow rule covers a call's destinations, or the call asks.

### Rule destinations

```yaml
# a rules file in the definitions repo
block-evil:
  outcome: deny
  destinations: ['evil.example'] # also catches https://www.Evil.example:8443/x

allow-sends-within-limits:
  outcome: allow
  effects: [send]
  destinations: ['@known', '@self', '@task']
```

```ts
// modules/policy
isRuleDestinationMatch(denyRule, 'https://www.Evil.example:8443/x'); // → true for a deny of 'evil.example'
isRuleDestinationMatch(allowRule, 'sam@example.org'); // → true for an allow of '*'
isRuleDestinationMatch(knownRule, 'sam@example.org'); // → true when a directory entry marked known covers it
```

A rule's `destinations` hold patterns and 3 keywords:

| Keyword  | Covers a destination when                                                       |
| -------- | ------------------------------------------------------------------------------- |
| `@known` | a directory entry marked `known` covers it, by the place matcher                |
| `@self`  | a directory entry marked `self` covers it, by the place matcher                 |
| `@task`  | the definition of the task run that makes the call names it in its destinations |

A rule's outcome decides how its patterns match:

| Rule                           | A destination matches when                                         |
| ------------------------------ | ------------------------------------------------------------------ |
| deny or ask                    | the rule matcher of today or the place matcher matches it          |
| allow, other than a place rule | the rule matcher of today matches it                               |
| `place-read` and `place-act`   | the place matcher matches it, as the place entry covered it before |

### Starter rules

```yaml
# deploy/compose/definitions/rules/starter.yaml: the rules that change
allow-reads:
  outcome: allow
  effects: [read, fetch] # no destinations: a read goes anywhere a deny rule doesn't block

allow-service-writes:
  outcome: allow
  effects: [write]
  destinations: ['@known', '@self', '@task']

allow-sends-within-limits:
  outcome: allow
  effects: [send]
  destinations: ['@known', '@self', '@task'] # a send to anyone else asks, a reply included

allow-package-installs:
  outcome: allow
  tools: [device.add_package]
  destinations: ['*']

allow-memory-writes:
  outcome: allow
  effects: [memory_write]
```

Every other starter rule stays as it is.

### The places directory

```ts
// modules/policy: a directory entry holds facts, never a level
interface PlaceEntry {
  // …existing fields: placeID, shortID, key, name, origin
  mark: 'known' | 'self' | null; // replaces level; blocked, read and act move to rules
}

places.block({ place: 'P7' }); // adds the place to the place-blocked rule: a narrowing
places.trust({ place: 'P7', scope: 'act' }); // adds it to place-act, after a passkey tap: a widening
```

The place rules are 3 rules for sites and mail domains, which the repo export carries, and the same
3 with `-personal` for addresses, phone numbers and handles, which stay out of the export as the
directory keeps them out of `places.yaml` today:

| Rule            | Outcome | Destinations                          | Effects                                                         |
| --------------- | ------- | ------------------------------------- | --------------------------------------------------------------- |
| `place-blocked` | deny    | each blocked place                    | any                                                             |
| `place-read`    | allow   | each place trusted to read or to act  | `read`, `fetch`                                                 |
| `place-act`     | allow   | `@self` and each place trusted to act | every effect but `spend`, `account_origin` and `account_create` |

### Memory writes

```ts
// modules/memory
await memory.remember({
  text: 'Geoff flies to Lisbon on 3 March.',
  gist,
  topic,
  eventIDs: ['4182', '4190'], // 1 to 20 events that log.read({ record }) can open, in any thread
});
// → the result the tool returns today
//   or { status: 'error', code: 'UNKNOWN_EVENT', eventIDs: ['99999'] }

await memory.edit({ /* …existing fields */ text, eventIDs: ['4201'] });
// eventIDs is optional: the new version keeps the sources of the version it edits, and eventIDs
// adds the events of a fact the edit brings in, such as the sources of items an audit merges into it.
// quote and eventID leave both tools. A write from a photo keeps image, and its eventIDs name the
// photo's message too.
```

```ts
// modules/memory: a version's sources, set by code from each cited event at write time, and kept
// with the version, so a label survives a forget of its event
interface MemorySource {
  eventID: number;
  kind: 'owner_message' | 'assistant_message' | 'tool_result' | 'task_message'; // from the record's type, which a forget leaves
  tool: string | null; // the tool whose result it is, such as mail.read, a queued action's outcome included; null for a message
  task: string | null; // the task's short ID when the event sits in a task's thread
}
```

The line under each memory in a session, and the memory view, read from its sources, such as
`cites your message #4182`, `cites a mail.read result #4190` or `cites #4182, since forgotten`. The
memory view opens each cited event.

### The log

```ts
// modules/memory
log.read({ query: 'Lisbon' }); // the caller's own thread: the conversation's, or a task's
log.read({ thread: 'o40xsu3oui', query: 'invoice' }); // a task's thread, by its short ID
log.read({ thread: 'conversation' }); // the conversation's thread, from a task
log.read({ record: '96180' }); // one event, from any thread
log.read_image({ eventID: '96180', number: 1 }); // any thread
```

### Message spans

```ts
// libs/contract
sentSpanSchema.source; // 'typed' | 'pasted' | 'dropped'
// The client marks a span pasted or dropped from the browser's input type, and every other span typed.
// 'unknown' from an older client reads as typed.
```

## Constraints

### Policy

- A `device.add_package` call never asks because of its effect. It installs an exact version only,
  checks the tarball against the registry's integrity hash, and refuses a range, a tag or a hash
  mismatch.
- A deployment seeded before this change gets neither `allow-package-installs` nor
  `allow-memory-writes`. The upgrade's notice names both, and an install or a memory write that none
  of your rules allows asks at stage 9.
- A `*` pattern in an allow rule covers an email address, in a rule written before the upgrade too.
  The upgrade's notice lists each such rule that now covers addresses it didn't.
- The consent checker, its typed-words destination check and its records are gone.
- A decision recorded before the upgrade replays from its recorded outcome.
- A `places.acted` record and the notice of an act are gone. The decision record names the rule that
  allowed the call.

### Destinations

- No stage gives a destination permission. An allow rule covers a call only when each destination
  the call declares matches one of the rule's patterns or keywords, or the rule has no
  `destinations`.
- An allow rule with `destinations` covers a call that declares none, except a place rule, which
  covers only a call to the places it lists. A tool that declares `requiresDestination` and lands on
  no destination is never allowed, as today.
- A reply is a send. No tool marks a reply target, and a reply to a sender that no allow rule covers
  asks.
- `@task` covers nothing for a call made outside a task run, or by a task run whose definition names
  no destinations. A definition's `destinations` give no permission without a rule that names
  `@task`.
- A keyword in a deny or ask rule catches what it covers in an allow rule.
- A pattern starting with `@` other than the 3 keywords fails the rules file's check, with an error
  that names the keyword.
- When a deployment's in-force snapshot comes from before this change, the seed reads each allow
  rule that has no `destinations` and covers an effect other than `read` and `fetch` as if it held
  `['@known', '@self', '@task']` for a call with such an effect, and as written for a call that only
  reads or fetches, and warns with the rule's ID. The rolling export pull request writes those
  destinations into the repo's rules files. The seed stops reading old rules this way once every
  such rule in the repo names its destinations, so a rule you write after that means what it says.

### Places to rules

- The upgrade writes the place rules in the table above from each entry's level, as nixie's own rule
  changes. A call to a single place never gains an allow through a place rule that it lacked before,
  and the few that newly ask or refuse are the accepted risks below. The rolling export pull request
  carries the 3 site rules to the definitions repo.
- An entry at `known` or `self` keeps that mark, and an entry at `read` or `act` gets the mark
  `known`, so `@known` in the starter rules keeps covering it.
- When a rules file already holds a place rule's ID, the rules file's rule wins, and the seed warns.
- When a narrower entry sat at a lower level than a broader entry that covers it, such as `read` on
  `private.example.org` under `act` on `*.example.org`, the upgrade writes the narrower place into
  an ask rule `place-limits` (and `place-limits-personal`), whose effects are those the narrower
  level didn't allow. The narrower place then asks where it asked before.
- When `places.yaml` sets `trust: blocked`, `read` or `act`, the seed reads the entry into the
  matching place rule and warns that the trust belongs in a rules file. `trust: known` stays valid.
- Ordinary rule precedence decides between a place rule and every other rule, so a deny or an ask
  rule beats `place-act`.
- The place matcher reads a pattern through `parsePlacePattern` and matches through
  `isPlaceCovered`, and matches nothing for a pattern it can't read.
- A destination change narrows an allow rule only when the new destinations lie inside the old ones,
  and narrows a deny or an ask rule only when the old lie inside the new, each judged by what the
  matchers of that rule cover. Adding a keyword to an allow rule widens it. Any change the check
  can't prove counts as a widening.
- A deny rule whose only field is `destinations` blocks its hosts at the fetch hop gate and in
  browser and desktop captures, as a blocked place does today.
- Blocking a place, and `place.narrow`, narrow a place rule with no tap. Trusting a place to read or
  act, unblocking it, marking it known, an approval card's trust answer and an approved
  `place.propose` each widen through the passkey check of a widening, because `@known` in a rule
  turns a mark into authority.

### Passkey taps

A tap checks that you are the one at a device when you change something there. It asks nothing about
an action of nixie's, so the 3 cases in which core asks, under
[0059](../../decisions/0059-the-rules-are-the-consent.md), don't limit it.

- These take a passkey tap, through the 10-minute window as they do today: an approval of an
  always-ask proposal, a widened rule or budget, a place trusted, unblocked or marked known, turning
  a connection on, setting a model key, and forgetting an unlocked entry.
- These take a fresh tap, as today: revealing a secret, unlocking an entry, a new secret on a locked
  entry, forgetting a locked entry, setting up the lock key, and registering or revoking a passkey.
- Finishing the sign-in of a new connection takes the same tap as turning a connection on, because
  it makes a connection nixie can use.
- Moving an entry to another group takes the tap of a widening when an allow rule covers the new
  group and not the old one, because the move widens what nixie may do with the entry. Any other
  group move takes none.
- These take no tap: adding a password or a card, a new secret on an unlocked entry, adding or
  removing a group, setting the default group, turning a connection off, and blocking a place.

### Memory

- A memory write goes through the decision point like any other call, and the starter rule
  `allow-memory-writes` allows it. The memory gate, the checker, the quote and token checks, memory
  proposals and their duplicate check are gone.
- The rules that a self-note, a subject move or a photo write needs a rule that checks its argument
  are gone.
- An applied write keeps its notice and its undo.
- An ask rule that catches a memory write holds it as an ordinary action proposal.
- A memory proposal still open at the upgrade lapses, and the upgrade's notice lists each one.
- Each cited event must be one that `log.read` can open by ID with its text, so an event already
  forgotten or expired refuses with `UNKNOWN_EVENT`. An event forgotten after the write keeps its
  source, which then shows as forgotten.
- An edit and a restore keep the sources of the versions they copy. An edit's `eventIDs` add to
  those sources.
- Code sets each `MemorySource` from the cited event's record, and a tool argument never sets one.
- A version keeps its sources after a cited event is forgotten.
- A version written before this change keeps its quote and reads as it does today.
- A write whose text or labels hold an invisible format character refuses with an error that names
  the character.
- `memory.retire` takes no quote and no event.
- The `memory.remember` and `memory.edit` descriptions tell the assistant to cite the events a fact
  came from, so the memory can be checked later against where it came from.

### The log

- `log.read`, its search and `log.read_image` read the caller's own thread unless `thread` names
  another. A task names the conversation as `conversation`, and any caller names a task by its short
  ID.
- Opening one event by its ID, with `record` or with `log.read_image`, works from any thread, and
  the event keeps its source marking.
- A forget clears the forgotten content from every task session, since any task can read any thread.
- The `log` start option, its grant and the grant chain are gone. A definition file that still sets
  `log` loads, and the seed warns that the option does nothing.

### Message spans

- The client keeps marking pasted and dropped spans, and the server keeps wrapping them in
  `<pasted>` and `<dropped>` blocks for the model.
- The client's fallbacks to `unknown`, its multi-word rule and its Gboard rule are gone. Where the
  client can't map an edit to spans, the whole message is one `typed` span.

## Decisions

- **Rules decide installs.** A package install leaves the always-ask set. The tool checks the exact
  version and the integrity hash itself. [0059](../../decisions/0059-the-rules-are-the-consent.md)
- **A `*` pattern covers email addresses.** Who nixie may write to is your call, through a rule. The
  starter rules still ask before a send to a stranger.
- **Rules decide every destination.** Stage 5's permissions go: the place levels, a plain read, a
  reply target, a task's destinations and a rule's destinations as a separate grant. A blocked place
  becomes a deny rule, a trusted place an allow rule, and the directory holds facts that rules name.
- **Every connector behaves the same.** Outside content is always marked as outside, and every send,
  a reply or not, goes through your rules.
- **A tap guards only what a stolen session could take or turn against you:** reveals, adding a site
  to a saved password, widening, and passkey management.
- **Forgetting an unlocked entry keeps its tap,** because a forget destroys the entry's keys and
  can't be undone.
- **The 10-minute tap window stays** for widenings, model keys and new connections.
- **The consent checker goes.** [0059](../../decisions/0059-the-rules-are-the-consent.md)
- **A memory write your rules allow applies at once, with undo, and names its source events.** Code
  labels the memory from those events. [0008](../../decisions/0008-memory-write-review.md)
- **An edit keeps the sources of the memory it changes,** and a retire needs none.
- **The log grant goes.** Each log read defaults to the caller's thread and can name another, in
  both directions.
- **The memory tools' descriptions give the assistant the reason to cite,** and no code refuses a
  write for a weak citation.

## Designer's calls and assumptions

- **Directory facts reach rules as keywords.** `@known` and `@self` name the directory's marks, so a
  rule says in words who it covers, and the directory grants nothing on its own. The starter rules
  name them, so a send to a contact runs as it does today.
- **`@task` carries a task definition's destinations.** A definition's `destinations` list stays
  where you wrote it, and a rule decides what it allows. A rule per definition was turned down: each
  new definition would need a rule change, and a rule change from a definition is a widening that
  asks.
- **An allow rule with `destinations` covers a call that declares none.** `allow-service-writes`
  gains destinations and must keep covering a write with no destination. The builder checks each
  starter rule and the rule scenarios against this before building on it, and lists in the PR each
  rule whose coverage changes.
- **Old rules with no destinations read as `['@known', '@self', '@task']` until the repo names
  them.** A rule file in the repo outlives the upgrade, and reading it as written would let every
  send and write reach anyone. The seed's warning and the export pull request make the old meaning
  visible, and the reading stops once the repo states it.
- **Reads need no destinations.** A read changes nothing, and a deny rule still blocks a place.
  Reads of a destination the place matcher can't parse start to run.
- **`@self` is a rule destination keyword.** Your own addresses come and go with your connected
  accounts, so a rule can't list them.
- **Places map onto 6 fixed rules, not one rule per place.** A call that reaches 2 places trusted to
  act still finds one rule that covers both. One rule per place was turned down because such a call
  would start to ask.
- **Personal place rules stay out of the repo export.** The directory never writes an address, a
  phone number or a handle to `places.yaml`, and the rules keep that line.
- **An existing allow rule with `*@<domain>` starts to cover that domain's addresses.** That is what
  the pattern says, and you wrote or approved the rule.
- **Turning a connection on and setting a model key keep their tap.** A stolen session that connects
  an account, or swaps in its own model key, would send your conversations somewhere new. Turning a
  connection off takes nothing.
- **Forgetting a locked entry keeps its fresh tap.** You locked the entry so only your tap touches
  it, and a forget destroys its keys. Moving a locked entry to another group takes the same tap as
  moving any entry: none, unless the move widens.
- **Place rules for allow keep place matching, and other allow rules keep today's matcher.** The
  place matcher reads a URL pattern by its host, so an allow written for one path would start to
  cover the whole site. Deny and ask rules catch a destination that either matcher matches, which
  can only make them catch more.
- **Your whole message labels as yours, pasted spans included.** Text you paste is text you chose to
  give nixie. Content nixie fetches labels as a tool result.
- **An invisible format character refuses the write.** Stripping it would change your memory without
  telling you.
- **A memory write follows the decision point with no memory-only rules.** The subject and image
  rules existed to stop a write that the checker couldn't vouch for.
- **Assumes an event ID is unique across threads.** The `records` table keys every event by one
  `sequence`, which `0001-event-log-migration` declares as its primary key. Before building on it,
  the builder reads two events from different threads by ID. When either read fails, the builder
  stops and says why in the PR.

## Accepted risks

- **A reply to a sender you don't know asks,** where today it ran. It reaches you as an ask that
  names the sender. Mark the sender known, or write a rule that covers them, and the next reply
  runs.
- **A read or fetch of a destination the place matcher can't parse runs,** where today it asked. A
  read changes nothing, a fetch to any site you can name already runs, and a deny rule still blocks
  a place. It reaches you only through the record of the call.
- **A planted memory steers a choice inside your limits,** such as which shop nixie buys from. It
  reaches you. The memory view shows the memory and its sources, and you undo it.
- **The assistant cites the wrong event,** so a fact from an email reads as yours. It reaches you.
  The citation opens the event, and you undo the memory.
- **A stolen session adds an unlocked vault entry, or moves one to another group, without a tap.**
  An added entry hands nixie the attacker's own secret. A moved entry stays on the vault page, and
  you move it back.
- **A few calls ask or refuse after the upgrade where they ran before.** A call to a narrower place
  in `place-limits` asks even when another allow rule covers it, and so does a call to a place
  trusted to act that sits inside a `place-limits` place. A deny rule that the place matcher widens,
  such as one for `evil.example` meeting `https://www.Evil.example:8443`, refuses a call it let
  through. Each reaches you as an ask or a refusal that names the rule, and you answer it or edit
  the rule.
- **A call that reaches both a site and an address trusted to act, with an effect no starter rule
  covers, starts to ask,** because one place rule covers sites and another covers addresses. It
  reaches you as an ask, and an allow rule that names both ends it.
- **A rule you write with `*` lets nixie write to anyone.** It reaches the people nixie writes to
  and you, through the record of each send.

## Work split

Build these in order, one pull request each. Each leaves the code working.

1. **Policy:** the always-ask set, `*` for email addresses, the consent checker removed, and
   `allow-package-installs`.
2. **Destinations and places:** stage 5 removed, the 3 keywords, the destinations rule for allow
   rules, the reading of old rules and its export, the starter rules, rule destinations through the
   place matcher, the place rules and their upgrade, the directory marks, `places.yaml` trust, the
   place tools and page, the hop gate and captures, and `places.acted` removed.
3. **Passkey taps:** the tap lists in [Passkey taps](#passkey-taps).
4. **The log:** the `thread` argument, opening an event from any thread, and the log grant removed.
5. **Memory and spans:** `eventIDs` and sources, the memory gate and proposals removed,
   `allow-memory-writes`, the tool descriptions, and the span fallbacks removed. It needs pull
   request 4, so every citation opens, and it adds `allow-memory-writes` only here, because an allow
   rule skips the memory gate while the gate still exists.

The last pull request closes out this design, and also closes out the
[trusted places](trusted-places.md) design, whose directory this design replaces.

## Builder decides

- The wording on an ask card for a destination no rule covers.
- The labels each `MemorySource` kind shows, as long as each names its kind and its event.
- How the upgrade stores the place rules' effect lists, and how the seed records that old rules
  still read with the old meaning.
- Which architecture docs each pull request edits, and the test layout.

## Out of scope

- The notebook's tools, which take no quote.
- A task definition's `memory` option, which decides which memory tools a task holds.
- Rules for MCP servers, which the MCP proxy keeps in its own config.

## Open questions

None.
