# Policy

- **Status:** draft
- **Part of:** [rules decide the gates](README.md), pull request 1
- **Decision records:** [0059](../../../decisions/0059-the-rules-are-the-consent.md)

A package install leaves the always-ask set, a `*` pattern covers email addresses, and the consent
checker goes.

## Shape

```mermaid
flowchart LR
  call[tool call] --> ask4[always-ask effects, stage 4]
  ask4 -->|"policy_widen, budget_raise, account_origin"| ask9[ask, stage 9]
  ask4 --> rules[ask and allow rules]
  rules -->|no allow rule| ask9
  rules -->|allow| run[run or queue]
```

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

## Constraints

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

## Decisions

- **Rules decide installs.** A package install leaves the always-ask set. The tool checks the exact
  version and the integrity hash itself.
  [0059](../../../decisions/0059-the-rules-are-the-consent.md)
- **A `*` pattern covers email addresses.** Who nixie may write to is your call, through a rule. The
  starter rules still ask before a send to a stranger.
- **The consent checker goes.** [0059](../../../decisions/0059-the-rules-are-the-consent.md)

## Designer's calls and assumptions

- **An existing allow rule with `*@<domain>` starts to cover that domain's addresses.** That is what
  the pattern says, and you wrote or approved the rule.

## Accepted risks

- **A rule you write with `*` lets nixie write to anyone.** It reaches the people nixie writes to
  and you, through the record of each send.

## Builder decides

Nothing beyond the [README's list](README.md#builder-decides).

## Out of scope

Nothing beyond the [README's list](README.md#out-of-scope).

## Open questions

None.
