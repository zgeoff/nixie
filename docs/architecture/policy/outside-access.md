# Where work can go

When nixie sends mail, the recipient gets the message and the mail service gets the network request.
The user's rules can constrain both. Permission to contact the mail service doesn't let the
assistant write to everyone it serves.

```mermaid
flowchart TD
    Send[Send attempt] -->|Destinations and contacts| Rules[Rules]
    Work[Background work] -->|One contact at a time| Rules
    Rules -->|Allowed contacts| Pass[Network pass for this work]
    Request[Request] --> Pass
    Pass -->|Site matches| Resolve[Resolve the host]
    Resolve --> Check[Check the addresses]
    Check -->|Allowed| Connect[Connect to a checked address]
```

The recipient is the destination of the action. A contact is a site the server needs to reach to
carry it out. The [rules](rules.md) judge both. The server gives the work a temporary network pass
listing the contacts it can use. Each entry specifies the site, protocol and port. A
[secret](secrets.md) has its own limits even inside that network.
[Sandboxes](../platform/sandbox-network.md) reach the network through their own forwarded ports.

## What a place means

Marking a place known puts it on a list that rules can use. The mark alone grants nothing. Blocking
a place works through a list too. The starter rules forbid contact with blocked places, so removing
that rule changes what a block does. If the user allows a site by its host name alone, the
permission covers ordinary HTTPS on that host. A rule that asks or refuses can catch other ports,
protocols and subdomains too. Otherwise changing the spelling of the route to a site could get
around the restriction.

A redirect can reveal another site after a [send](sends.md) starts. The server checks the rules for
that site. The earlier approval carries no weight in that check because the user hadn't seen the
site. The server extends the pass only if the rules allow the new contacts.

## From a name to a connection

The server checks the pass before looking up a host. A request for an unlisted site can't even cause
a name lookup. A pass expires with the work that received it, so a feature can't save one for its
next attempt.

A public site name can point to a private network address. The server checks the addresses it gets
back and connects to one it checked. Resolving the name again to connect would let a different
answer undo the check.

## When there's nobody to answer

A mailbox poll has no action waiting for a decision. The server checks each contact separately, so
one refusal doesn't disable unrelated sites. If the rules require a question, the poll must wait
unless the same feature can point to a completed action the user took or approved for that site and
address range. Permission from a rule alone can't stand in for the user's answer. A rule that
forbids the contact still wins.

Background work can reuse a ruling for a short time. After that, the next request needs a new
ruling. An open connection can stay busy without another request, so the server checks it
periodically and closes it if permission lapses or the check fails.
