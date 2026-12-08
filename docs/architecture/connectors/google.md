# Google

The Google connector gives the assistant the Gmail, Calendar and Drive of each Google account the
user connects, within the scopes the user granted, and polls Gmail for mail that a wake rule waits
for. A tool that only reads, and the wake cancel tool, run in the turn, and every other tool runs as
a queued action. When the people a write reaches depend on the account, the attempt reads the
account again first, and stops when that read shows other people than the decision checked. When
Google's answer is lost, a check looks for the write by its end state, or by a marker: a value the
write left so that a check can recognize it.

Each call except a wake cancel reaches one connection: a Google account linked to nixie, named by a
short ID such as `g1`. The ID of a message, thread, draft, event or file starts with that short ID
and a dot, so the ID names its account. A calendar ID, an attachment ID and the thread in a wake
rule carry no prefix.

[Connections](connections.md) owns consent, scopes, pins and revocation.
[Actions](../core/actions.md) owns the queue, retries and how an unknown outcome settles.
[The decision point](../policy/decision-point.md) decides each call that reaches it,
[feature switches](../platform/feature-switches.md) own what a switched-off feature holds, and
[triggers](../core/triggers.md) owns wake rules.

## The connection a call names

Every Google tool except wake cancel names its connection before anything reads an account. The
prefixes of the call's IDs and its `connection` argument must agree. A call that names none takes
the only live connection among its pins, the connections the task may use for the tool, and fails
when several are live. The resolved input of such a tool holds `connection`, so a queued action's
attempts and checks use the same account. The wake cancel tool takes only a rule ID, and searches
each live connection the pins allow.

When the pins leave out the named connection, the call resolves with no read of that account, and
the decision point denies it. Keep it that way in a new tool: a read before the decision would
itself reach an account the task may not use.

## Google switched off

While the `google` feature is off, the Google tools and the Gmail poll don't start, and the action
runner claims no Google action, neither an attempt nor a due check. Each such action waits for the
switch instead of failing as an unknown tool.

## What an attempt checks before it writes

The decision and the approval card see the account as it was at the call. A plain send and a
Calendar create skip a second read, because their own arguments name everyone they reach. Every
other write whose reach depends on the account reads it again, and ends without writing when the
people that read shows differ from the ones the decision checked:

- A reply compares its recipients, and whether the sender still counts as someone the user is
  answering, which a move to Spam or Trash takes away.
- A sent draft compares its recipients and a digest of the draft, so an edit made before that read
  stops the send. The attempt sends the content it checked, under the action's Message-ID.
- Calendar has a tool without guests and a tool with guests for each create, change and cancel. The
  tool without guests asks Google to email no one, and refuses an event that has a guest when it
  reads it. Its change and cancel send no etag, so a guest added after that read goes unseen, though
  Google still emails no one. Keep the 2 tools apart, because one tool for both would let a change
  email guests that the user approved as a quiet edit.
- A change or cancel with guests reaches each guest before the change, the removed ones included,
  and each added guest. It sends the etag, the version its read saw, in `If-Match`, so Google
  refuses the write with 412 when the event changed since. The attempt then ends the action when the
  guests differ, and retries otherwise, until the queue's retries run out. A response sends the etag
  too, and retries on 412, because Google sent nothing.
- Only the organizer changes or cancels an event: the account, or a secondary calendar it owns. A
  response checks instead that the account is still invited and the organizer is still the one the
  decision checked.
- A Drive change refuses a shared file, or one in a shared drive, because new content there reaches
  each reader. Drive takes no precondition on an upload, so an upload whose answer shows a new share
  ends refused, though the content was written. A check that finds the write's marker settles the
  action as done without looking at sharing.

## How a write is found again

Every attempt and check of one action builds the same marker from the action, so a check recognizes
the marker of any attempt:

- A send, a reply, a sent draft and a draft carry a Message-ID made from the action's ID.
- A Calendar create gives the event an ID made from the action's ID, so a retry that Google answers
  with 409 finds its own event. When that event can't be read, the outcome stays unknown.
- A Calendar or Drive create or change writes a hidden property keyed by the action's ID. An item
  keeps only a fixed number of the newest markers, so a delayed change can land with no marker, and
  a check of a full item then answers inconclusive. [Actions](../core/actions.md) says when a
  missing marker proves that a write never landed.

A label change, a cancel and a response carry no marker. Their check reads the item's end state,
which settles the action even when someone else made that state. A repeated response asks Google
again to notify the organizer.

## Settling an unknown outcome

A server error or a network failure on a write leaves the outcome unknown, because Google may have
done the write. A check never writes to Google. A check that finds no write, and could not read all
it needed, answers inconclusive, which asks the user. Each Google tool sets what a not found does:

- A send and each Calendar tool with guests ask the user, because a repeated email is worse than one
  question.
- A draft, each Calendar tool without guests and each Drive write retry, because none reaches anyone
  else.
- The sends and the Calendar and Drive writes trust a not found only after a longer wait than the
  queue's default, which gives Google time to show the write.
- The label and response checks never answer not found, so a change they can't confirm goes to the
  user. A wake set has no check, so the user settles it: setting a rule that matches a live one
  updates that rule in place, so finding the rule can't show whether this attempt wrote it.

A plain send or a reply that Gmail took is not done until nixie tries to write the reply rule it
asks for. A rule that has expired or has no task to wake is skipped, and the send settles without
it. A rule write that throws leaves the outcome unknown, and the check that finds the mail writes
the rule, or answers inconclusive when it can't.

## The Gmail poll

```mermaid
flowchart LR
  history[Gmail history] --> poll[poll of one connection]
  poll --> source[trigger source]
  source --> cursor[stored cursor]
```

The poll is a trigger source that reads new mail with read calls only, from each connection that
holds Gmail's scope and is neither turned off nor waiting for a new consent. The wake set tool
refuses a rule on any other connection when it resolves the call, but a queued wake set or a reply
rule can still land on a connection that stopped being polled since, and then waits on mail that no
poll reads.

The cursor is the poll's saved position: a Gmail history position per connection, and the reply
rules already replayed. Each poll hands its arrivals and the whole cursor to the trigger source,
which stores both in one transaction, so a poll that fails before that transaction commits reads the
same changes again. The trigger source records only an arrival that matches a live rule, once by
message, so an arrival read again wakes nothing twice. The first poll of a connection delivers no
arrivals and only records its history position. A mail labelled sent, draft, spam or trash is never
an arrival.

When Gmail no longer keeps the history since the cursor, the poll lists the mail since shortly
before its last committed poll. It reads the history position before it lists, so a mail arriving
between the 2 reads lands in the list or after the cursor.

A reply can arrive before its reply rule exists, such as when a check writes the rule late. While
some live reply rule has not been replayed, the poll lists the mail again from the earliest start
among those rules, or from shortly before its last committed poll when that is earlier, and the
cursor marks them all replayed when that delivery commits. A reply already recorded for another rule
is not recorded again, so a late reply rule never wakes on it.
