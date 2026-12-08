# Texts

The phone connector gives the assistant one number at a phone provider, Twilio, and runs only when
the config has a `phone` section. It receives the texts that arrive at that number, and sends texts
from it as actions on the action queue. It stores every text it takes from the provider, and a
stored text wakes the assistant only when a live wake rule matches it, so storing a text and waking
the assistant are separate steps.

[Triggers](../core/triggers.md) owns how an arrival reaches the assistant.
[Actions](../core/actions.md) owns the queue that sends a text and settles an unknown outcome.
[The decision point](../policy/decision-point.md) checks each send.

## Arrivals

```mermaid
flowchart LR
  provider[Provider's message list] -->|poll| source[Phone source]
  source -->|store| store[(Stored texts)]
  source -->|arrivals and cursor| triggers[Triggers]
  triggers -->|reread| store
  triggers -->|wake| assistant[Assistant]
```

nixie polls the provider for texts that arrive, so it needs no address the internet can reach. Each
poll stores every new text before it delivers the arrivals with the new cursor, so a crash between
the two never loses a stored text. The crash can still cost a wake. The next poll delivers again
only the texts the saved cursor has not passed, so a text the provider listed late, behind the
cursor, stays stored and wakes nothing. Only a text received in the last hour makes an arrival, so a
text that an outage held back for longer is stored and wakes nothing.

On its first start the source saves the newest receive time the provider lists, and the texts it
lists at that time. It never takes a text received before that time or one of those texts. It takes
a text that the provider lists later with that same time only while the cursor still holds that
time, so such a text listed after the cursor moves on is skipped.

Triggers writes an arrival for a text only when a live wake rule matches it. It rereads the stored
sender and body in the transaction that writes each wake, including a wake a rule held for later,
and a text whose forget has begun wakes nothing, so a forget that starts after the poll leaves no
copy in a wake.

The sender and body of a received text reach the assistant marked as untrusted, in the list tool's
results and in a wake. The text's ID and time are not marked, and a wake shows only the ID once the
text is forgotten.

## Sending a text

Sending a text is the one queued phone tool, and the policy checks the number as its destination.
The adapter returns refused only for a client error other than a rate limit, because every other
answer may follow a text that went out. A send the provider accepted claims the provider's message
ID, and an attempt of an action that holds a claim sends nothing again. A crash or a failed write
between the provider's answer and the claim leaves the outcome unknown, and the check tries to
settle it.

The check reads the provider's messages to the same number with the same body, from a minute before
the attempt began, because the two clocks can disagree. It claims a message only when exactly one of
them has no claim, that one is stamped at or after the attempt began, and no other begun and
unsettled send whose arguments nixie can still read has the same number and body. An unclaimed
message from the minute before the attempt therefore makes the check inconclusive. A claimed message
can still be queued at the provider, so a claim shows only that the provider holds the text. Every
other match is inconclusive and goes to the user, and the connector sends a not-found answer to the
user too, as [Actions](../core/actions.md#reconciling-an-unknown-outcome) explains. Read the claims
and the other open sends in the write transaction that writes the claim, so two sends never claim
one message.
