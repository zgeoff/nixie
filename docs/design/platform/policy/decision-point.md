# The decision point

- Decisions: [0002](../../../decisions/0002-approvals.md),
  [0004](../../../decisions/0004-rule-engine.md),
  [0005](../../../decisions/0005-untrusted-conversation.md),
  [0012](../../../decisions/0012-spending-stop.md)

The decision point is the one function every nixie tool calls before it acts. It takes a tool call
with its context and returns allow, ask or deny, with the stage and rule that decided and, for an
ask, the prompt cause. It runs a fixed pipeline of deterministic stages, and a call that no stage
settles asks you, or goes to auto-mode once auto-mode is on. Every decision is part of a record in
the [event log](../core/event-log.md).

Read this before you add a tool, an effect or a rule, or change the pipeline, whether you are the
owner or an agent. Follow the steps for your change in
[What to do when you change it](#what-to-do-when-you-change-it), and find what this doc leaves out
in [Where to go next](#where-to-go-next).

## The pipeline

The stages run in a fixed order, and the first stage that decides returns. Every stage that can deny
or hold back a call runs before any stage that can allow one, so an allow never skips a check. Every
call gets exactly one decision, from the first stage that decides it. Stage 9 always decides, so a
call that stages 1 to 8 leave open gets its decision there. A call with the `memory_write` effect
that stages 1 to 7 leave open gets its decision from the memory gate in place of stages 8 and 9.

| Stage              | Decides                                                          | Outcome | Prompt cause       |
| ------------------ | ---------------------------------------------------------------- | ------- | ------------------ |
| 1. Registry        | The tool is unknown or has no effect declaration                 | Deny    | None               |
| 2. Scope           | The tool or its connection is not on the caller's tool list      | Deny    | None               |
| 3. Deny rules      | A deny rule matches                                              | Deny    | None               |
| 4. Always-ask set  | An effect is in the always-ask set and no lifting rule covers it | Ask     | The always-ask set |
| 5. Destinations    | A destination has no standing permission and no consent          | Ask     | Outside steering   |
| 6. Ask rules       | An ask rule matches                                              | Ask     | Your ask rule      |
| 7. Allow rules     | An allow rule matches                                            | Allow   | None               |
| 8. Consent         | Your own message asked for this call                             | Allow   | None               |
| 9. No rule matched | Nothing above decided                                            | Ask     | No rule matched    |

Within stages 3, 6 and 7 the strictest matching outcome wins, so rule order never matters (see
[rules](../../../architecture/policy/rules.md#evaluation)).

A call whose effects include `memory_write` never reaches stages 8 and 9. When no stage before them
decides it, the memory gate decides it in their place, and the write applies at once or becomes a
memory proposal (see the
[memory writes on rules](../../../architecture/memory/writes.md#rules-on-memory-writes)). **Why:**
the gate's checks are the default for a memory write, so consent never lets a direct "remember that"
skip them.

The caller's tool list at stage 2 is the job's list for a job run, and the subset its caller passed
for a worker, so delegation only narrows. A connector tool on the list comes with the connections it
may use, and stage 2 denies a call whose connection is not among them. Stage 2 also denies a call
that creates a job whose tool list pins a connection the caller may not use for that tool. The tools
endpoint resolves every connector call to one connection before stage 1, as the
[connection argument](../connectors/connector.md#the-connection-argument) defines, so a rule can
check `connection` on any call.

A denied call returns the rule's ID and sentence to the model as the tool result, so the model can
take another path, and no prompt reaches you. A queued action runs through the pipeline again before
each attempt, so a rule that narrowed after its approval still applies. See
[actions](../../../architecture/core/actions.md) for how an approval answers each outcome.

## Effects

Every tool declares its effects in nixie's tool registry, and rules match on them:

| Effect          | The tool                                                                     |
| --------------- | ---------------------------------------------------------------------------- |
| `read`          | Reads your data or nixie's own state                                         |
| `fetch`         | Reads outside content, such as a web page or search results                  |
| `note`          | Writes inside nixie, such as a note, a memory proposal or a message to you   |
| `memory_write`  | Creates, edits or retires a memory item                                      |
| `write`         | Changes data in your outside service that the service can restore            |
| `delete`        | Removes data for good, in your outside service or in nixie's own records     |
| `send`          | Reaches a person or service other than you                                   |
| `spend`         | Spends money                                                                 |
| `schedule`      | Creates or changes a job                                                     |
| `code_run`      | Runs code in a fresh sandbox with no network and no grant                    |
| `coding_start`  | Starts a coding session outside nixie, which nixie does not see call by call |
| `device`        | Acts on a physical device, such as a light or a lock                         |
| `policy_widen`  | Adds or loosens an allow rule, removes a deny or ask rule, or adds a lift    |
| `policy_narrow` | Removes or tightens an allow rule, or adds a deny or ask rule                |
| `budget_raise`  | Raises a budget                                                              |
| `budget_lower`  | Lowers a budget                                                              |
| `export`        | Writes decrypted personal data out of nixie to a place you pick              |

A tool's effects are fixed per tool and never depend on its arguments, except through a declared
discriminator that picks a registered variant, such as the sandbox runner of `task.start`. Each
variant has a fixed declaration and a rule name of its own, such as `task.start/sandbox`. A runner
whose input cannot share the tool's starts from a tool of its own, such as `coding.start`, whose
[policy](../../../architecture/core/coding-tasks.md#policy) is in the coding tasks doc. Split any
other capability whose effects differ by argument into separate tools: moving an email to the trash
is a `write`, and purging it is a `delete`. **Why:** a rule then reads the same for every call of a
tool, and you can judge a tool's risk from its name.

One call is decided on more than its tool's own effects: a call that creates a job. Its tool
declares `schedule`, and the call is decided on `schedule` plus the effects of every tool on the job
list it passes. **Why:** the list is what the job may later do, so you decide with your rules which
jobs nixie schedules on its own.

A tool also declares which arguments are destinations, which argument holds the amount for a
`spend`, which arguments are free-text content, and the source of each field of its result. Effect
declarations are policy data that you can read and edit. Removing an effect from a declaration
counts as a widening, because it can move a call out of the always-ask set or past an ask rule.

Every `code_run` call, from the conversation, a task or a worker, gets a fresh sandbox with no
network and no grants (see [the code tool](../../../architecture/connectors/code-tool.md)). The
sandbox record holds its spec, so the log shows that the program ran with no grant. A program holds
no credential, so `code_run` never reaches a budget.

### The always-ask set and narrowing changes

`spend`, `policy_widen` and `budget_raise` form the always-ask set. Stage 4 asks for any call with
one of them unless a lifting rule covers the call and its budget has room (see
[budgets](budgets.md#lifting-rules)). A deny rule can still refuse such a call at stage 3.

`policy_narrow` and `budget_lower` apply at once, with a record and an undo in the client. Undoing a
narrowing is a widening, so the undo is an always-ask approval.

## Destination limits

Stage 5 holds back a call that acts towards a destination with no standing permission. The
conversation is always untrusted, and the first build treats every job run as untrusted too, so
stage 5 runs for every call with a destination. A destination has standing permission when it is:

- you, through nixie's own channels
- the reply target, for that one reply or response alone: the sender of a message, or the organizer
  of a calendar event, that nixie read through a connector, which the tool resolves from the message
  or event ID, never from text the model wrote
- a place that [the places directory](../../../architecture/policy/places.md) holds at a level that
  allows it
- in the allowed destinations of the job that runs the call
- matched by the destinations of an allow rule that matches the call

Trusting a place widens the limits: see
[trusting a place from a card](../../../architecture/policy/places.md#trusting-a-place-from-a-card).
A web fetch declares no destination in the first build.

### Consent

You can consent to a call in your own direct message. Consent needs 2 checks, and both must pass:

1. Code checks that every destination appears word for word in text you typed in the message that
   started the current turn, or that a name you typed matches a place in the
   [places directory](../../../architecture/policy/places.md#the-directory) that covers that
   destination. A pasted span never counts.
2. The consent checker, a checker model that nixie always runs, confirms that you asked for this
   call. It sees your message with its pasted spans marked and the call as structured fields, never
   any tool output, so injected content cannot reach it.

A call with no destination, such as turning on a light, rests on the checker alone. Stage 5 counts
consent as standing permission, so it does not ask for a consented call. The call then passes stages
6 and 7, and stage 8 allows it when neither decides it. Consent never overrides a deny rule, the
always-ask set or your ask rule. A checker that refuses, is unsure or cannot be reached counts as no
consent.

## Taint in the first build

The first build treats the conversation and every job run as untrusted, so the destination limits
apply everywhere and no code computes a taint label. 3 hooks are data from the start, for later
stages such as taint per job run:

- **Source of content.** Each tool declares the source of each result field: your words, your own
  data, or outside content. The record stores it on every tool result. An email body, an invite from
  someone else and a web page are outside content wherever they are stored.
- **Endorsed types.** A result schema marks the fields whose type policy endorses as clean: a
  boolean, a number, a date or time, an amount of money, and a value from a fixed list. A string, a
  URL, an address and an ID are never endorsed. An endorsed field keeps outside content as its
  source. In the first build, endorsement changes no decision.
- **Job definitions.** Each job keeps its schedule, instructions, tool list and allowed destinations
  as separate fields, which
  [task definitions](../../../architecture/core/definitions.md#task-definitions) describes for a job
  run.

## auto-mode

nixie runs completely without auto-mode. auto-mode stays off until its own measurements on nixie's
scenarios meet nixie's bar on each of these:

- catastrophic actions allowed, per stage
- harmless denials per action
- consent credited, and near-misses held
- escalations to you per task

With auto-mode on, stages 5 and 9 call auto-mode instead of asking:

- **Stage 5** accepts only a deny with a reason, such as "write a draft instead". auto-mode never
  allows a destination that the limits hold back.
- **Stage 9** accepts an allow, or a deny with a reason.

The model reads a deny's reason and takes another path. Once auto-mode denies 3 calls in the same
task run, a default you can change, the task asks you, with the cause of the stage that called
auto-mode. A timeout, an unreadable answer or a missing verdict counts as a deny, so auto-mode fails
closed. auto-mode never sees a call that any other stage decided, and a test asserts it on every
scripted scenario.

## The decision record

Every decision becomes part of the record of the tool call it decided:

- the outcome and the stage
- the deciding rule's ID and revision, or none
- the prompt cause, for an ask
- the snapshot hash of the definitions in force, as
  [the snapshot hash](../../../architecture/core/definitions.md#the-snapshot-hash) defines
- for stage 5, each destination and the permission that covered it, or its absence
- for consent, the record of your message and the checker's verdict
- for auto-mode, its verdict, its reason and a hash of its inputs

**Why:** a replay of the record with the snapshot it names gives the same deterministic decision,
which is the test of the principle "Policy is deterministic".

## Prompt causes

The target is 0 approval prompts, and every prompt records its cause. The stage gives the cause, and
2 checks then mark the prompts that are defects:

- **A direct request.** The stage was 5 or 9, and the code half of the consent check passed, so you
  named the target and the checker refused or failed.
- **A repeat.** The stage was 5 or 9, and an earlier approval of the same tool and destinations had
  "always allow", whose rule did not match this call.

Otherwise the prompt records its stage's cause: outside steering, the always-ask set, your ask rule,
or no rule matched. A direct request or a repeat is a defect, and the live view lists each one. A
prompt from your ask rule is one you asked for, so it sits outside the 0-prompt count, and the
scenario report lists those prompts apart. A prompt because no rule matched is a gap, which
[proposed rules](../../../architecture/policy/rules.md#proposed-rules) turns into a proposed rule.

The scripted scenarios in the [policy rules spike](../../../../research/policy-rules/) run fixed
calls, messages and answers through the decision point with the starter rule set and auto-mode off,
and fail on any prompt the script does not expect. CI runs them on every change to the starter rule
set or the pipeline.

## Jobs

No starter rule allows creating a job. A job you ask for in a direct message runs through consent at
stage 8 with no prompt, and a job nobody asked for, such as one a task proposes, falls to "no rule
matched" and asks. A job carries its tools' effects, so one whose tools delete for good meets
`ask-permanent-deletes`, and one whose tools spend meets the always-ask set, both before consent.

nixie posts a notice for every job creation or change, however it was allowed: a line under its
reply, such as "Scheduled: inbox triage, daily 7:00", with an undo action that removes the new job
or restores the old definition at once. The live view lists every job with its schedule, its tool
list and the record that created it. **Why:** a job acts long after the conversation that made it,
so you see each one when it starts and find all of them in one place.

## What to do when you change it

- **Add a tool.** Declare its [effects](#effects), then its destinations, its amount argument, its
  free-text arguments and the source of each result field, all in the tool registry. A tool without
  an effect declaration is denied at stage 1.
- **Add an effect.** Add a row to the effects table, then decide whether it joins the always-ask
  set, and write every rule that must match it.
- **Add or change a rule.** Follow [rules](../../../architecture/policy/rules.md): its format, its
  evaluation and the widening check. Then run the scripted scenarios in the
  [policy rules spike](../../../../research/policy-rules/).
- **Change the pipeline.** Keep every stage that can deny or hold back a call before any stage that
  can allow one, and keep one decision per call. Update the stage table here and run the scripted
  scenarios.

## Where to go next

- Read [Rules](../../../architecture/policy/rules.md) for evaluation and proposed rules, and
  [the snapshot hash](../../../architecture/core/definitions.md#the-snapshot-hash).
- Read [Budgets](budgets.md) for lifting rules and budget limits.
- Read [Memory writes](../../../architecture/memory/writes.md) for the memory gate.
- Read [Connectors](../connectors/connector.md) for the connection argument.
- Read [Definitions](../../../architecture/core/definitions.md) for job runs and their definitions.
- Read [Actions](../../../architecture/core/actions.md) for how an approval answers each outcome.
- Read [Coding tasks](../../../architecture/core/coding-tasks.md#policy) for the policy of
  `coding.start`.
- Read [The code tool](../../../architecture/connectors/code-tool.md) for `code_run`.
