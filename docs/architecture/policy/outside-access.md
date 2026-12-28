# Where work can go

When nixie sends mail, the recipient gets the message and the mail service gets the network request.
The user's rules can constrain both. A feature that can reach the mail service doesn't thereby have
permission to write to everyone it serves.

```mermaid
flowchart TD
    Send[Send attempt] -->|Destinations and contacts| Rules[Rules]
    Work[Background work] -->|One contact at a time| Rules
    Rules -->|Allowed contacts| Pass[Network pass for this work]
    Request[Request] --> Pass
    Pass -->|Origin matches| Resolve[Resolve the host]
    Resolve --> Check[Check the addresses]
    Check -->|Allowed| Connect[Connect to a checked address]
```

A destination names who or what the action affects. A contact names a site the server can reach,
including the protocol and port. The [rules](rules.md) judge the action. The pass limits the network
requests that can carry it out. A [secret](secrets.md) has its own limits even inside that network.
[Sandboxes](../platform/sandbox-network.md) reach the network through their own forwarded ports.

## What a place means

Marking a place known puts it on a list that rules can use. The mark alone grants nothing. Blocking
a place works through a list too. The starter rules include a deny for blocked places, so removing
that rule changes what a block does. An allow that names a bare host covers ordinary HTTPS on that
host. An ask or deny can catch other ports, protocols and subdomains too. Otherwise changing the
spelling of the route to a site could get around the restriction.

A redirect can reveal another site after a [send](sends.md) starts. The attempt can ask the policy
about that site. The earlier approval carries no weight in that check because the user hadn't seen
the site. Only an allow adds the new contacts to the attempt.

## From a name to a connection

The network adapter checks the pass before looking up a host. A request for an unlisted origin can't
even cause a name lookup. A pass expires with the work that received it, so a feature can't save one
for its next attempt.

A permitted name can resolve to an address outside the permitted network. The adapter checks the
addresses and connects to an address from that lookup. Resolving the name again to connect would let
a different answer undo the check.

## When there's nobody to answer

A mailbox poll has no action waiting for a decision. The kernel asks about each contact separately,
so one refusal doesn't disable unrelated sites. An ask keeps the worker away unless the same feature
can point to a completed action the user took or approved for that origin and address range. An
action allowed by rule alone can't stand in for that answer. A deny still wins.

The worker can reuse a ruling for a short time. After that, the next request needs a new ruling. A
socket can stay busy without another request, so the server checks it periodically and closes it if
permission lapses or the check fails.
