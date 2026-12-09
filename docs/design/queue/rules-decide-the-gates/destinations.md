# Destinations and places

- **Status:** draft
- **Part of:** [rules decide the gates](README.md), pull request 2

Your rules decide every destination. A rule names destinations by pattern or by one of 3 keywords,
the places directory holds facts that the keywords read, and each place level moves into a rule.

## Shape

```mermaid
flowchart LR
  call[call and its destinations] --> rule[allow, ask or deny rule]
  pattern[patterns] --> rule
  dir[(places directory: known, self)] -->|"@known, @self"| rule
  def[task definition's destinations] -->|"@task"| rule
  rule --> outcome[outcome]
```

## Contracts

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

Every other starter rule stays as it is. Pull request 1 adds `allow-package-installs`, and pull
request 5 adds `allow-memory-writes`.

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

## Constraints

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

## Decisions

The [README's decisions](README.md#decisions) cover this part: rules decide every destination, and
every connector behaves the same.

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
- **Place rules for allow keep place matching, and other allow rules keep today's matcher.** The
  place matcher reads a URL pattern by its host, so an allow written for one path would start to
  cover the whole site. Deny and ask rules catch a destination that either matcher matches, which
  can only make them catch more.

## Accepted risks

- **A reply to a sender you don't know asks,** where today it ran. It reaches you as an ask that
  names the sender. Mark the sender known, or write a rule that covers them, and the next reply
  runs.
- **A read or fetch of a destination the place matcher can't parse runs,** where today it asked. A
  read changes nothing, a fetch to any site you can name already runs, and a deny rule still blocks
  a place. It reaches you only through the record of the call.
- **A few calls ask or refuse after the upgrade where they ran before.** A call to a narrower place
  in `place-limits` asks even when another allow rule covers it, and so does a call to a place
  trusted to act that sits inside a `place-limits` place. A deny rule that the place matcher widens,
  such as one for `evil.example` meeting `https://www.Evil.example:8443`, refuses a call it let
  through. Each reaches you as an ask or a refusal that names the rule, and you answer it or edit
  the rule.
- **A call that reaches both a site and an address trusted to act, with an effect no starter rule
  covers, starts to ask,** because one place rule covers sites and another covers addresses. It
  reaches you as an ask, and an allow rule that names both ends it.

## Builder decides

- The wording on an ask card for a destination no rule covers.
- How the upgrade stores the place rules' effect lists, and how the seed records that old rules
  still read with the old meaning.

## Out of scope

Nothing beyond the [README's list](README.md#out-of-scope).

## Open questions

None.
