# The user's rules

The user's rules say which tool calls nixie makes without asking, which it asks the user about, and
which it refuses. A rule is plain data: an outcome of allow, ask or deny, and a fixed set of fields
that each narrow the calls it matches, with an optional condition in CEL. Because the fields are
fixed, nixie can compare two versions of a rule and tell whether the change lets more calls through,
as [decision 0004](../../decisions/0004-rule-engine.md) chose. Everything else follows from that
comparison: an edit in the definitions repo applies at once, because the user wrote it, while every
change that starts inside nixie and widens a rule waits for the user's yes.

```mermaid
flowchart LR
  repo[rule files in the definitions repo] --> seed[seed]
  always[Always allow on a card] --> runtime[runtime changes]
  proposed[proposed rule] --> runtime
  mandate[mandate] --> runtime
  client[narrowing from the client] --> runtime
  runtime --> seed
  seed --> inforce[rules in force]
  inforce --> snapshot[definitions snapshot]
  snapshot --> point[decision point]
```

The definitions repo is the git repo the user keeps for their definitions, and its `rules/` folder
holds the rule files. A runtime change is a version of one rule that nixie wrote, which stays over
the repo's version of that rule until the repo catches up. The rules in force are the repo's rules
with every runtime change laid over them, and the seed writes them into each new definitions
snapshot. The decision point reads rules only from the snapshot that a call names.

What this doc does not own:

- [The decision point](./decision-point.md) owns the order of the checks around the rules, and what
  an errored condition does to a deny.
- [Definitions](../core/definitions.md) owns seeding, the definitions snapshot, and the pull request
  that carries runtime changes back to the repo.
- [Approvals](./approvals.md) owns the card that offers Always allow, and the answer that applies a
  proposed rule or a mandate.
- [Spending](./spending.md) owns lifts, the field that lets an allow rule pass a purchase without
  asking.

## Matching a call

A rule matches a call when every field it gives matches, and a field it leaves out matches anything.
A rule past its expiry matches nothing, so the decision point stops an expired rule at once, whether
or not a timer has removed it yet.

Effects, sources, destinations and the argument checks can each meet a call that holds several
values, and the outcome sets how they are read:

- An allow rule matches only when the call holds at least one value and the rule lists every one of
  them. A call that adds one effect or one destination the rule never named falls outside it.
- An ask or a deny rule matches when the rule lists any one of the call's values. A rule meant to
  stop a call still stops it when the call carries something else as well.

A command argument follows the same split. An allow rule reads the command line as a syntax tree,
and matches only a line of plain commands joined by `;`, `&&`, `||` or `|`, each of whose words fit
the pattern, so `git status *` never allows `git status; rm x`. An ask or a deny rule matches any
command or any piece of the line that fits, so a line the strict reading refuses still meets the
rule that stops it.

Patterns have one wildcard, `*`, and compare text in NFC. A destination compares in lower case,
except a handle, which compares exactly. A tool pattern matches the full tool name with its variant,
such as `task.start/sandbox`, and the name before the variant. The memory tool that moves many items
at once also matches a rule that names `memory.edit`, so a rule the user wrote for memory edits
covers it.

