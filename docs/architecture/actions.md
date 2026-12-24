# Actions

Everything nixie does is an action: one run of an operation, judged by the rules and recorded. An
action runs once under the key its caller gave it, so a page that sends a press twice, or a worker
that a crash cut off, gets the first result back in place of a second effect. The kernel keeps what
the caller was allowed to do beside the action, because an action can wait for days on a card and
then run in another process. Whatever arrives while an action is under way, such as a forget or a
stop, ends it in one known state.

```mermaid
flowchart LR
  request --> check
  check --> rules
  rules -->|allow| prepare
  rules -->|ask| card[a card, then the user's answer]
  card --> prepare
  prepare --> apply
  apply --> result
  rules -->|deny| denied["denied, and the key is spent"]
  rules -->|"deny that a tap can lift"| again["denied, and the key is free"]
```

A key is the name that a caller gives one request. A tap is the user's passkey, pressed for one
purpose. `prepare` works outside the database, and `apply` is the write that ends the action.

[Features and operations](features.md) owns what an operation declares, and
[cards and answers](cards-and-answers.md) owns an action while its card waits. The design of
[sends](../design/core/sends.md) owns everything after an action leaves nixie, and the design of
[the rules](../design/core/rules.md) owns each ruling.

## Keys

A key finds the action it named, and every other request under it gets that action's result. A
second request that arrives while the first runs waits for it. An action's record keeps a keyed
digest of its input, so a repeat under the same key with another input is refused.

A deny spends the key, with one exception. When a tap would let the same request through, the rules
say so, and the kernel records the deny and keeps no key for it. The page then sends the same
request again with the tap, and the kernel judges it anew. A second key for the second press would
make every lookup search for both. The event that settles the deny says in clear that the key is
free, so a table rebuilt from the log finds the same keys. An answer to a card frees its own key in
the same way.

Once a `prepare` has run, a deny in the commit keeps the key spent, whatever a tap could lift.
`prepare` may have done costly work, and a free key would run it twice.

Each refused press leaves a record, which activity leaves out as it leaves out a routine read. The
kernel keeps the evidence of a tap with the action and never reads it, for the reason in
[0066](../decisions/0066-presence-is-opaque-evidence.md).

## Secret fields

An operation can mark a field of its input or its result as secret, and the record then keeps a
fixed mark in its place. The digest leaves the field out too, because code inside nixie that holds
the root key could find a short secret, such as a card's code, by trying every value.

The kernel therefore can't tell that a secret changed. A repeat under the same key with another
secret gets the answer of the first try, and the new secret is kept nowhere, so a caller gives a
changed secret a new key.

## Who is asking

An operation can ask whether its caller holds another operation, and on which things, with `holds`.
A code run uses it to give a script the notes that whoever asked for the run may read. `holds` never
asks the rules, so an operation uses it to leave something out and never to allow something.

The kernel answers from the operations and limits that the caller had when it asked. It keeps them
with an action that waits on a card or made a send, so `apply` and each attempt of the send get the
same reply after a restart. Narrowing a thread later changes nothing for an action that already
waits, and the rules still judge that action when it runs. An operation that a release removed is
held by nobody.

## Reads that record their own use

A read may append only the kinds of event it names in `recordsUse`. Any other event fails it and
leaves nothing in the log, because the rules let reads through on the word that they change nothing.

A read can also write through another feature's port, such as a paid search that charges the user's
budget. The port names its own kinds, and the operation names only its own, so neither feature names
the other's events. The action stays a read to the rules and routine in activity.

## Hidden tools

A feature can hide an operation until it is of use, such as a search of a mailbox before the user
connects one. Hiding leaves the operation out of the list a model reads and refuses nothing, so the
operation still checks its own needs. A caller that runs what a model named looks the operation up
by name, hidden or not, because it may have been hidden since the model read its list.

A result stays readable after its operation is gone, whether a release removed it or a feature took
it away. Only the actor that asked can look the action up then, because nothing says any longer who
may use the operation. A secret result is never given back.

An "always allow" that nixie offers pins each argument of the action. An operation can loosen a pin
to the first words of a text or to any value. The kernel takes "any value" only beside a second
limit, a destination or an argument pinned by its first words. Without one, the user's one yes would
cover every later use of the operation.

## Marked values

A schema can mark a field, such as a file, an ID or a time, and one walk finds each marked value of
an input for files, the agent and the model's tools. The walk never leaves out a marked value, but
it can be unsure of one. When a choice has several branches, only the parser knows which it took,
and the walk never runs a pattern from a schema, because a connected server could send one that
never finishes. Whoever acts on an unsure mark looks at the value too: a text that names no file is
only a text.

An input type gives the same value each time it parses an input. The kernel parses a waiting
action's input again when the user answers, and files parses it again to find each file, so a type
that reads a clock or a counter would run something other than what the user approved.

## What a result says it changed

A result that changed data quotes the words that changed, so an assistant can recall what bears on
them. The kernel reads those words from the action's input each time it gives the result, and the
action's record holds no copy, so a forget of the input takes them everywhere. A late notice that a
thread took is the one copy, and a forget of the action erases it.

The words are left out when any line of the card is private, when the card can no longer be read and
when the operation is gone. An answer's own result leaves them out too, because a line can turn
private after the action ran.

## What arrives in the middle

| Arrives                | Before the rules allow it                                         | While `prepare` runs                                                        |
| ---------------------- | ----------------------------------------------------------------- | --------------------------------------------------------------------------- |
| a forget of the action | It ends as failed and keeps nothing.                              | It is cut off once and ends as failed.                                      |
| a stop of the work     | It ends as revoked.                                               | It ends as revoked, and `apply` never starts.                               |
| a pause                | An action inside nixie runs, and a send waits.                    | It goes on, and its send waits.                                             |
| a stop of nixie        | It isn't claimed.                                                 | It has the time that the stop gives, then ends as after a crash.            |
| a crash                | An action that didn't commit never happened, and its key is free. | It ends as failed, says that part of it may have run, and never runs again. |
| a rule that changed    | It is judged by the new rule.                                     | It is judged again in the commit.                                           |

A stop of the work cuts off the `prepare` of an action that no card held. The `prepare` of an
approved action runs to its end first.

An open action waits on a card, prepares, or has a send still to end. A stop of the work cancels a
send that is queued or waits for an answer, because it hasn't begun. A send that has begun ends by
itself, because nobody can take back what left nixie.

## Before the start and at the stop

A distribution builds its health checks and its secrets before the host that they read exists. The
kernel hands out its ports first and fills them when the host starts, so a call in between throws in
place of reading an empty store.

A stop of nixie has two signals. The first says that nixie is closing, and a worker then starts no
new piece of work. What is under way may still commit. The second comes when the time the stop gives
runs out, and aborts the rest, which the next start treats as cut by a crash.

## Public names

Every name the kernel exports is one that feature authors build on, so `bun run boundaries` refuses
a name that no product code uses, and an `export *`, which would add names that nobody chose. Two
names stay with no user: `allowAll`, the policy of a distribution that wants no consent, and
`AttemptContext`, for a feature that writes its attempt as a function of its own. A use in a test
counts for the names of `./test-utils` alone.
