# Texts

The phone connector gives the assistant one number at a phone provider, Twilio, and runs only when
the config has a `phone` section. It receives the texts that arrive at that number, and sends texts
from it as actions on the action queue.

[Triggers](../core/triggers.md) owns how an arrival reaches the assistant.
[Actions](../core/actions.md) owns the queue that sends a text and settles an unknown outcome.
[The decision point](../policy/decision-point.md) checks each send.

## Arrivals

nixie polls the provider for texts that arrive, so it needs no address the internet can reach. It
stores each new text before it delivers the arrival, so a crash between the two delivers the text
again and never loses it. On its first start it takes no text the provider already held. Every field
of a received text reaches the assistant marked as untrusted.

## Sending a text

Sending a text is the one queued phone tool, and the policy checks the number as its destination.
The adapter returns refused only for a client error other than a rate limit, because every other
answer may follow a text that went out. A send the provider accepted claims the provider's message
ID, and an attempt of an action that holds a claim sends nothing again. The check claims a sent text
only when exactly one unclaimed text to the same number with the same body remains, stamped at or
after the attempt began, and no other begun and unsettled send has the same number and body. Every
other match is inconclusive, and a not-found answer goes to the user, because a duplicate text is
worse than a question.
