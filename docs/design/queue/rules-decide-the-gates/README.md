# Rules decide the gates

- **Status:** draft
- **Work items:**
  [review every gate against "the rules are the consent"](https://linear.app/zgeoff/issue/GEO-2974),
  built in the 5 pull requests that [Work split](#work-split) lists
- **Decision records:** [0059](../../../decisions/0059-the-rules-are-the-consent.md),
  [0008](../../../decisions/0008-memory-write-review.md)

Several gates make you, or the assistant, prove something before nixie acts: a model judges whether
you asked for a call, a destination needs a permission from a ladder you never wrote, a memory waits
for review unless a quote of your typed words backs it, a passkey tap guards vault writes that give
nixie nothing, and a package install always asks. This design removes each gate that
[0059](../../../decisions/0059-the-rules-are-the-consent.md) gives no reason for. Your rules decide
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

## The parts

| Doc                                        | Part                                                                |
| ------------------------------------------ | ------------------------------------------------------------------- |
| [Policy](policy.md)                        | the always-ask set, `*` for email addresses, the consent checker    |
| [Destinations and places](destinations.md) | rule destinations, the keywords, the starter rules, places to rules |
| [Passkey taps](passkey-taps.md)            | which changes take a tap                                            |
| [The log](log.md)                          | reading another thread, and opening an event from any thread        |
| [Memory and spans](memory.md)              | memory writes that cite events, and message spans                   |

## Decisions

- **Every connector behaves the same.** Outside content is always marked as outside, and every send,
  a reply or not, goes through your rules.
- **Rules decide every destination.** Stage 5's permissions go: the place levels, a plain read, a
  reply target, a task's destinations and a rule's destinations as a separate grant. A blocked place
  becomes a deny rule, a trusted place an allow rule, and the directory holds facts that rules name.

## Work split

Build these in order, one pull request each. Each leaves the code working.

1. **Policy:** the always-ask set, `*` for email addresses, the consent checker removed, and
   `allow-package-installs`.
2. **Destinations and places:** stage 5 removed, the 3 keywords, the destinations rule for allow
   rules, the reading of old rules and its export, the starter rules, rule destinations through the
   place matcher, the place rules and their upgrade, the directory marks, `places.yaml` trust, the
   place tools and page, the hop gate and captures, and `places.acted` removed.
3. **Passkey taps:** the tap lists in [Passkey taps](passkey-taps.md).
4. **The log:** the `thread` argument, opening an event from any thread, and the log grant removed.
5. **Memory and spans:** `eventIDs` and sources, the memory gate and proposals removed,
   `allow-memory-writes`, the tool descriptions, and the span fallbacks removed. It needs pull
   request 4, so every citation opens, and it adds `allow-memory-writes` only here, because an allow
   rule skips the memory gate while the gate still exists.

The last pull request closes out this design, and also closes out the
[trusted places](../trusted-places.md) design, whose directory this design replaces.

## Builder decides

- Which architecture docs each pull request edits, and the test layout.

## Out of scope

- Rules for MCP servers, which the MCP proxy keeps in its own config.

## Open questions

None.
