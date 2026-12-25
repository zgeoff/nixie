# Actions

An action is one request to do an operation, judged by the rules and recorded. The user's page, the
assistant and a worker all ask in the same way, so one set of rules covers them. A caller can give
its request a key, and the same request under a key that the kernel still holds then acts only once.
The kernel also keeps what the caller was allowed to do, because an action can wait for days on the
user's answer and go on in another process.

A new request for an ordinary operation takes this path:

```mermaid
flowchart LR
  request --> check
  check --> rules
  rules -->|allow| prepare
  rules -->|ask| card[a card, then the user's answer]
  rules -->|deny| denied
  card --> prepare
  prepare --> again[the rules again]
  again -->|allow| apply
  again -->|ask| card
  again -->|deny| denied
  apply --> done[a result, or a send that waits]
```

An input that the operation doesn't take ends the request with no record. The operation's `check`
then refuses one that can't work, before the rules see it. `prepare` does the operation's work
outside the database, and `apply` writes to it. A card shows the user the action and waits. A send
is what an action asks of an outside service. A forget erases what the user names, and a stop ends
some work, such as a task.

[Features and operations](features.md) owns what an operation declares, and
[cards and answers](cards-and-answers.md) owns an action while its card waits. The design of
[sends](../design/core/sends.md) owns everything after an action leaves nixie, and the design of
[the rules](../design/core/rules.md) owns each ruling.

## The commit

`apply` writes in the same transaction that records the result and queues the send. When `apply`
refuses, throws or returns something its output doesn't allow, the kernel rolls back its writes,
drops its send and records how the action ended. A worker therefore never sends for an action whose
writes were lost.

When an action has a key and a `prepare`, its start and its first ruling commit together before
`prepare` begins. When the user approves an action that has a `prepare`, the ruling on the approval
commits with the claim. So activity shows the rule even when a stop or a crash cuts `prepare` off.
Any other action reaches the log only once `prepare` has ended or a stop of its work has cut it off,
and its start and its first ruling then commit together. When a forget during the action erases what
a ruling copied, the kernel logs the ruling with no reason and no places, because they would put the
forgotten words back in the log.

