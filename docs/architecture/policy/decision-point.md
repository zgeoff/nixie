# The decision point

The decision point answers allow, ask or deny for each tool call before the call acts. A memory
write gets a fourth answer, `gate`, which hands the call to the memory gate. The decision point
decides from what the tool declares it does, the rules in force, who the call sends to, and whether
the user asked for it. The record of the call keeps the decision beside the snapshot hash of the
definitions in force, and a replay rebuilds the decision from that record. The one call that gets no
decision is a call to a listed tool whose input breaks the tool's input schema: the
[tool endpoint](../connectors/tool-calls.md#the-call-steps) checks the input first and rejects it,
so it never reaches the decision point. `modules/policy` owns the decision point and the effect
declarations. For how a call reaches it, read [Tool calls](../connectors/tool-calls.md). For what is
still to build, read the [decision point design](../../design/platform/policy/decision-point.md).

## The stages

The stages run in order, and the first that decides returns. Each call reads the rules in force, the
places of the directory and the tool declarations from the one snapshot it runs under.

| Stage          | Decides when                                                                                                                                                                                           | Outcome |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------- |
| 1. Registry    | The registry holds no declaration for the tool, or no effect                                                                                                                                           | Deny    |
| 2. Scope       | The tool is missing from the caller's tool list                                                                                                                                                        | Deny    |
| 3. Deny rules  | A deny rule matches, or a blocked place covers a destination                                                                                                                                           | Deny    |
| 4. Always ask  | The tool spends with no lift that covers it, widens the policy, raises a budget, installs a package or adds an origin to a vault entry. A call whose prepare step sets `canLift` to false gets no lift | Ask     |
| 5. Destination | A destination has no permission and no consent covers it                                                                                                                                               | Ask     |
| 6. Ask rules   | An ask rule matches                                                                                                                                                                                    | Ask     |
| 7. Allow rules | Every destination's place allows the call, or a rule matches                                                                                                                                           | Allow   |
| 8. Consent     | The user asked for the call in typed words, and the checker agrees                                                                                                                                     | Allow   |
|                | The call is a memory write that no earlier stage decided                                                                                                                                               | Gate    |
| 9. No rule     | Nothing else decided                                                                                                                                                                                   | Ask     |

A call that declares `memory_write` skips the checker of stage 8 and the ask of stage 9: it gets the
outcome `gate` at stage 8 (see [memory writes](#memory-writes)). `memory.retopic` declares
`memory_write` too and is the exception: it asks at stage 9.

The caller's tool list is the run's own: the task definition's list for a task run of a definition,
and the subset its caller passed for a worker. A tool that the registry knows but the run was not
given is therefore denied, even though the model can name it.

A rule's effects are the tool's declared effects, so the same tool gets the same answer under the
same rules unless a rule also names argument checks, a context, a source of content or a `cel`
condition. At stages 3, 6 and 7, a rule's condition evaluates only after its other fields match. A
condition that errors makes a deny rule ask with the cause `condition_error`, makes an ask rule
catch the call, and makes an allow rule cover nothing, as
[rule conditions](rule-conditions.md#evaluating-a-condition) describes. When several rules of one
outcome match, the first by rule ID decides, and the decision names the others.

## Memory writes

A call to a tool that declares `memory_write` never reaches the consent check at stage 8 or the "no
rule" ask at stage 9. When no rule decided it at stages 3 to 7, stage 8 gives the outcome `gate`,
with no rule and no cause. The memory gate then decides the write. The log stores `gate` as it
stores any outcome, so the record shows that no rule decided the write. The one exception is
`memory.retopic`: with no deciding rule it skips the memory gate and the checker, and asks at stage
9 with the cause `no_rule`, so the call waits as an action proposal. A call that moves into or out
of self ignores each allow rule that checks no `subject`, so it waits too.

Before the decision, the tool sets the call's sources and arguments, because the model's words and
the step's own sources would misstate them:

- The sources come from the quote that the content gate finds: `owner` for a quote in text the user
  typed in the thread's recent messages, outside any pasted span. A write with no quote, a quote in
  a pasted span, a photo, a self-note or a quote the gate cannot place takes `outside`. A write from
  a task run adds `task`. A memory write never takes `own_data`.
- `memory.edit` and `memory.retire` take `subject` from the item when the call leaves it out, and
  `memory.pin` takes it from the item, so a rule reads `subject` on all 4 tools. A pin takes the
  source `task` from a task run and no other source.

The tool runner passes the decision to the tool as a verdict: the allow rules that matched with
their checks, the ask rule, or `gate`. The tool trusts a rule verdict only when the declaration that
the decision point read holds `memory_write`. A snapshot declaration from before the release that
changed it still says `note`, and a call decided from it runs every check of the memory gate. A
snapshot from before `memory.pin` declared `memory_write` gives a pin no verdict, so the pin stays a
proposal.

## Destinations

The [directory](places.md) covers each destination with one entry, or with none. The directory holds
one entry for each site, mail domain, address, phone number or handle, with a level: `blocked`,
`known`, `read`, `act` or `self`. A blocked entry beats every other. Otherwise the most specific
entry wins, so an exact key beats a wildcard one. Places the user marked as known are entries at
`known`, and each address that is the user's (a connected Google account's own) is an entry at
`self`.

A blocked place denies the call at stage 3, even when a rule, a lift or the user's consent would
allow it. At stage 5 each destination gets the first permission that holds, and the decision records
it:

1. `place`: an entry covers the destination at `known`, `read`, `act` or `self`. An entry at `known`
   gives the destination its permission and nothing more. An entry at `read` also allows a call that
   only reads or fetches, at stage 7.
2. `reading`: the call only reads or fetches, and no entry covers the destination.
3. `reply_target`: the destination is the sender of the message the run answers.
4. `task`: the task definition whose task run makes the call names the destination.
5. `rule`: an allow rule that matches the call names the destination.

A pattern with a `*` never gives the `task` or `rule` permission to an email address, so a whole
domain such as `*@example.org` covers no recipient. Only an exact address holds that trust.

At stage 7 a call is allowed when every destination has an entry that allows the call's effects: a
place at `act` or `self` allows any effect except `spend`, `account_origin` and `account_create`,
and a place at `read` allows a call that only reads or fetches. `account_origin` adds an origin to a
[vault](../connectors/vault.md#signing-in) entry, and a wrong origin would hand the entry's password
to another site, so that call always reaches the user. `account_create` signs the assistant up for
an account, so no place allows it either, and only a rule can. A call with no destination never
passes this way. A tool can declare `requiresDestination`, as a click or typing on the desktop does.
When the window such a call lands on names no destination, neither a place nor a rule allows it. The
decision records the places that allowed it, and a call that an `act` place allowed with an acting
effect writes one `places.acted` record for each such place.

A destination with no permission asks at stage 5 unless consent covers it. A call reads the places
of its own snapshot with the level that snapshot holds, so a place removed since still covers a
replay of an earlier call. A forget of an address, phone number or handle takes its key away, and
the entry then covers nothing, in a replay too.

The decision keeps the call's effects as they stood after its tool's prepare step ran. Rules and
places judge the call by those effects, so neither treats a call whose prepare step adds `send` as a
read.

## Consent

Consent has two parts. The code check runs first and needs no model: every destination appears word
for word in text the user typed, lies inside a place that the user's typed text names, or lies
inside the one place whose name the user typed as a word of its own: "Sam" is no part of "Samson". A
pasted or dropped span never counts. The checker, a model that sees the call and the user's message,
then answers asserted, not asserted or unsure. A failure of the checker counts as unreachable.

- The turn's message counts with no age limit. A message the task passed on counts when the user
  typed it within `policy.consent.link_max_age` hours, 24 by default.
- The [memory gate's token check](../memory/writes.md#the-token-check) uses the same window to find
  the places the user typed. It reads no other message of the thread.
- The user's typed text names a place for each URL, email address, bare domain or phone number in
  it. `isPlaceCovered` compares the destination with the key that `parsePlacePattern` reads from
  each. A typed domain, or the host of a typed URL, names its subdomains, so `example.org` names
  `api.example.org`. A typed public suffix, such as `github.io`, names that exact name only. The
  secret scan keeps its own rule: a URL it lets through is a whole URL that the user typed.
- Stage 8 allows when the code check passes and the checker answers asserted.
- An ask at stage 5 or 9 where the code check passed and the checker did not agree carries the
  defect `direct_request` beside its cause. It is a defect to count, because the user asked and
  nixie asked again.
- The checker has its own timeout, shorter than the fault deadline below.

## Asks

An ask writes the `tool_called` record and a `policy.action_proposed` record in one transaction, and
the model reads "Waiting for approval as `<shortID>`" followed by one line that says why the call
waits. The model keeps working. An ask rule that catches a memory write writes no action proposal:
the write becomes a memory proposal, as [Approvals](approvals.md#memory_write) says. The exception
is `memory.retopic`, which waits as an action proposal. The decision point gives an ask the cause
`outside_steering`, `always_ask`, `ask_rule`, `no_rule` or `condition_error`. The last is a call
that asks because a deny rule's condition errored, as
[rule conditions](rule-conditions.md#evaluating-a-condition) describes. The record codecs also
accept `direct_request` and `repeat` as a cause, but the decision point never writes either as a
cause.

Answer an ask with `nixie proposals approve <shortID>` or `nixie proposals reject <shortID>`, or on
the page for actions. A task that asked hears the answer as `action.outcome`. Approving queues the
call once, and the call runs as [actions](../core/actions.md#approved-actions) describes. A proposal
lapses after a fixed time without an answer. For the row and the answer path, read
[Approvals](approvals.md). `contact.mark_known` is a tool that declares `policy_widen`, so it always
asks, and approving it marks the place as known.

The cause line names the rule that decided the ask, and the call's effects or destination:

| Cause              | The line says                                                                       |
| ------------------ | ----------------------------------------------------------------------------------- |
| `ask_rule`         | the ask rule's ID and the call's effects, and that an ask rule outranks allow       |
| `condition_error`  | the ID of the rule whose condition failed, and the call's effects                   |
| `always_ask`       | the effect that always asks, and that no allow rule lifts it                        |
| `outside_steering` | the destination that no place, task or allow rule covers                            |
| `no_rule`          | that no allow rule matched, and the call's effects                                  |
| a lift's budget    | that a lift allows the purchase but its budget stops it, and the budget's own words |

An ask rule that outranks a matching allow rule is named, because the strictest outcome wins: the
model sees the ask rule's ID and never the allow rule's. A rule's ID is the user's own text and
reaches the model as it is. A destination can come from a server or a page, so the line puts it in a
block marked untrusted. The effects come from the declaration in the snapshot that the decision
used, never from the tool's declaration in code. A memory write that an ask rule holds gets the same
line after the memory tool's own result. A call that waits behind a repeat of its own ask, a decline
or the action queue gets no cause line.

A call that asks again while its proposal is open, or while its approval is unused, writes no second
proposal. The model reads "Waiting for approval as `<shortID>`" with the open proposal's short ID,
or the status of the approved action.

A call for an action that the user declined earlier in the same task run gets that decline and asks
nothing, as [Approvals](approvals.md#one-lifecycle) says.

## Faults

The tool endpoint races the decision against a deadline and against a throw. Either denies the call,
records the fault and the stage that was running, and tells the model "Not allowed: nixie could not
decide on this call. Try again later."

## Replay

`replayDecision` in `modules/policy` rebuilds a decision from its `tool_called` record and the
snapshot the record names. The consent code check and the checker's answer come from the record, so
a replay never calls the model. A `canLift` of false comes from the record too, so a replay sets
aside the same lift. A record from before the full decision point holds no inputs and has no replay.

## Effects and declarations

Every tool declares its effects, such as read, fetch, write, send or spend, and the declaration
lives in nixie's registry. The declaration also names the arguments that hold a destination, an
amount or free text, and the source of content of each field of the tool's result, which the
[tool endpoint](../connectors/tool-calls.md#records) records with every result.

The `delete` effect covers a removal for good: a file or an account at an outside service, or a
record of nixie's own that [`forget.message`](../channels/api.md#the-forgetmessage-tool) erases. A
tool that declares it runs queued, as an action.

A definitions repository can change a tool's effects with a file in `effects/`, from format 4 on:

```yaml
mail.draft:
  add: [send]
  remove: [write]
```

An effect that joins a tool and an effect that leaves it both apply at the seed. An effect that
leaves widens the policy, because the tool can then pass a rule it did not before, but the seed
trusts the repo, as [rules in force](rules.md#rules-in-force) explains. The same holds for an effect
that a nixie release drops from a tool's declaration. A file that names an unknown tool or effect,
removes an effect the tool lacks, or adds one it already holds refuses the whole seed.

The declarations in force, with the overrides applied, are part of the policy that the snapshot hash
covers ([the definitions](../core/definitions.md#the-snapshot-hash)).

## The code rules

Code adds rules after the rules in the user's definitions. The queue check rule allows the log-only
connector's tool at stage 7, so the [queue check](../core/actions.md#the-queue-check) reaches the
action queue on every start. A test build adds a rule that allows the crash tests' send tool. The
bundler drops it from the release bundle.

With no rule of the user's in force and an empty directory, stages 3, 6 and 7 match only the code
rules. A call that no earlier stage decides and consent does not allow then asks at stage 9, except
a memory write other than `memory.retopic`, which gets `gate`. The start logs a warning.
