# Passkey taps

- **Status:** draft
- **Part of:** [rules decide the gates](README.md), pull request 3
- **Decision records:** [0059](../../../decisions/0059-the-rules-are-the-consent.md)

A tap checks that you are the one at a device when you change something there. It asks nothing about
an action of nixie's, so the 3 cases in which core asks, under
[0059](../../../decisions/0059-the-rules-are-the-consent.md), don't limit it.

## Shape

```mermaid
flowchart LR
  change[a change on a device] --> kind{what it changes}
  kind -->|"widens, connects, or forgets an unlocked entry"| window[tap, or the 10-minute window]
  kind -->|"reveals, unlocks, a locked entry, passkeys"| fresh[fresh tap]
  kind -->|"adds, narrows, groups"| none[no tap]
```

## Constraints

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

## Decisions

- **A tap guards only what a stolen session could take or turn against you:** reveals, adding a site
  to a saved password, widening, and passkey management.
- **Forgetting an unlocked entry keeps its tap,** because a forget destroys the entry's keys and
  can't be undone.
- **The 10-minute tap window stays** for widenings, model keys and new connections.

## Designer's calls and assumptions

- **Turning a connection on and setting a model key keep their tap.** A stolen session that connects
  an account, or swaps in its own model key, would send your conversations somewhere new. Turning a
  connection off takes nothing.
- **Forgetting a locked entry keeps its fresh tap.** You locked the entry so only your tap touches
  it, and a forget destroys its keys. Moving a locked entry to another group takes the same tap as
  moving any entry: none, unless the move widens.

## Accepted risks

- **A stolen session adds an unlocked vault entry, or moves one to another group, without a tap.**
  An added entry hands nixie the attacker's own secret. A moved entry stays on the vault page, and
  you move it back.
- **A stolen session replaces the secret of an unlocked entry without a tap,** and nixie deletes the
  old secret. The attacker still can't read either one. You notice when a sign-in with the entry
  fails, and you reset the password at the site.

## Builder decides

Nothing beyond the [README's list](README.md#builder-decides).

## Out of scope

Nothing beyond the [README's list](README.md#out-of-scope).

## Open questions

None.