Keep an operation's `impact` cheap, because the kernel reads it at every check of an action. The
[agent design](../design/core/agent.md#words) has the measured cost of recording one action. The
first start of a release that changes the actions table also reads every action again, once, which
can make that start much longer than a plain one.

## Keys

The kernel finds a key by the operation and the text that the caller gave. A repeat gets the
action's outcome as it stands now, so it can hear more than the first request did, such as the
user's answer. The repeat fails when the result was forgotten or is secret. The action's record
holds a keyed digest of the input, and the kernel refuses a repeat whose digest differs.

A deny keeps the key, so a repeat returns the same deny. A caller can also give proof that the user
is present, such as a press of a passkey. The rules can mark a deny as one that better proof may
change, and the kernel then frees the key for a request that brings it. The event that ends the
action says that the key is free, and that part of the event is never sealed, so the kernel finds
the same keys when it rebuilds its tables from the log. An answer to a card frees its own key when
the rules deny it in the same way and nothing ran.

Once `prepare` has begun, no deny frees the key, because a free key would let the same request do
the work of `prepare` twice. The usual list of activity leaves out a deny that freed its key.

The rules judge the proof, and the kernel passes it on without reading what it means, for the reason
in [0066](../decisions/0066-presence-is-opaque-evidence.md).

## Secret fields

An operation can mark a field of its input or its result as secret. The record holds a fixed mark in
its place, and the digest leaves the field out. Code inside nixie that holds the root key could
otherwise find a short secret, such as a card's code, by trying every value.

The kernel therefore can't tell that only a secret changed, and treats a valid request like that as
a repeat while it holds the key. A caller that means a new action gives it a new key. The kernel
also has no value to go on with later. It fails an action with a secret input when the rules want to
ask the user, and nixie refuses to start with an operation that has both a secret field and a send.

## What the caller holds

An operation can ask whether its caller holds another operation, and on which things, with `mayUse`.
The answer says what the caller was given and never what the rules would decide, so `mayUse` can
narrow what an operation does and can't stand in for a ruling.

The kernel keeps the caller's operations and limits with an action that waits on a card or made a
send, so a restart doesn't change them, and neither does a later change to the thread that asked. An
operation that a release removed is held by nobody.

The kernel keeps the whole list of names with each such action, because the list is small. One name
stands for every tool of every connected server, so a server's tools don't lengthen the list. The
list was measured in the standard distribution with the MCP feature added and three servers of 40
tools each. As JSON, a card from the conversation kept 47 names in 784 bytes, and a send from the
user's own client kept 110 names in 1,918 bytes. The limits can grow with a server, because a task
that is given single tools keeps the name of each. A task that is given a whole server keeps one
name.

## Reads that record their own use

An operation whose impact says that it changes nothing may append only the kinds of event that it
names in `recordsUse`. The rules let reads through on that word, so any other event fails the action
and takes back what it wrote.

Such a read can also call another feature's port, such as one that records what a paid search costs.
The port names the kinds that it may append on a read's behalf, so neither feature has to know the
other's events.

## Hidden operations

A feature can hide an operation, such as a search of a mailbox before the user connects one. Hiding
only shortens the list that a model reads. The operation still answers a request by name, so its own
`check` has to refuse one that can't work. Whatever carries out a model's request finds the
operation by name, hidden or not, because a feature may hide it after the model read its list.

A caller can look up its action by key after the operation has gone. Only the actor that asked may
do so then, because nothing says any longer who may use the operation.

## Marked values

A schema can mark a field as holding a file, an ID or a time. Files, the agent and the model's tools
share one walk that finds the marked values of an input. It reports each value that a mark may
cover, and says whether the mark is sure. It is unsure when the branches of a choice that the parser
may take disagree. It also never tries a pattern, because a connected server's pattern may never
finish. Whoever acts on an unsure mark looks at the value too. A file in a value that a JSON Schema
can't show, such as a set, is found only by parsing.

An input type has to give the same value each time it parses an input. The kernel parses a waiting
action's input again when the user answers, and files parses it again to find each file. A type that
reads a clock would therefore give an action other than the one the user approved.

## What a result says it changed

A finished action that changed data can give its caller `changed`, the words of the input that the
operation counts as content. An assistant uses them to recall what bears on the change. The kernel
reads them from the input each time and keeps no copy in the action's own record. A thread that
receives a late result keeps a copy, and so does the record of a model's tool use. Each copy names
the action it came from, so a forget of the action takes every copy.

The kernel leaves `changed` out when the result, the summary or any line of the card is private, and
when it can no longer put the words together. The results of `kernel.answer` and `kernel.result`
never have it, because a line can turn private after the action ended.

## What arrives in the middle

| Arrives             | Before `prepare`                                                                                      | While `prepare` works                                                                   |
| ------------------- | ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| a forget            | The action ends as failed when the forget erases its cause.                                           | It ends as failed when the forget erases it or its cause, and `apply` never starts.     |
| a stop of the work  | A request whose cause has stopped returns `revoked`, and no action begins.                            | It ends as revoked, and `apply` never starts.                                           |
| a pause             | A pause can hold an approved action. Any other goes on, and its send waits unless declared otherwise. | It goes on, and its send waits unless declared otherwise.                               |
| a crash             | An action that was never recorded never happened.                                                     | A recorded one ends as failed, says that part may have happened, and isn't tried again. |
| a rule that changed | The new rule judges it.                                                                               | The new rule judges it before `apply`.                                                  |

A restored store may lack an action that ran after the copy was taken, so a repeat under its key may
do the same thing twice. A caller that can't tell whether such an action ran asks `mayReachOutside`,
and never repeats an operation that sends, prepares or sets `startsWork`.

After a stop, the kernel tells the `prepare` of an action that no card held to give up, and doesn't
wait for it. It lets the `prepare` of an approved action finish first. A stop never undoes a send
that has begun, and [sends](../design/core/sends.md) says what becomes of each. The design of
[starting](../design/core/starting.md) says what happens to actions when nixie itself stops.

Activity can list the open actions of some work, so a page can say what a stop would end. That list
shows an action in `prepare` only when the kernel recorded its start, which the kernel does for an
action with a key or an approval.

A feature can read which of the actions that its own subject caused have ended, such as those of a
script that it stops. It gets each operation and what became of it, and no word of what the action
returned, because those words belong to the operation's own feature.

## Ports before the start

A distribution builds its health checks and its secrets before the host that they read exists. The
kernel gives out its ports first and connects them when the host starts. A call in between throws,
because an empty answer would read as a nixie with nothing wrong.
