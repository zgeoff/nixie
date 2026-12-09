# Rules decide the gates

- **Status:** draft
- **Work items:**
  [review every gate against "the rules are the consent"](https://linear.app/zgeoff/issue/GEO-2974),
  built in the 5 pull requests that [Work split](#work-split) lists
- **Decision records:** [0059](../../decisions/0059-the-rules-are-the-consent.md),
  [0008](../../decisions/0008-memory-write-review.md)

Several gates make you, or the assistant, prove something before nixie acts: a model judges whether
you asked for a call, a memory waits for review unless a quote of your typed words backs it, a
passkey tap guards vault writes that give nixie nothing, and a package install always asks. This
design removes each gate that [0059](../../decisions/0059-the-rules-are-the-consent.md) gives no
reason for. Your rules decide every action, places become a directory of facts that rules read, and
nixie keeps outsiders out on its own: a memory names the events it came from, and code labels it
from those events.

## Shape

```mermaid
flowchart LR
  call[tool call] --> deny[deny rules, stage 3]
  deny -->|match| refuse[refuse]
  deny --> ask4[always-ask effects, stage 4]
  ask4 -->|"policy_widen, budget_raise, account_origin"| ask9
  ask4 --> dest[destination permission, stage 5]
  dest --> rules[ask and allow rules, stages 6 and 7]
  rules -->|"no allow rule, or a destination with no permission"| ask9[ask, stage 9]
  rules -->|"allow, every destination permitted"| run[run or queue]
  dir[(places directory: names, known, self)] --> dest
  dir --> rules
```

Stage 8, the consent checker, is gone, and so is the memory gate that sat beside it.

## Contracts

### The decision point

```ts
// modules/policy
alwaysAskEffects; // Set { 'account_origin', 'policy_widen', 'budget_raise' }
// install_package leaves the set.

decide(call);
// → { outcome: 'ask', stage: 9, cause: 'no_rule', unpermitted: ['stranger@example.org'] }
//   when no allow rule covers the call, or one does and a destination has no permission.
//   unpermitted lists those destinations, so the card can name them.
```

```ts
// modules/policy: the permissions stage 5 gives a destination, first that holds
type DestinationPermission =
  | 'known' // a directory entry marked known or self covers it; it grants no authority
  | 'reading' // the call only reads or fetches
  | 'reply_target'
  | 'task'
  | 'rule'; // an allow rule's destinations cover it; a '*' pattern covers an email address too
// 'place' goes: no entry gives authority.
```

### Rule destinations

```yaml
# a rules file in the definitions repo
block-evil:
  outcome: deny
  destinations: ['evil.example'] # also catches https://www.Evil.example:8443/x

place-act:
  outcome: allow
  destinations: ['@self', 'docs.example.org'] # '@self' is every directory entry marked self
  effects: [read, fetch, send, write] # the upgrade lists every effect but spend, account_origin and account_create
```

```ts
// modules/policy
isRuleDestinationMatch(denyRule, 'https://www.Evil.example:8443/x'); // → true for a deny of 'evil.example'
isRuleDestinationMatch(allowRule, 'sam@example.org'); // → true for an allow of '*', and it grants permission
isRuleDestinationMatch(placeActRule, 'me@example.org'); // → true when an entry marked self covers it
```

A rule's outcome decides how its patterns match:

| Rule                           | A destination matches when                                         |
| ------------------------------ | ------------------------------------------------------------------ |
| deny or ask                    | the rule matcher of today or the place matcher matches it          |
| allow, other than a place rule | the rule matcher of today matches it                               |
| `place-read` and `place-act`   | the place matcher matches it, as the place entry covered it before |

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

await memory.edit({ /* …existing fields */ text, eventIDs: ['4201'] }); // eventIDs required when text changes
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
- The starter rules gain `allow-package-installs` (`tools: [device.add_package]`,
  `destinations: ['*']`) and `allow-memory-writes` (`effects: [memory_write]`). A deployment seeded
  before them gets neither: the upgrade's notice names both, and an install or a memory write that
  none of your rules allows asks at stage 9.
- Stage 5 never asks. A destination with no permission reaches stages 6 and 7, and when no allow
  rule covers it, stage 9 asks.
- A `*` pattern in an allow rule gives permission to an email address, in a rule written before the
  upgrade too. The upgrade's notice lists each such rule that now covers addresses it didn't.
- The consent checker, its typed-words destination check and its records are gone.
- A decision recorded before the upgrade replays from its recorded outcome.
- A `places.acted` record and the notice of an act are gone. The decision record names the rule that
  allowed the call.

### Places to rules

- The upgrade writes the place rules in the table above from each entry's level, as nixie's own rule
  changes. A call to a single place never gains an allow through a place rule that it lacked before,
  and the few that newly ask or refuse are the accepted risks below. The rolling export pull request
  carries the 3 site rules to the definitions repo.
- An entry at `known` or `self` keeps that mark, and an entry at `read` or `act` gets the mark
  `known`, so it keeps giving destination permission to a call that another rule allows.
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
  matchers of that rule cover. Any change the check can't prove counts as a widening.
- A deny rule whose only field is `destinations` blocks its hosts at the fetch hop gate and in
  browser and desktop captures, as a blocked place does today.
- Blocking a place, and `place.narrow`, narrow a place rule with no tap. Trusting a place to read or
  act, unblocking it, an approval card's trust answer and an approved `place.propose` widen one
  through the passkey check of a widening.

### Passkey taps

A tap checks that you are the one at a device when you change something there. It asks nothing about
an action of nixie's, so the 3 cases in which core asks, under
[0059](../../decisions/0059-the-rules-are-the-consent.md), don't limit it.

- These take a passkey tap, through the window where they do today: an approval of an always-ask
  proposal, a widened rule or budget, a place trusted, unblocked or marked known, turning a
  connection on, and setting a model key.
- These take a fresh tap, as today: revealing a secret, unlocking an entry, a new secret on a locked
  entry, forgetting a locked entry, setting up the lock key, and registering or revoking a passkey.
- Finishing the sign-in of a new connection takes the same tap as turning a connection on, because
  it makes a connection nixie can use.
- Moving an entry to another group takes the tap of a widening when an allow rule covers the new
  group and not the old one, because the move widens what nixie may do with the entry. Any other
  group move takes none.
- These take no tap: adding a password or a card, a new secret on an unlocked entry, adding or
  removing a group, setting the default group, turning a connection off, and blocking a place.
- Forgetting an unlocked entry keeps its tap until the owner settles the
  [open question](#open-questions).

### Memory

- A memory write goes through the decision point like any other call, and the starter rule
  `allow-memory-writes` (`effects: [memory_write]`) allows it. The memory gate, the checker, the
  quote and token checks, memory proposals and their duplicate check are gone.
- The rules that a self-note, a subject move or a photo write needs a rule that checks its argument
  are gone.
- An applied write keeps its notice and its undo.
- An ask rule that catches a memory write holds it as an ordinary action proposal.
- A memory proposal still open at the upgrade lapses, and the upgrade's notice lists each one.
- Each cited event must be one that `log.read` can open by ID with its text, so an event already
  forgotten or expired refuses with `UNKNOWN_EVENT`. An event forgotten after the write keeps its
  source, which then shows as forgotten.
- A label-only edit and a restore keep the sources of the version they copy.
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
- **Stage 5 never asks on its own.** A destination with no permission falls through to your rules.
- **Rules decide destinations.** A blocked place becomes a deny rule, a trusted place an allow rule,
  and the directory grants no authority. Its `known` and `self` marks give a destination permission
  only, as [Designer's calls](#designers-calls-and-assumptions) explains.
- **A tap guards only what a stolen session could take or turn against you:** reveals, adding a site
  to a saved password, widening, and passkey management.
- **The consent checker goes.** [0059](../../decisions/0059-the-rules-are-the-consent.md)
- **A memory write your rules allow applies at once, with undo, and names its source events.** Code
  labels the memory from those events. [0008](../../decisions/0008-memory-write-review.md)
- **The log grant goes.** Each log read defaults to the caller's thread and can name another.
- **The memory tools' descriptions give the assistant the reason to cite,** and no code refuses a
  write for a weak citation.

## Designer's calls and assumptions

- **`known` and `self` stay as marks that give destination permission, and grant no authority.** The
  starter rule `allow-sends-within-limits` names no destinations, so it relies on that permission to
  send only to people you know. Moving `known` into rules would turn every send to a contact into an
  ask on upgrade. A `@known` rule keyword was turned down for the same reason.
- **`@self` is a rule destination keyword.** Your own addresses come and go with your connected
  accounts, so a rule can't list them.
- **Places map onto 6 fixed rules, not one rule per place.** A call that reaches 2 places trusted to
  act still finds one rule that covers both. One rule per place was turned down because such a call
  would start to ask.
- **Personal place rules stay out of the repo export.** The directory never writes an address, a
  phone number or a handle to `places.yaml`, and the rules keep that line.
- **An existing allow rule with `*@<domain>` starts to give permission for that domain's
  addresses.** That is what the pattern says, and you wrote or approved the rule.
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
- **Stage 9 keeps the cause `no_rule`, and the decision lists the destinations with no permission.**
  The database allows a fixed set of causes, and the card names the destinations from that list.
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
- **A call that reaches both a site and an address trusted to act starts to ask,** because one place
  rule covers sites and another covers addresses. It reaches you as an ask, and an allow rule that
  names both ends it.
- **A rule you write with `*` lets nixie write to anyone.** It reaches the people nixie writes to
  and you, through the record of each send.

## Work split

Build these in order, one pull request each. Each leaves the code working.

1. **Policy:** the always-ask set, `*` for email addresses, stage 5's ask moved to stage 9, the
   consent checker removed, and `allow-package-installs`.
2. **Places to rules:** rule destinations through the place matcher, `@self`, the place rules and
   their upgrade, the directory marks, `places.yaml` trust, the place tools and page, the hop gate
   and captures, and `places.acted` removed.
3. **Passkey taps:** the tap lists in [Passkey taps](#passkey-taps).
4. **The log:** the `thread` argument, opening an event from any thread, and the log grant removed.
5. **Memory and spans:** `eventIDs` and sources, the memory gate and proposals removed,
   `allow-memory-writes`, the tool descriptions, and the span fallbacks removed. It needs pull
   request 4, so every citation opens, and it adds `allow-memory-writes` only here, because an allow
   rule skips the memory gate while the gate still exists.

The last pull request closes out this design, and also closes out the
[trusted places](trusted-places.md) design, whose directory this design replaces.

## Builder decides

- The cause names and wording on an ask card for a destination.
- The labels each `MemorySource` kind shows, as long as each names its kind and its event.
- How the upgrade stores the place rules' effect lists.
- Which architecture docs each pull request edits, and the test layout.

## Out of scope

- The notebook's tools, which take no quote.
- A task definition's `memory` option, which decides which memory tools a task holds.
- Rules for MCP servers, which the MCP proxy keeps in its own config.

## Open questions

- **For the owner: does forgetting an unlocked vault entry take a tap?** A forget destroys the
  entry's keys, and the vault page can show that no backup holds it, so a stolen session's forget
  may not be undone. The options are to keep the window tap on a forget, or to make a forget
  recoverable for a set time before the keys go. Until the owner decides, a forget keeps its tap.
- **For the owner: does a widening take a fresh tap each time?** Today one tap opens a 10-minute
  window, and a widening, a model key or a new connection in that window takes no tap of its own.
  Someone who picks up your signed-in browser inside the window can make a lasting change. The
  options are a fresh tap bound to each such change, which costs a tap per widening, or the window
  as it is. Until the owner decides, the window stays.
- **For the owner: does a task that can send keep away from your conversation?** With the log grant
  gone, an email can steer a mail task to read your conversation and reply to the email's sender,
  which a reply target permits, with something it read there. A sent reply can't be recalled. The
  options are to accept it, as the conversation itself can already do the same, or to keep a task's
  reads to its own thread unless its definition names the conversation. Until the owner decides,
  pull request 4 waits.
