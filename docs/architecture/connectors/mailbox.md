# The assistant's mailbox

The assistant has an email address of its own, served by a mail host, and reads and sends mail there
as itself, never as the user. Mail that reaches the address is stored in the log, and stays silent
until a wake rule matches it. Each send queues an action, and the decision point checks each address
it goes to. The one idea the rest follows from: every word of a mail comes from outside nixie and
may lie, the sender's address included, so a mail can wake the assistant and be read, but its claims
grant nothing beyond a reply to the sender of a mail that woke the turn.

```mermaid
flowchart LR
  host[mail host] -->|read| source[mail source]
  source -->|store, then deliver| core[trigger core]
  core -->|rule matches| wake[wake of the conversation or a task]
  tool[send or reply call] --> dp[decision point]
  dp --> queue[action queue]
  queue --> connector[send connector]
  connector -->|send under the host lock| host
```

The mail host is the outside service that holds the address's inbox and sends its mail: Fastmail in
a deployment, and an in-memory host in the test build. A wake rule picks the mail that wakes the
conversation or a task, and a send sets a reply rule, a wake rule for the answers to it.

[Triggers](../core/triggers.md) owns wake rules, their windows and the trigger core.
[The action queue](../core/actions.md) owns attempts and unknown outcomes, and
[the decision point](../policy/decision-point.md) owns how a destination is allowed. Mail in the
user's Gmail account goes through a separate connector.

## The mail host

The Fastmail adapter holds no token: the server registers the token with the
[credential store](./credentials.md), which adds it to each request on Fastmail's own origins. The
server refuses to start when the config points the session URL at any other origin, because the
session's answer names the URLs the token goes to next. Keep that check when you add a host or a
setting that moves the URL.

The config schema defaults the host to the in-memory one, but a release build refuses to start with
it, so only the test build serves mail from memory.

## Arriving mail

The mail source reads the host every poll interval, and at once when the host pushes a hint. It
stores each new mail in a write transaction of its own, then delivers the arrivals to the trigger
core with the host's cursor. The order matters: a crash between the two delivers the arrival again
from the old cursor, and the store finds the mail by its host ID and writes no copy. Never advance
the cursor before the mail it covers is stored.

The first time the source starts, it stores none of the mail the host holds. From then on the
trigger core keeps the cursor, so mail that arrives while the server is down, or while the mailbox
is off, is read when the source starts again.

Every mail is stored, but only a mail that a wake rule matches wakes anyone. A rule never matches
mail that the host received before the rule was set, so set the rule before the event that sends the
mail, such as giving the address to a site that mails a code.

A mail joins the thread of the stored mail that its references name, sent mail included, so an
answer lands in the thread that a reply rule matches. The text of each mail is erasable, so
[forgetting](../core/forgetting.md) a mail leaves its row and thread but no words.

The read tool hands the model every field of a mail as untrusted content. It reads a mail's HTML in
the same fetch sandbox that reads a web page, and replaces each link with a link ID of the session,
so no link address reaches the model. The model opens a link only through the fetch tool, whose
checks [outbound requests](./outbound-requests.md) covers.

## Sending as the assistant

The send and reply tools queue an action. The connector builds the mail's Message-ID from the
action's ID and the assistant's domain, and takes the send time from the action's first attempt, so
a retry builds the same mail. When an attempt's outcome is unknown, the connector asks the host for
a sent mail with that Message-ID, and records the send it finds in place of sending again. Keep the
Message-ID and the send time a function of the action alone, or a retry sends a second mail that the
check cannot find.

The connector holds a lock on the host from the host's send until the sent mail's record and its
reply rule are written, and the source reads the host only under the same lock. A reply that comes
back at once is therefore read after the rule that should wake on it exists. When the host takes the
mail and then throws, the connector still asks the host and writes the record under the lock before
it rethrows. The lock lives in the server's memory, so it holds only between a source and a
connector in one process.

The record of a sent mail and its reply rule are written in one transaction, keyed by the host's ID
for the mail, so the attempt and a later check write them once between them. The reply rule wakes
the task that made the call, or the conversation. When the mail a reply answers was forgotten after
the reply went out, the check still records the send in that mail's thread, because the recipient
holds the mail whatever nixie forgot.

A send attaches only files of the thread that made the call. The tool refuses a file of another
thread before the call is decided, and the connector reads the files again when the attempt runs,
because a forget may have taken one since.

## Who the assistant may write to

Each address of a send is a destination that the decision point checks, and a reply has one
destination: the sender of the mail it answers, or the first recipient when the assistant answers
its own sent mail. A reply sends only to that one address, never to the other recipients of the
thread.

A reply's address counts as a reply target only when the arrival of the mail it answers woke the
turn that makes the call. A reply target covers that address for the call, so a reply to a mail that
just arrived needs no rule naming its sender. A reply to an older mail gets no such cover, because
its sender is text the mail itself claims. The From header can be forged, and a wake rule with no
fields matches every mail, so any sender can become a reply target this way. A blocked place still
denies the reply, because the decision point checks blocked places before any permission.

The action queue decides each attempt again on the destinations recorded with the call, while the
connector takes the recipients from the queued arguments. An approval can edit a mail's subject and
text at most, so the two agree. A change that lets anything edit a send's recipients after the call
must resolve its destinations again.

## With the mailbox off

The mailbox is on when the config has a `mail` section, as
[decision 0057](../../decisions/0057-every-optional-feature-has-a-switch.md) records. With the
section left out, the server builds no host, no source, no mail tools and no send connectors, and
the trigger core accepts no arrival for the assistant's mailbox.
[Feature switches](../platform/feature-switches.md) covers how a switch works across features.

What the mailbox wrote stays. The log keeps every mail record, and the table of stored mail stays
filled, because its projection runs whether or not the mailbox is on. Wake rules on the mailbox stay
in their table, and nothing can cancel them while the tools are gone. A match the trigger core held
for a later wake stays held, and wakes its target once the mailbox is on again.

A send queued before the switch fails as an unknown tool on its next attempt, and a send whose
outcome was unknown goes to the user, because no check can reach the host.
