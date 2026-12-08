# The decision point

Before a tool call runs, nixie asks the decision point whether it may. The decision point answers
allow, ask, deny or gate, and returns which check decided and why, for the caller to act on. It
decides from the call and from the definitions snapshot the caller names, so every check of one call
reads the same rules, place trust levels and tool declarations. The checks settle outcomes strictest
first: every check that can deny runs before any check that can ask, and the asks from always-ask
effects, missing permissions and ask rules settle before any allow. A call that no check settles
asks the user, and a guarded decision point that throws or stalls denies the call, so no gap in the
checks lets a call through.

```mermaid
flowchart TD
  call[tool call] --> s12["1-2: known tool with effects, on the tool list, inside its connections"]
  s12 -->|no| deny[deny]
  s12 --> s3["3: blocked place, deny rule"]
  s3 -->|match| deny
  s3 --> s4["4: always-ask effect with no lift, or a call marked always ask"]
  s4 -->|asks| ask[ask]
  s4 --> s5["5: every destination has a permission, or the user asked"]
  s5 -->|no| ask
  s5 --> s6["6: ask rule, or a deny rule whose condition errored"]
  s6 -->|match| ask
  s6 --> s7["7: no required destination is missing, and every place allows or an allow rule does"]
  s7 -->|yes| allow[allow]
  s7 --> s8["8: memory write, or the user asked"]
  s8 -->|memory write| gate[gate]
  s8 -->|memory move of many items| s9
  s8 -->|the user asked, and no required destination is missing| allow
  s8 --> s9["9: nothing allowed it"]
  s9 --> ask
```

A decision stores the number of the stage where it settled, so a reader of the log can tell which
check settled the call, such as 3 for a blocked place or a deny rule. An effect is what a tool
declares it does, such as read, send or spend, and places and many rules match on effects. A
destination is where a call acts, such as an email address or a host, as the tool read it from the
call's input. A place is an entry that the user or nixie keeps for a destination, at a trust level:
blocked, known, read, act, or self for the user's own accounts. A lift is an allow rule's capped
exception that lets a spend pass stage 4 without asking. Gate hands a memory write to the memory
write check, which decides it. The definitions snapshot is the hashed set of rules, places and tool
declarations that a call runs under, which [definitions](../core/definitions.md) builds.

The decision point leaves rule matching, what an ask becomes, spending, the path around the decision
and memory writes to these docs:

