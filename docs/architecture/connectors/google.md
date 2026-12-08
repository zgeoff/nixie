# Google

The Google connector gives the assistant the Gmail, Calendar and Drive of each Google account the
user connects, and polls Gmail for mail that a wake rule waits for. Each Google tool that only reads
runs in the turn. Each tool that changes the account runs as a queued action, and its attempt reads
the account again before it writes, so a write that would reach other people than the decision
checked stops first. Each write also carries the action's ID in a form that Google keeps, so a later
check can find the write when Google's answer was lost.

A connection is one Google account linked to nixie, named by a short ID such as `g1`. Every Gmail,
Calendar and Drive ID the assistant sees starts with that short ID and a dot, so the ID alone names
its account.

[Connections](connections.md) owns the OAuth consent, the scopes each tool needs, and revocation,
and holds a tool back from the tool list while no live connection has all its scopes.
[Actions](../core/actions.md) owns the queue, attempts and the check of an unknown outcome.
[The decision point](../policy/decision-point.md) decides each call, and
[triggers](../core/triggers.md) owns wake rules and what an arrival wakes.

## The connection a call names

Each Google tool names its connection before anything reads an account: from the prefix of each ID
the call passes, else the call's `connection` argument, else the only live Google connection. A call
that names items of 2 connections fails, and so does a call that names none while several are live.
The resolved input always holds `connection`, so a queued action's arguments name the account its
attempts and checks use.

When the caller is pinned to a set of connections that leaves out the named one, the call resolves
with no read of that account, and the decision point denies it. Keep it that way in a new tool: read
nothing of the account before the decision, because the read itself would reach an account the
caller may not use.

## Google switched off

The Google tools and the Gmail poll start only while the `google` feature is on. While it is off,
the action queue holds back every action whose tool name starts with `gmail.`, `calendar.` or
`drive.`, so an action queued before the switch stays pending, and the runner never fails it as an
unknown tool.

## What an attempt checks before it writes

The decision and the approval card see the account as it was at the call. Each attempt reads it
again, and ends without writing when the people a write would reach differ from the ones the
decision checked:

- A reply reads its message again, and a sent draft reads its draft again, and each compares the
  recipients. A sent draft also compares a digest of the draft, so an edit after the approval stops
  the send. A plain send needs no second read, because its recipients are its own arguments.
- Calendar has a tool without guests and a tool with guests for each create, change and cancel. The
  tool without guests asks Google to email no one and refuses an event that has a guest. Keep the 2
  tools apart, because one tool for both would let a change email guests that the user approved as a
  quiet edit.
- A change or cancel with guests, and a response, sends the etag of its read in `If-Match`, so
  Google refuses the write with 412 when the event changed since that read. A change or cancel then
  reads the event again, and ends the action when the guests differ from the checked ones. Every
  other 412 retries, and emails no one.
- Only the organizer changes an event: the account itself, or a secondary calendar that the account
  owns. An event that Google marks as organized by "self" on a calendar the account can only write
  is refused.
- A Drive change refuses a file that anyone shares or that sits in a shared drive, because new
  content there reaches each reader. Drive takes no precondition on an upload, so the attempt reads
  the file again right before the upload, and reads the upload's answer for a share that landed in
  between. Such an attempt ends refused, though the new content was written by then.

## How a write is found again

Every attempt and every check of one action builds the same mark from the action, never from the
attempt, so a check finds the write of any attempt:

- A send, a reply, a sent draft and a draft carry a Message-ID made from the action's ID at the
  account's domain.
- A Calendar create gives the event the action's ID as its event ID, so a retry that Google answers
  with 409 finds its own event.
- A Calendar or Drive create or change writes a hidden property keyed by the action's ID, whose
  value is the time the queue recorded the action. An item keeps only its 10 newest such markers, so
  a missing marker proves the write never landed only while the item holds fewer than 10.

A label change, a cancel and a response need no mark: each one's end state shows in the item, and
repeating it changes nothing.

## Settling an unknown outcome

A quota answer from Google, which is a 429 or a 403 whose structured reason is a rate limit, retries
after Google's wait. A 5xx answer or a network failure leaves the outcome unknown, because Google
may have done the write. Any other error answer refuses.

A check reads only, and answers found, not found or inconclusive. Found wins over every other
answer, and a failed read makes the answer inconclusive. When a check answers not found, the
action's settings decide the next step:

- A write that emails someone asks the user: each send and each Calendar tool with guests. A
  repeated email is worse than one question.
- A write that reaches no one else retries: a label change, a draft, each Calendar tool without
  guests, and each Drive write.
- The sends and the Calendar and Drive writes trust a not found only after a wait from the attempt's
  start, which gives Google time to show the write. The label and draft checks wait for nothing.
- A response's check never answers not found. A wake rule has no check at all, because setting a
  rule again replaces it, so only the user can say whether it stands.

A send that Gmail took is not done until its reply rule is written. When the rule write fails, the
attempt leaves the outcome unknown, and the check that finds the mail writes the rule. A check that
finds the mail and can't write the rule answers inconclusive, so the user is asked.

## The Gmail poll

The poll is a trigger source that reads new mail, one connection at a time, with read calls only. It
polls the connections that hold Gmail's scope and neither need a new consent nor are turned off. The
wake tools refuse a rule on any other connection, so no rule waits on mail that no poll reads.

The poll keeps a cursor with one entry per connection, and hands the whole cursor to the trigger
source with each poll's arrivals in one delivery. The cursor moves only when that delivery commits,
so a failed poll reads the same changes again, and the trigger source records each arrival once by
connection and message. The first poll of a connection only records Gmail's history position, so
mail that arrived before it never wakes anything. A mail labelled sent, draft, spam or trash is
never an arrival.

When Gmail no longer keeps the history since the cursor, the poll reads the history position before
it lists recent mail, so a mail arriving between the 2 reads lands in the list or after the cursor.

A reply can arrive before its send's reply rule exists, such as when the check of an unknown send
writes the rule late. The poll reads a connection's mail again from the start of each reply rule it
has not yet replayed, once, and records the rule in the cursor.
