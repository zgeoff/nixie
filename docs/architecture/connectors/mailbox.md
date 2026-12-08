# The assistant's mailbox

The assistant has an email address of its own, served by a mail host, and reads and sends mail there
as itself, never as the user. The log stores the mail that the source reads from the host and the
mail the assistant sends, and an incoming mail stays silent until a wake rule matches it. The
decision point checks each address a send goes to, and only a send it lets through queues an action.
Every word of an incoming mail comes from outside nixie and may lie, the sender's address included,
so a mail can wake the assistant and be read, but its claims grant nothing beyond a reply to the
sender of a mail that woke the turn.

```mermaid
flowchart LR
  host[mail host] -->|read| source[mail source]
  source -->|store, then deliver| core[trigger core]
  core -->|rule matches| wake[wake of the conversation or a task]
  tool[send or reply call] --> dp[decision point]
  dp -->|allowed or approved| queue[action queue]
  queue --> connector[send connector]
  connector -->|send under the host lock| host
```

The mail host is the outside service that holds the address's inbox and sends its mail: Fastmail in
a deployment, and an in-memory host in the test build. The in-memory host is the config's default,
and a release build refuses to start with it. A wake rule picks the mail that wakes the conversation
or a task. A send sets or renews a reply rule, a wake rule for the answers in its thread, unless the
call turns reply waking off.

[Triggers](../core/triggers.md) owns wake rules, their windows and the trigger core.
[The action queue](../core/actions.md) owns attempts and unknown outcomes, and
[the decision point](../policy/decision-point.md) owns how a destination is allowed. Mail in the
user's Gmail account goes through [the Google connector](./google.md).

## The mail host

The Fastmail adapter holds no token, because the server registers it with the
[credential store](./credentials.md). The adapter refuses a request to any origin outside Fastmail's
own, the URLs that the session's answer names included, and drops the token on a redirect to another
origin. The server refuses to start when the config points the session URL at another origin, so a
wrong setting fails at start and not on the first read. Keep both checks when you add a host or a
setting that moves the URL.

## Arriving mail

The mail source stores each new mail in a write transaction of its own, then delivers the arrivals
to the trigger core with the host's cursor. A crash between the two reads again from the old cursor,
and the store finds the mail by its host ID and writes no copy. A mail that left the inbox in
between stays stored and is never delivered, because the Fastmail adapter reads only the inbox.
Never advance the cursor before the mail it covers is stored.

With no saved cursor, the source starts at the host's current cursor and stores none of the mail the
host holds. From then on the trigger core keeps the cursor, so mail that arrives while the server is
down or the mailbox is off is read when the source starts again, unless it was moved or deleted
first: the Fastmail adapter reads only mail still in the inbox.

A wake rule matches mail that the host received from the rule's start until its expiry, whenever the
source delivers it. A rule starts when it is set, except that a reply rule starts at the send time,
and a rule that renews a live one keeps that rule's start. Set a rule before the event that sends
the mail, such as giving the address to a site that mails a code.

A mail joins the thread of the newest stored mail that its references name, sent mail included. An
answer whose references name no stored mail starts a new thread, and the reply rule misses it.

[Forgetting](../core/forgetting.md) a mail erases its text and keeps its row and thread. The trigger
core keeps its own erasable copy of the sender and subject, which
[the text of an arrival](../core/triggers.md#the-text-of-an-arrival) covers.

The read tool marks every field it takes from the mail as untrusted. It reads a mail's HTML in the
fetch sandbox that reads a web page, and replaces each link in the body that it tags with a link ID,
so the model opens that link through the fetch tool and its checks in
[outbound requests](./outbound-requests.md). A body link with no tag, and any link in the subject or
the attachment names, stays as text.

## Sending as the assistant

When an attempt's outcome is unknown, the connector asks the host for a sent mail with the
Message-ID it built from the action's ID and the configured address's domain, and records the send
it finds in place of sending again. Keep the Message-ID a function of those two, or a retry sends a
second mail that the check cannot find. The connector takes the send time from the first attempt
since the last refusal, so a retry after an unknown outcome keeps the send time.

The connector holds a lock on the host from the host's send until the sent mail's record and its
reply rule are written, and the source reads the host only under the same lock, so a reply that
comes back at once is read after the rule that should wake on it exists. When the host takes the
mail and then throws, the connector still asks the host under the lock, and writes the record when
the host finds the mail, before it rethrows. Only a lookup that fails or finds nothing, a failed
write, or a crash lets the source read an answer before a later check writes the rule. The lock
lives in the server's memory, so it holds only within one process.

The record of a sent mail and its reply rule are written in one transaction, keyed by the host's ID
for the mail, so the attempt and a later check write them once between them. When the mail a reply
answers was forgotten after the reply went out, the check still records the send in that mail's
thread, with no recipient, subject or references, because the recipient holds the mail whatever
nixie forgot.

A send attaches only files of the thread that made the call. The tool refuses a file of another
thread before the call is decided, and the connector reads the files again when the attempt runs,
because a forget may have taken one since.

## Who the assistant may write to

Each address of a send is a destination that the decision point checks. A reply goes to one address,
never to the thread's other recipients: the sender of the mail it answers, or the first recipient
when the assistant answers its own sent mail.

A reply's address is a reply target, which the decision point allows as a destination, only when the
arrival of the mail it answers is among the wakes that opened the turn making the call. A reply to a
mail that just arrived therefore needs no rule naming its sender, and a reply to a mail whose
arrival did not open the turn gets no such permission, because its sender is text the mail itself
claims. The From header can be forged, and a wake rule with no fields matches every mail in its time
range, so any well-formed sender address can become a reply target. The tool refuses a reply to a
sender address it cannot read as one. Every other check of the decision point still runs on the
reply, such as a deny rule or an ask rule.

When a call holds its stored decision inputs, the action queue decides each attempt again on the
destinations recorded with the call. The connector takes a send's recipients from the queued
arguments, and a reply's from the stored mail, so a forget of that mail makes the reply refuse. The
two agree because no approval can edit a mail of the assistant's mailbox, so a change that lets
anything edit a send's recipients after the call must resolve its destinations again.

## With the mailbox off

The mailbox is on when the config has a `mail` section, as
[decision 0057](../../decisions/0057-every-optional-feature-has-a-switch.md) records. With the
section left out, the server builds none of the mailbox's parts, and the trigger core accepts no
arrival for the mailbox. [Feature switches](../platform/feature-switches.md) covers how a switch
works across features.

What the mailbox wrote stays. The table of stored mail stays filled, because its projection of the
log runs whether or not the mailbox is on. Wake rules on the mailbox stay, and while the tools are
gone only the trigger core's cleanup of ended tasks ends one. A match the trigger core held for a
later wake stays held unless its task has ended, and
[the window and held matches](../core/triggers.md#the-window-and-held-matches) covers when it wakes
its target once the mailbox is on again.

When the action runner claims a queued send while the mailbox is off, the send fails as an unknown
tool. When it claims a send whose outcome was unknown, the send goes to the user, because no check
can reach the host. A send that waits for approval stays unclaimed until the user decides.