When you add a field to the rule format, decide how an allow reads it and how an ask or a deny reads
it, and add it to [the widening check](#the-widening-check) as well.

## Which rule decides

Of the rules that match a call, deny wins over ask, and ask wins over allow. Among the rules of the
winning outcome, the rule with the lowest ID decides, and the decision lists the others, so the same
rules give the same decision whatever order they load in. The ID only names the rule the decision
records, because every rule of one outcome gives the same answer. A lift is the one place the order
picks a value: of the allow rules that match a purchase and carry a lift, the one with the lowest ID
names the budget.

Rule IDs share one namespace across every rule file and every runtime change. The parser refuses an
ID that two files hold, and a runtime change with a repo rule's ID replaces that rule. The release
adds a fixed allow rule for the queue check tool, `actions.log`, to every set of rules. Its ID holds
a dot, which the rule ID pattern refuses, so no rule file can take it.

## Conditions

A rule's condition, a CEL expression, runs only after every fixed field has matched. It reads the
tool, the effects, the context, the task definition, the arguments, the destinations, the sources
and the time. The arguments leave out each one the tool declares as content, such as a message body,
so a condition never reads free text.

Every condition needs a note, a sentence that says what it means, because the card shows the user
the note and a rendering of the expression in words. A condition is checked when it enters nixie:
when a rule file parses, when the user edits a proposed rule, and when a mandate is proposed.

The check refuses a condition outside the subset nixie allows. The subset holds comparisons, `&&`,
`||`, `!`, `in`, `size`, `has`, the text methods, `exists` and `all` on a list, and the time methods
with a named zone. It refuses arithmetic, `?:`, maps, any other function, a macro inside a macro, a
macro over the arguments, and a loop body that reads more than its element. The CEL library runs
synchronously and can't drop a built-in, so this walk is the only gate on the subset, and the limits
on size, depth, input and work are the only bound on how long a condition runs. Keep both in place
when you upgrade the library.

A condition that can't give true or false errors, such as one that reads an argument the call lacks,
one whose input is too large, or one that runs out of work. An errored condition never lets a call
through:

- an allow rule does not match;
- an ask rule matches;
- a deny rule makes the call ask, as [the decision point](./decision-point.md) describes.

A condition gives the same result for the same call every time, so nixie evaluates it once per call
and text, and each stage of the decision reads that one result.

## Rule files

A seed refuses the whole definitions snapshot when one rule file fails to parse, so the last
snapshot stays in force and no half-read set of rules applies. A file fails on a bad field, a
duplicate ID, a condition the check refuses, or a lift whose budget is missing or counts something
other than spend.

A rule file from a newer release can hold a field this release does not know. An allow rule with an
unknown field is skipped whole, so it matches nothing. An ask or a deny rule drops the field and
keeps the rest, so it matches more calls. Either way, an older release that reads newer rules asks
more, and never allows more. A lift that names the budget of a feature item that is gone, such as an
item the user forgot, is dropped, so a purchase it covered asks.

A rule file still reads the old names `jobs` and `job` as `definitions` and `task`, and a tool name
from an earlier release as its current name, because nixie can't rewrite the user's repo. A
condition that names an old tool is only warned about, because rewriting an expression is not safe.
A stored rule holds only the current names, and parsing one refuses the old ones.

## Runtime changes and conflicts

nixie writes a runtime change from four places: Always allow, an approved proposed rule, an approved
mandate, and a narrowing from the client. Each writer commits the change and then runs the seed, so
the change applies from the next snapshot. A new writer must do the same, or its rule stays out of
force until something else seeds.

A runtime change stays over the repo's version of its rule until the repo holds the same version,
and then the seed marks it adopted. nixie carries every runtime change except a mandate's back to
the repo in one pull request, which [definitions](../core/definitions.md) describes.

A change records the repo's version it was made over, and a later change to the same rule keeps that
first base. When the repo moves the rule to another version, the change is in conflict. The runtime
change stays in force through the conflict, so a repo edit never silently undoes the user's change
inside nixie. The user resolves it with one of two choices:

- Keep nixie's version: the change takes the repo's current version as its base and stays in force.
- Keep the repo's version: the change retires, and the repo's version goes in force at once, with no
  widening check, because the user chose the repo.

A resolution names the versions the user saw, and nixie refuses it when the conflict moved since.

## The widening check

The widening check compares two versions of a rule and calls the change widening, narrowing or
unchanged. A widening lets a call through with fewer asks. Adding an allow rule widens and removing
one narrows. Adding an ask or a deny rule narrows and removing one widens.

For two versions of one rule, the check asks whether the calls one version matches lie inside the
calls the other matches, field by field. It treats a change to the condition as a widening whatever
the change, because nixie can't compare two expressions. The note and the mandate ID change no call
the rule matches, so they don't count. A lift counts apart from the match: a new lift, a higher cap
per purchase, or another budget widens. An allow rule that lists `skill.write` by its exact name
grants that tool more than a match on its effect does, so adding the name widens even when the rest
of the rule narrows.

The seed records the check's answer for each repo edit and applies the edit either way, as
[decision 0016](../../decisions/0016-trust-the-definitions-repo.md) says. The client's edits are the
one place the check refuses a change.

## Narrowing a rule from the client

The client can remove a rule or replace its destinations, and nixie refuses either one when it
widens. So the user can remove an allow rule from the app, but removes an ask or a deny rule only in
the repo. An edit names the revision of the rule the user saw, and nixie refuses it when the rule
moved since. Edits run one at a time, each through its seed, so the next edit checks the revision
the last one left. A replacement must name at least one destination. A mandate's rule is never
edited here, as [mandates](#mandates) explains.

## Always allow

A card offers Always allow only for a call that asked because a destination had no permission or
because nothing allowed it. A call that an ask rule or an always-ask effect stopped gets no offer,
because a new allow rule would lose to them anyway.

The rule pins the call as closely as a rule can: the exact tool, the call's destinations, and an
equal check on each argument that is not free text. When a part of the call can't be pinned, the
card offers no rule, so Always allow never covers more than the call the user saw. Three kinds of
tool pin less:

- A command tool pins the first words of the command and a wildcard, such as `git status *`. A line
  with more than one command gets no rule.
- The tools that a destination shape groups, such as the screen tools, share one rule that pins the
  host alone.
- A memory tool that moves many items gets no rule, because its topics are free text.

## Proposed rules

After the user approves the same kind of call enough times, nixie proposes an allow rule for it. A
call joins a group when it asked because nothing allowed it, and the group is its exact tool, its
context and its set of destinations. nixie proposes the group's rule when the group holds enough
approvals and no decline inside a recent window, and no proposed rule of its own is open. The policy
settings hold the count and the window. A decline of a new call in the group withdraws the group's
open proposed rule, because the habit it rested on has ended. An answer of Always allow never joins
a group, because it writes its own rule.

The rule is the narrowest allow rule that every approved call matches: the tool, the context, the
task definition when every call shares one, the destinations, the sources, and an equal check on
each argument whose value every call shares. A destination that holds `*` gets no rule, because a
pattern has no escape for it. The proposed rule waits in the log's erasable fields, so a forget
removes its addresses.

The user can edit a proposed rule before approving it. The edit stays an allow rule, passes the
condition check, and becomes a new proposal that keeps the group and its approvals.

## Mandates

The assistant or the user proposes a mandate, a short list of allow rules that share one end, and
the user approves it. A mandate ends at the next midnight by default, and never later than the
longest length the config sets. Every rule of a mandate holds the mandate's ID and its end, so the
decision point stops each one at the end even before the expiry timer runs.

A mandate's rule IDs belong to the mandate. nixie refuses any other change that would write one, and
the client can't edit one, so a mandate's rules change only when the mandate ends. A mandate never
reaches the repo's pull request, because it ends on its own. A rule in the repo that holds a mandate
field is an ordinary rule.
