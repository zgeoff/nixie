# What the Friday and calendar experiments established

A single assistant can keep working under different limits with one inbox per assignment. With one
actor per agent, we kept a permanent approval limited to the original agent and task without editing
the rule.

## Setup

Use an isolated worktree of nixie at `1cf64571950993e620b005c0471d00381b207f16` with Bun 1.5.0 and
the locked dependencies installed. The [patch](proof.patch) is an experiment against that revision.
It changes the test fixtures and adds a temporary host lookup. Keep it out of a running
installation. [Run both experiments](README.md#run-it) from that worktree.

The tests use the kernel test host, a real SQLite store, manual workers and a scripted assistant. A
host restart reopens the same store with fresh features. The calendar experiment also simulates a
crash. Neither kills an operating system process.

The two named files passed 161 tests, including 23 new cases. With the host, capability, rules,
action counting and record reading regression tests, 420 tests passed in seven files. The patched
checkout also passed typechecking and lint on the seven changed files.

## Friday

The trip view in the fixture records references to messages. It records the selected inbox before
delivering new posts. A calendar question accepted before a switch still reached the original chat,
even though the worker read it after the switch. The reviewer received just the supplied arithmetic
question. Its attempt to use the calendar failed.

The fixture uses existing test operations. One records an event and stands in for the approved fare
check. The other stands in for calendar access. The model answers are fixed. The test drives the
firing directly and delivers the same wake twice.

| Case                                 | Approved operation completed | Reports in the final trip view | What the case establishes                                                                     |
| ------------------------------------ | ---------------------------- | ------------------------------ | --------------------------------------------------------------------------------------------- |
| Approve after restarting             | Once                         | One                            | Replaying the answer and publication did not duplicate the action or report.                  |
| Cancel before answering              | Never                        | None                           | Stopping the check withdrew its question. A stale answer could not restart it.                |
| Simulate closure with a routing flag | Once                         | None                           | A local receipt prevented publication on retry. This does not test the choice of destination. |
| Forget the report                    | Once                         | None                           | A receipt can prevent republication without restoring the forgotten words.                    |

In each case the usual chat resumed with its earlier calendar result. Neither chat nor review
received the check's private tool output. Rebuilding the projections twice preserved the visible
history and action count.

## Calendar

Both agents could request the same operation. The user saved the offered permanent rule for the
original assistant. The reviewer registered after that grant. A trusted lookup resolved the new
actor from replayed events, without adding a role to the installation. Retiring the actor stopped
its cause, withdrew its pending card and prevented fresh capabilities after restart.

In the table, **allow** means the read returned directly. **Ask** means nixie opened a question. The
last two rows start with a rule limited to the weekly task. The others start with an actor-only
rule.

| Representation after restart                                     | Usual, weekly | Usual, elsewhere | Reviewer, weekly | Reviewer, elsewhere |
| ---------------------------------------------------------------- | ------------- | ---------------- | ---------------- | ------------------- |
| Shared actor, rule unchanged                                     | Allow         | Allow            | Allow            | Allow               |
| Shared actor, edit the rule to name the usual agent as a subject | Allow         | Allow            | Ask              | Ask                 |
| Distinct actors, rule unchanged                                  | Allow         | Allow            | Ask              | Ask                 |
| Shared actor, append the agent to the existing task subjects     | Allow         | Allow            | Allow            | Ask                 |
| Distinct actors, keep the existing task subject                  | Allow         | Ask              | Ask              | Ask                 |

Nixie accepts any subject in the list. When a rule specifies both an actor and a subject, nixie
requires both to match. With a shared actor you could exclude a known reviewer from a task rule. A
new agent would still match unless you amended the exclusions each time.

Three further cases repeated a new grant before and after a crash. A shared actor alone admitted
both callers. An explicit agent subject or a distinct actor made the reviewer ask. Approving a
single reviewer request returned the expected actor identity.

The host attached the registered agent's lifetime to a capability even when the caller supplied an
empty cause. Retirement revoked that capability and withdrew its pending question. After a crash the
actor still could not obtain another capability.

### Existing restrictions

Two cases paired a general allow rule with a more specific rule for the installed assistant. In one
case the assistant had to ask. In the other it received a denial. The separate reviewer could read
immediately in both cases. The old restriction never named it. These cases demonstrate why adding an
actor requires [a migration for restrictive rules](../../ownership.md#existing-rules).

### Delegated reads

The existing policy input identifies one actor. In the fixture a trusted adapter recognizes one
fixed delegation. It asks the real rules engine twice about the same operation, once with the weekly
assignment's actor and cause and once with the reviewer's. The adapter combines the answers before
the kernel acts.

| Originating decision | Recipient allows | Recipient asks | Recipient denies |
| -------------------- | ---------------- | -------------- | ---------------- |
| Allow                | Allow            | Ask            | Deny             |
| Ask                  | Ask              | Ask            | Deny             |
| Deny                 | Deny             | Deny           | Deny             |

All nine combinations matched the table. For each question, the host crashed before approval.
Answering after restart returned the reviewer's identity. This shows one way to combine two
decisions without pooling the subjects.

## Untested

The Friday fixture uses one kernel actor, one conversation and one report key. The reviewer lacks
all operations. The fixture filters its own view and represents closure with a routing choice. It
demonstrates inbox isolation and receipt replay. It cannot establish the full reader policy or
destination capture across different conversations. It omits search, direct reads, files, memory,
overlapping firings, a real scheduler, a live model, external sends and the browser.

The calendar fixture registers identities through a trusted test write. It omits creation cards,
concurrent retirement, historical identity lookup, worker selection of an actor and migration of an
installed store. The delegated reads use a fixed caller relationship. They do not test durable
chains, budgets, deadlines, later revocations or send retries.
