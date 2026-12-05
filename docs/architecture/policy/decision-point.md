# The decision point

The decision point answers allow, ask or deny for each tool call before the call acts. A memory
write gets a fourth answer, `gate`, which hands the call to the memory gate. The decision point
decides from what the tool declares it does, the rules in force, who the call sends to, and whether
the user asked for it. The record of the call keeps the decision beside the snapshot hash of the
definitions in force, and a replay rebuilds the decision from that record. The one call that gets no
decision is a call to a listed tool whose input breaks the tool's input schema: the
[tool endpoint](../connectors/tool-calls.md#the-call-steps) checks the input first and rejects it,
so it never reaches the decision point. `modules/policy` owns the decision point and the effect
declarations. For how a call reaches it, read [Tool calls](../connectors/tool-calls.md).

These parts wait in Linear:

- auto-mode, which would answer some stage 5 and stage 9 asks:
  [the auto-mode spike](https://linear.app/zgeoff/issue/GEO-251), and
  [auto-mode on free-text replies](https://linear.app/zgeoff/issue/GEO-2709).
- [a taint label per task run](https://linear.app/zgeoff/issue/GEO-2708).
- [a job-creating call decided on the effects of its job's tools](https://linear.app/zgeoff/issue/GEO-2957).
- [the `repeat` defect, a list of prompt defects, and an undo for a narrowing](https://linear.app/zgeoff/issue/GEO-2958).

## The stages

The stages run in order, and the first that decides returns. Each stage that denies or asks on a
match, stages 1 to 6, runs before any stage that can allow, so an allow never skips a check. Stage 9
asks only for a call that no earlier stage decided. Each call reads the rules in force, the places
of the directory and the tool declarations from the one snapshot it runs under. For a tool that the
snapshot holds no declaration for, the decision point reads the declaration in code.

| Stage          | Decides when                                                                                                                                                                                                                          | Outcome |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| 1. Registry    | The tool has no declaration, or no effect once the call's prepare step has added its own                                                                                                                                              | Deny    |
| 2. Scope       | The tool, or the connection the call uses, is missing from the caller's tool list                                                                                                                                                     | Deny    |
| 3. Deny rules  | A deny rule matches, or a blocked place covers a destination                                                                                                                                                                          | Deny    |
| 4. Always ask  | The tool spends with no lift that covers it, widens the policy, raises a budget, installs a package or adds an origin to a vault entry, or the call needs a fresh tap. A call whose prepare step sets `canLift` to false gets no lift | Ask     |
| 5. Destination | A destination has no permission and no consent covers it                                                                                                                                                                              | Ask     |
| 6. Ask rules   | An ask rule matches, or a deny rule's condition errors                                                                                                                                                                                | Ask     |
| 7. Allow rules | Every destination's place allows the call, or a rule matches, and a call to a tool that requires a destination has one                                                                                                                | Allow   |
| 8. Consent     | The user asked for the call in typed words, the checker agrees, and a call to a tool that requires a destination has one                                                                                                              | Allow   |
|                | The call is a memory write, other than `memory.retopic`, that no earlier stage decided                                                                                                                                                | Gate    |
| 9. No rule     | Nothing else decided                                                                                                                                                                                                                  | Ask     |

A call that declares `memory_write` skips the checker of stage 8 and the ask of stage 9: it gets the
outcome `gate` at stage 8 (see [memory writes](#memory-writes)). `memory.retopic` declares
`memory_write` too and is the exception: it asks at stage 9.

The caller's tool list is the run's own: the task definition's list for a task run of a definition,
and the subset its caller passed for a worker. A tool that the registry knows but the run was not
given is therefore denied, even though the model can name it.

The tool list gives each connector tool the connections it may use, and stage 2 denies a call whose
connection is missing from them. For a connector tool that resolves its connection, the tool
endpoint resolves the call to one connection before stage 1, so a rule can check `connection`. Stage
2 also denies a call that defines a job whose tool list pins a connection outside the caller's own
pins for that tool.

A denied call returns a sentence to the model as the tool result, and no prompt reaches the user. A
deny rule's sentence names the rule's ID and revision and renders the rule, so the model can take
another path. Stages 1 and 2 and a blocked place return their own sentence. Before each attempt of a
queued action whose stored call nixie can still read, the action runs through the decision point
again, as [policy before each attempt](../core/actions.md#policy-before-each-attempt) describes.

A rule matches on the call's effects: the tool's declared effects, joined with any that its prepare
step adds for that call, as [effects and declarations](#effects-and-declarations) describes. A rule
can also check arguments, a context, a source of content or a `cel` condition, which
[rule conditions](rule-conditions.md#evaluating-a-condition) covers. When several rules of one
outcome match, the first by rule ID decides, and the decision names the others. At stage 6 a deny
rule whose condition errored outranks every ask rule, and the decision names the other rules of both
kinds.

## Memory writes

A call to a tool that declares `memory_write` never reaches the consent check at stage 8 or the "no
rule" ask at stage 9. When no rule decided it at stages 3 to 7, stage 8 gives the outcome `gate`,
with no rule and no cause. The memory gate then decides the write. The log stores `gate` as it
stores any outcome, so the record shows that no rule decided the write. The one exception is
`memory.retopic`: with no deciding rule it skips the memory gate and the checker, and asks at stage
9 with the cause `no_rule`, so the call waits as an action proposal. A call that moves into or out
of self ignores each allow rule that checks no `subject`, so it waits too.

Consent never lets a direct "remember that" skip the gate's checks, because they are the default for
a memory write.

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
3. `reply_target`: the tool marked the destination as the reply target of a message or event that
   nixie read, from its ID, never from text the model wrote. `mail.reply` marks it as it resolves
   the call's destinations, and the Gmail and Calendar tools in their prepare step. Each connector
   sets which sender or organizer counts, as [mailbox](../core/mailbox.md),
   [Gmail tools](../connectors/gmail-tools.md) and
   [Calendar and Drive tools](../connectors/calendar-drive-tools.md) describe.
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
pasted or dropped span never counts. When the code check passes on a message that counts, the
checker, a model, answers asserted, not asserted or unsure. It sees the user's message with each
span the user did not type marked by its source, and the call as its tool, effects, destinations and
arguments. It never sees a tool result. A failure of the checker counts as unreachable. With no
message that counts, or a failed code check, the checker never runs.

A call with no destination, such as turning on a light, passes the code check when a message counts,
and rests on the checker. A call to a tool that declares `requiresDestination` gets no consent when
it has no destination.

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
lapses when nobody answers before its lapse time. For the row and the answer path, read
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

## The decision record

The `tool_called` record of a call that reached the decision point holds its decision, in the shape
of `decisionSchema` in `modules/log`. A call that the tool endpoint refused earlier, such as at
input resolution or in its prepare step, has a record with no decision. The decision holds:

- the outcome and the stage, and the deciding rule's ID and revision, or none;
- for an ask, its cause, and a defect when it has one;
- the other rules of the deciding stage's verdict, which at stage 6 can hold a deny rule whose
  condition errored, and each condition that errored;
- the permission that covered each destination, or none, in the order of the call's destinations;
- the places that allowed the call at stage 7, and the lift that covered a spend;
- the consent code check, the checker's answer and the messages it read;
- for a fault, whether the decision threw or timed out;
- the inputs a replay needs, such as the tool list, the context, the connection scope, the sources
  and the effects that the prepare step added.

The destinations themselves sit in the record's erasable fields, so a forget can remove them. The
record's envelope carries the snapshot hash of the definitions in force, as
[the snapshot hash](../core/definitions.md#the-snapshot-hash) defines.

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

`effectNames` in `modules/policy` lists the effects, and rules match on them:

| Effect               | The tool                                                                                                            |
| -------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `read`               | Reads the user's data or nixie's own state                                                                          |
| `fetch`              | Reads outside content or calls an outside service, such as a web page, search results or a drawn image              |
| `note`               | Writes inside nixie, such as a note or a message to the user, or reads a file on the assistant's computer           |
| `memory_write`       | Creates, edits, retires or pins a memory item                                                                       |
| `write`              | Changes data that can be restored, in the user's outside service or in nixie, such as a mail wake rule              |
| `delete`             | Removes data for good, in an outside service or in nixie's own records                                              |
| `send`               | Reaches a person or service other than the user, such as a mail, or clicks anything but a plain link in the browser |
| `spend`              | Spends the user's money with a merchant                                                                             |
| `sign_in`            | Fills a vault entry's password into a site, or changes it there                                                     |
| `account_origin`     | Adds an origin to a vault entry                                                                                     |
| `account_create`     | Signs the assistant up for an account                                                                               |
| `schedule`           | Creates, changes or removes a job or a wake rule                                                                    |
| `code_run`           | Runs code in a fresh sandbox with no network and no grant                                                           |
| `computer_run`       | Runs a command in the assistant's computer                                                                          |
| `computer_take_back` | Takes the computer back while the user holds it                                                                     |
| `coding_start`       | Starts, joins or stops a coding session outside nixie, which nixie does not see call by call                        |
| `device`             | Acts on a physical device. Rules can name it, and no tool declares it                                               |
| `install_package`    | Downloads an npm package that a page in a device region can load                                                    |
| `policy_widen`       | Adds or loosens an allow rule, removes a deny or ask rule, adds a lift, or raises a place's trust                   |
| `policy_narrow`      | Removes or tightens an allow rule, adds a deny or ask rule, or lowers a place's trust                               |
| `budget_raise`       | Raises a budget. Rules can name it, and no tool declares it                                                         |
| `budget_lower`       | Lowers a budget. Rules can name it, and no tool declares it                                                         |
| `export`             | Writes decrypted personal data out of nixie to a place the user picks                                               |

A tool's declaration fixes its effects. A tool can register variants, each with its own declaration
and a rule name of its own: `task.start` starts the deployment's default runner and matches rules as
`task.start/<runner>`. A tool's prepare step can add effects to one call, as the browser's click
adds `send` unless it follows a plain link.

The registered tool sets whether it runs queued, as an action, or direct in the turn: a tool whose
declared effects include a queued effect, such as `delete`, runs queued. The browser's click
registers as queued and declares only its reading effects, so a click on a plain link runs queued
with `fetch` alone. An effect that a prepare step or an `effects/` override adds changes the
decision and never the execution mode: `image.draw` adds `send` for a photo input and still runs
direct.

The `delete` effect covers a removal for good: a file or an account at an outside service, or a
record of nixie's own that [`forget.message`](../channels/api.md#the-forgetmessage-tool) erases.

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

## The scripted scenarios

[`read-scenario-runner.test.ts`](../../../modules/policy/src/test-utils/read-scenario-runner.test.ts)
runs fixed calls, messages and answers through the decision point with the shipped starter rules,
and asserts each outcome line. A prompt that a scenario does not expect fails the test. The unit
lane runs it on every pull request, beside the day-grant and proposed-rule scenarios in
`modules/api/src/proposal/`.

## Change the decision point

- **Add a tool.** Write its effect declaration as
  [a tool definition](../connectors/tool-calls.md#a-tool-definition) describes. Stage 1 denies a
  tool with no effect declaration.
- **Add an effect.** Add it to `effectNames` and to the effects table above. Decide whether it joins
  `alwaysAskEffects`, whether it runs queued, and whether a place at `act` may allow it. Write each
  starter rule that must match it.
- **Add or change a starter rule.** Follow [rules](rules.md) for its format, its evaluation and the
  widening check. Then run the scripted scenarios.
- **Change the stages.** Keep each stage that denies or asks on a match before any stage that can
  allow, and keep one decision per call. Update the stage table and run the scripted scenarios.