- Rule matching, conditions, and the order among rules of one outcome are in
  [the user's rules](./rules.md).
- What an ask turns into, meaning the card, the action hash and the user's answer, is in
  [approvals](./approvals.md).
- Lifts, budgets, and the charge that can still stop an allowed call are in
  [spending](./spending.md).
- The path around the decision, meaning the checks before it, the call record and running an allowed
  call, is in [tool calls](../connectors/tool-calls.md).
- The memory write check, which decides a call answered with gate, and the memory proposal, are in
  [memory](../core/memory.md).

## Who asks for a decision

The tool runner asks once the tool has read what it needs to name the call's destinations and
amount, and writes the decision into the call record. A call can end before then, with a refusal or
with a result the tool prepared without a decision, and tool calls lists each path. The runner reads
a call's destinations, amount and preparation only for a tool on the caller's tool list and inside
the connections that list allows, so those reads reach no connection that stage 2 would deny. A
tool's input resolver runs earlier, before the runner checks connections, so a resolver that reads a
connection must check the caller's connection pins itself, as the Gmail draft resolver does.

After an allow, the tool runner still stops the call when the tool's form or declaration moved while
the decision was pending, when the task run has used its cap of calls to the tool, or when a budget
is reached, and [spending](./spending.md) owns the budget charge.

The action attempt check, the device refresh and the host log export ask about a call the model did
not make just now. They act on the verdict and write no decision into a call record:

- The attempt check decides an action again before each attempt, on its queued arguments, which an
  approval may have edited, under the snapshot in force at the attempt. It reuses the original
  call's destinations and recorded inputs, and the lift amount the call was charged. A deny stops
  the attempt. An ask holds it, unless the user approved the action and the ask's cause is not
  always-ask on an action approved as routine. A tool whose form or declaration moved gives that
  cause even with no always-ask effect. An action with no call record the log can read, because it
  has none, the record predates stored inputs, or a forget shredded its input, goes ahead unchecked.
  [Actions](../core/actions.md) owns the attempt.
- An action that a runner queued has no call of its own, so its attempt asks under its own tool,
  with the task as the caller, no task definition and no consent.
- The device refresh asks whether the hosts that a page declares are still allowed, for a page that
  an earlier call showed on a device, and treats anything but allow as no, because a refresh has no
  user to ask. It stops when the log can no longer read that call as a `device.region` call. Only
  the first fetch in the same process of a page that the showing call's decision covered skips the
  check, so after a restart every fetch is checked.
- The host log export asks as the user in a conversation, and only a deny from policy stops it,
  because the command is the user's own request. The export can still fail on its own.

The server hands out a decision point with no fault guard. Wrap each new caller's point in the
policy module's fault-safe wrapper, as every production caller does, because an unwrapped point that
throws fails the caller in place of denying the call. The wrapper denies at the last stage the point
entered before it threw or passed its deadline, so a stored decision shows where the fault was.

## What a call is decided on

The decision point reads the rules, the places' trust levels and the tool declarations from the
snapshot the call names, so a place the user blocked after the call started changes nothing for that
call. It reads each place's name, and the key of a personal place such as an address, when the call
is decided, so a forget of that key drops the place from the decisions of an older snapshot. A
personal place keeps the name the snapshot pinned, and a site or mail domain takes its current name.
It reads the addresses of the user's own accounts when the call is decided too: the snapshot keeps a
reference to each account, and an address stops resolving once its connection is disabled or its key
is gone. A decision that has already read an address keeps using it. A snapshot that the database
does not hold supplies no rules, places or declarations, so its calls meet no rules or places of the
user's, and take their effects from the declarations in code.

The effects a call is judged on are the effects its snapshot declares for the tool, or the
declaration in code when the snapshot holds none, joined with any effects the call itself adds. A
call can add an effect, such as a send that its input names, and never remove one. An effect
override in the definitions can remove an effect from a tool's declaration, an always-ask effect
included. The definitions repo is trusted for that, as
[decision 0016](../../decisions/0016-trust-the-definitions-repo.md) says.

## The order of the checks

A blocked place and a deny rule settle the call before any lift or always-ask effect, so a spend to
a blocked place is refused, never asked. The decision point reads allow rules before stage 7, to
find a lift at stage 4 or a destination's permission at stage 5, but an allow rule decides the call
only at stage 7.

The always-ask effects are spend, adding an origin to an account, widening a rule, raising a budget
and installing a package. A call with any of them asks at stage 4, whatever the allow rules say. The
one exception is a call whose only always-ask effect is spend, with a positive, finite amount: it
passes stage 4 when a matching allow rule holds a lift whose cap per action covers the amount, on
the call's budget when the call names one. A tool can mark a single call as always asked, or refuse
every lift for it, so a call that needs the user's fresh tap asks even under a lift.

A deny rule whose condition errors never refuses the call unseen. When the call reaches stage 6, the
errored deny asks ahead of every ask rule, so the user sees the call that the broken rule was meant
to stop. The decision lists every rule whose condition errored, whatever its outcome, and the tool
runner adds a notice of them to the model's result.

A call whose tool requires a destination, and which has none, is never allowed, so a tool that acts
where its destination says never acts on an empty one. Such a call still meets the deny and ask
checks of stages 1 to 6, and a memory write still goes to the gate.

A memory write that nothing settles by stage 7 goes to the memory write check with the outcome gate,
and stage 8 reads no consent for it, because the memory write check reads the user's messages
itself. Stage 5 may already have read consent for a destination with no permission, and a gate
decision drops that answer. A memory tool that moves many items in one call asks at stage 9 instead,
as an action proposal with one card for the whole call. An ask rule that decides the ask for any
other memory write, with no errored condition, makes that write a memory proposal in place of an
action proposal.

## Destinations and their permissions

A call with a destination that has no permission asks at stage 5, unless the user asked for the call
in their own words, so an allow rule allows only a call whose destinations all have a permission or
that the user asked for. Each destination takes the first permission that covers it, in this order:

1. a place that covers it, at any level but blocked;
2. a plain read of a destination that parses as a place and has no entry, for a call whose effects
   are only read and fetch;
3. the sender of a message nixie read, or the organizer of an event it read, when the connector
   marks it a reply target, which Gmail never does for a message in Spam or Trash;
4. a destination pattern of the task definition version that the task run started on;
5. a destination pattern of an allow rule that matches the whole call.

When several place entries cover a destination, a blocked entry wins, then the most specific entry,
then the higher trust level. A known place gives a destination its permission and allows nothing by
itself. The allow rule that gives a destination its permission need not be the one that decides the
call at stage 7. A task or allow-rule pattern with a wildcard never gives an email address its
permission, because only an exact address can act, and a whole domain only reads. Rule matching
itself still accepts a wildcard.

A place allows a call at stage 7, with no rule, when every destination has a place and every place
allows the call's effects. A read place allows only a call whose effects are all read or fetch. No
place at any level allows a spend, adding an origin to an account, or creating an account. A call
with no destination is never allowed by a place.

## The user's own words

The decision point lets a call the user asked for in their own words pass stage 5, and allows it at
stage 8 when nothing allowed it at stage 7, unless the call is a memory write or lacks a required
destination. An ask rule can still make such a call ask at stage 6.

The consent check reads the turn's message at any age, and the user's messages that a task message
linked up to a maximum age, and runs in two parts. The code check passes only when every destination
is covered by text the user typed: the destination word for word, a place the text names, such as a
domain that covers its subdomains, or a saved place whose name the user typed. Text the user pasted
or dropped in never counts, and a name that two places share names neither. When the code check
passes, a checker model reads the messages and the call and says whether the user asked for it. Only
a pass from both counts as consent.

The checker runs at most once per call, and any answer but yes counts as no. A checker that fails or
passes its deadline is recorded as unreachable, so a broken checker makes calls ask. When the code
check passed, the checker did not agree, and the call asks at stage 5 or 9, the decision marks the
ask a direct request: an ask that the user's own words should have settled.

## The stored decision

The tool runner stores the decision in the call record with the inputs a recheck needs, the consent
answer among them when the decision kept it. A tool can leave arguments out of the record, and a
forget makes the call's input and destinations unreadable, so a recheck works only from what the log
still holds. The attempt check and the device host check read these inputs back, and reuse the
recorded consent answer without asking the checker again, because the checker is a model and its
second answer can differ. The device host check passes the page's hosts as the destinations, with
the read effect, and leaves out the call's connection scope and the task definition's hash.

Keep a stored decision readable by the release before, for every outcome but gate. The log keeps the
first release's shape for the deciding rule and adds only optional keys, and a test parses a new ask
decision with the first release's schema, which has no gate outcome. A condition error stores the
rule, its revision and the error code, and never the name of the argument that was missing, which
could quote the call. Each of the user's own accounts is stored as a place reference with the same
ID, `self`, so a decision's place references never write an address into the log. The address can
still appear among the call's destinations, in the record's erasable fields.
