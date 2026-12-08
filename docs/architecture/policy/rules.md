# The user's rules

The user's rules say which tool calls nixie makes without asking, which it asks the user about, and
which it refuses. A rule is plain data: an outcome of allow, ask or deny, and a fixed set of fields
that each narrow the calls it matches, with an optional condition in CEL. Keep the fields fixed, so
that nixie can compare two versions of one rule and tell whether the change lets more calls through,
as [decision 0004](../../decisions/0004-rule-engine.md) chose. A repo edit needs no separate yes,
because the user wrote it, while a change that starts inside nixie and widens a rule goes in only on
the user's answer.

```mermaid
flowchart LR
  repo[rule files in the definitions repo] --> seed[seed: builds the rules in force]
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
holds the rule files, apart from a file there that the prompts use as a prompt part. A runtime
change is a version of one rule that nixie wrote, or its removal, which stays over the repo's
version of that rule until the repo catches up. The rules in force are the repo's rules with each
active runtime change laid over them. The decision point reads the user's rules only from the
snapshot that a call names, and adds the release's fixed rules to them.

[The decision point](./decision-point.md) owns the order of the checks around the rules, and what an
errored condition does to a deny. [Definitions](../core/definitions.md) owns seeding, the
definitions snapshot, and the pull request that carries runtime changes back to the repo.
[Approvals](./approvals.md) owns the card that offers Always allow, and the answer that applies a
proposed rule or a mandate. [Spending](./spending.md) owns lifts, the field that lets an allow rule
pass a purchase without asking.

## Matching a call

A rule matches a call when every field it gives matches, and a field it leaves out matches anything.
A rule past its expiry matches nothing, so the decision point stops an expired rule at once, whether
or not a timer has removed it yet.

Every argument check of a rule must pass, whatever its outcome. Effects, sources, destinations and
the values of a list argument inside one check can each hold several values, and the outcome sets
how they are read:

- An allow rule matches only when the call holds at least one value and the rule lists every one of
  them. A call that adds one effect or one destination the rule never named falls outside it.
- An ask or a deny rule matches when the rule lists any one of the call's values. A rule meant to
  stop a call still stops it when the call carries something else as well.

A pattern check on the command argument of a command tool follows the same split. An allow rule
reads the command line as a syntax tree, and matches only a line of plain commands joined by `;`,
`&&`, `||` or `|`, each of whose words fit the pattern, so `git status *` never allows
`git status; rm x`. An ask or a deny rule matches when any command, or any piece of the line between
those separators, brackets and backticks, fits, so a line the strict reading refuses can still meet
the rule that stops it. A command that follows a shell keyword, such as `then git status`, fits
neither reading.

`*` is the one wildcard character, and a pattern can hold it more than once. Patterns compare text
in Unicode Normalization Form C (NFC). A destination compares in lower case, except a handle or a
destination nixie can't parse, which keeps its case. A tool pattern matches the full tool name with
its variant, such as `task.start/sandbox`, and the name before the variant. The memory tool that
moves many items at once also matches a rule that names `memory.edit`, so a rule the user wrote for
memory edits covers it. A move that touches a self-note meets only the allow rules that check that
the subject is `self`.

When you add a field to the rule format, decide how an allow reads it and how an ask or a deny reads
it, and add it to [the widening check](#the-widening-check) as well.

## Which rule decides

Of the rules that match a call, deny wins over ask, and ask wins over allow. Among the rules of the
winning outcome, the rule with the lowest ID decides, and the decision lists the others, so the same
rules give the same decision whatever order they load in. One exception: when a deny's condition
errors and the call reaches the ask rules, that deny decides the ask ahead of every ask rule. The
lowest ID also picks a value wherever several matching allow rules could supply one: the rule that
covers a destination, the lift that names the budget, and the rule that authorizes a skill write.

Rule IDs share one namespace across every rule file and every runtime change. The parser refuses an
ID that two kept rules hold, and a runtime change with a repo rule's ID replaces or hides that rule.
The decision point adds a fixed allow rule for the queue check tool, `actions.log`, to every set of
rules. Its ID holds a dot, which the rule ID pattern refuses, so no rule file can take it.

## Conditions

A rule's condition, a CEL expression, runs only after every fixed field has matched. It reads the
tool, the effects, the context, the task definition, the arguments, the destinations, the sources
and the time. The arguments leave out each one the tool declares as content, such as a message body,
so a condition never reads declared content. A free-text argument that a tool leaves undeclared,
such as a search query, stays readable.

Every condition needs a note, a sentence that says what it means, because the card shows the user
the note and a rendering of the expression, in words where it can and as code where it can't. A
condition is checked when it enters nixie: when a rule file parses, when the user edits a proposed
rule, and when a mandate is proposed.

The check walks the expression and refuses any construct outside a small subset of CEL. The CEL
library runs synchronously and can't drop a built-in, so the syntax walk and the type check are the
gate on the subset, and the limits on size, depth, input and work, with the checks at evaluation
time, are the only bound on how long a condition runs. Keep all of them in place when you upgrade
the library.

A condition that can't give true or false errors, such as one that reads an argument the call lacks,
one whose input is too large, or one that runs out of work. An errored condition never makes its own
rule let a call through:

- an allow rule does not match, though another allow rule can still let the call through;
- an ask rule matches;
- a deny rule counts as an ask rule, as [the decision point](./decision-point.md) describes.

A condition gives the same result for the same call every time, so nixie evaluates it once per call
and condition, and the stages of one decision share that result.

## Rule files

A seed refuses the whole definitions snapshot when one rule file fails to parse, so the last
snapshot, when there is one, stays in force and no half-read set of rules applies.

A rule file from a newer release can hold a field this release does not know. At the top level of a
rule, an allow rule with an unknown field is skipped whole, so it matches nothing, though its known
fields must still be valid or the file fails. An ask or a deny rule drops the field and keeps the
rest, so it matches more calls. Either way, the affected rule never allows more under an older
release. An unknown field nested deeper still fails the file. A lift that names the budget of a
feature item that is gone, such as an item the user forgot, is dropped, so that rule's lift no
longer passes a purchase.

In a rule file, nixie reads the old names `jobs` and `job` as `definitions` and `task`, and a tool
name from an earlier release as its current name, because nixie can't rewrite the user's repo. A
condition that quotes an old tool name keeps its text, and gets a warning when the name has no
variant, because rewriting an expression is not safe. The rules nixie stores itself get no such
reading: their parser refuses the old `jobs` field and `job` context.

## Starter rules

The Compose recipe ships a rule file of starter rules in its definitions folder, at
`rules/starter.yaml`, so a new deployment lets reads, notes and sends within the destination limits
through, and asks before a permanent delete, an export or a coding session. The server holds no copy
of them. The folder is the user's definitions repo, which the server mounts read-only and seeds from
like any other, so the first seed applies every starter rule at once, as
[decision 0016](../../decisions/0016-trust-the-definitions-repo.md) says for any repo edit. From
then on a starter rule is an ordinary rule of the user's, unlike the release's fixed rules, which
the decision point adds to every set.

The Kubernetes reference manifests ship no rule file, and their manifest declares format 2. The seed
reads the `rules/` folder only from format 3 on, and lists a rule file in a repo of a lower format
as unapplied. With no rule in force, every call that consent doesn't allow asks, and the server logs
`policy.no_rules_in_force` at start to say so.

A deployment may have edited, removed or never had any starter rule, so never rest a feature's
safety on one. Put a check that must hold into the release, such as an always-ask effect on the
tool. Tests across the server load the starter file as the rules a call meets, so an edit to the
file changes what those tests expect.

The user changes or removes a starter rule by editing the file, and the next seed applies the edit.
From the client, the user can remove a starter allow rule, as
[narrowing a rule from the client](#narrowing-a-rule-from-the-client) describes. That removal is a
runtime change, and it stays over the file until the file drops the rule too. A starter ask rule
leaves only through the file. Rule IDs share one namespace, so a copy of a starter rule kept beside
the original under the same ID fails the parse, and the seed refuses the whole snapshot.

## Runtime changes and conflicts

nixie writes a runtime change from four places: Always allow, an approved proposed rule, an approved
mandate, and a narrowing from the client. Each writer commits the change and then runs the seed, so
the change applies once a seed succeeds. A new writer must do the same, or its rule stays out of
force until something else seeds. The write and the seed commit apart, so a crash between them
leaves the change stored and out of force until the next seed.

A runtime change stays over the repo's version of its rule until the repo holds the same version,
and then the seed marks it adopted. While it stays over, the seed skips the repo's edits to that
rule. When export is set up, nixie carries the active runtime changes back to the repo in one pull
request, under the conditions that [definitions](../core/definitions.md) describes.

A change records the repo's version it was made over, and a later change to the same rule keeps that
first base. When the repo moves a rule with an active change to a version other than that base and
the change's own, the change is in conflict. The runtime change stays in force through the conflict,
so a repo edit never silently undoes the user's change inside nixie. The user resolves it with one
of two choices:

- When the user keeps nixie's version, the change takes the repo's current version as its base and
  stays in force.
- When the user keeps the repo's version, the change retires, and the repo's version, or its
  removal, goes in force at once with no widening check, because the user chose the repo.

The resolution and its seed commit together, so a seed that refuses rolls the choice back. A
resolution from the device names the versions the user saw, and nixie refuses it when the conflict
moved since. The host's endpoint takes only the rule and the choice, so it resolves whatever
conflict is current.

## The widening check

The widening check compares two versions of one rule and calls the change widening, narrowing or
unchanged. A widening lets more calls through that rule: an allow rule that matches or grants more,
or an ask or a deny rule that matches less. The check looks at no other rule, so an unchanged deny
can still stop a call that a widened allow now matches. Adding an allow rule widens and removing one
narrows. Adding an ask or a deny rule narrows and removing one widens.

For two versions of one rule, the check asks whether the calls one version matches lie inside the
calls the other matches, field by field. It treats a change to the condition as a widening, even one
that restricts the rule, because nixie can't compare two expressions. The note and the mandate ID
change no call the rule matches, so they don't count. A lift counts apart from the match: a new
lift, a higher cap per purchase, or another budget widens. An allow rule that lists `skill.write` by
its exact name grants that tool more than a match on its effect does, so adding the name widens even
when the rest of the rule narrows.

The seed records the check's answer for each repo edit it applies, or unchanged for an edit that
adopts a runtime change, and applies the edit either way, as
[decision 0016](../../decisions/0016-trust-the-definitions-repo.md) says. The client's edits are the
one place the check refuses a change.

## Narrowing a rule from the client

The client can remove a rule or replace its destinations, and nixie refuses either one when it
widens. So the user can remove an allow rule from the app, but removes an ask or a deny rule only in
the repo. An edit names the revision of the rule the user saw, and nixie refuses it when the rule
moved since. The client's edits run one at a time, each through its seed, so the next edit checks
the revision the last one left. A mandate's rule is never edited here, as [mandates](#mandates)
explains.

## The places page

The places page, at `/places` in the client, lists the places directory and changes it. The
directory holds the sites, mail domains, addresses, numbers and handles that nixie deals with, each
at one level: blocked, known, read or act. [The decision point](./decision-point.md) owns what each
level lets a call do. The page also shows the address of each live connection at the level self,
which it reads from the connection. The directory holds no entry for that address, so no change from
the page touches one.

The server decides what a change needs from the directory as it stands inside the change's write
transaction, never from a level the client sent:

- An add or a raise to act, an unblock, the removal of a blocked entry, and an add whose key covers
  subdomains each take a passkey tap, as [approvals](./approvals.md) describes. A block, a lower
  level and a rename never do.
- A lower level or a removal that would leave a destination at a higher level through another entry
  is refused, so a narrowing from the page never widens.
- Every change is refused while the assistant acts in a browser, or did a moment ago, because a
  request the page sends then may come from that act. The page still lists the entries.

Each change writes its record and puts a definitions snapshot that holds the new directory in force
in the same transaction, so a seed that refuses rolls the change back. A tool call decides under the
snapshot it started with, so a change applies from the next call, never to a call already deciding.
A queued action is decided again before each attempt, under the snapshot in force then, so blocking
a place stops a queued send that has not been attempted, and lowering one can make it ask again.

An approval card, a proposal, the host's commands and the seed from the places file in the
definitions repo write the directory too. The seed owns only the site and mail domain entries that
it added and nobody changed since, so a page change to such an entry survives the next seed. A
removal does not survive: when the places file still lists an entry the user removed on the page,
the next seed adds it back. The export to the repo carries no change from the page.

## Always allow

A card offers Always allow only for a call that asked because a destination had no permission or
because nothing allowed it. A call that an ask rule or an always-ask effect stopped gets no offer,
because a new allow rule would lose to them anyway.

The rule pins the call's tool name, its destinations, and an equal check on each top-level argument
that the tool doesn't declare as content. It leaves the context, the sources and the effects open,
and a tool name with no variant also matches the tool's variants, so the rule can match calls beyond
the one the user saw. When an argument or a destination can't be pinned, the card offers no rule.
Two kinds of tool pin less:

- A command tool pins the first words of the command and a wildcard, such as `git status *`, and no
  other argument. A line with more than one command gets no rule.
- The tools that a destination shape groups, such as the screen click and type tools, share one rule
  that pins the destination alone.

A memory tool that moves many items gets no offer, because its topics are free text that no check
can pin.

## Proposed rules

After the user approves the same kind of call enough times, nixie proposes an allow rule for it. A
call joins a group when it asked because nothing allowed it, and the group is its exact tool, its
context and its set of destinations. nixie proposes the group's rule when the group holds enough
approvals whose calls a forget left readable, and no decline inside a recent window, no proposed
rule of its own is open, and no quiet period after a lapsed or declined proposal is running. The
policy settings hold the count, the window and the quiet period. A decline of a new call in the
group withdraws the group's open proposed rule, because the habit it rested on has ended. An answer
of Always allow never joins a group, because it writes its own rule.

The rule pins the tool, the context, the task definition when every call shares one, the
destinations, the sources when every call had some, and an equal check on each scalar argument whose
path is made of plain names and whose value every call shares. It pins no list and no declared
content, so it can match calls the user never approved. A destination that holds `*` gets no rule,
because a pattern has no escape for it. The proposed rule waits in fields of the log that a forget
erases, so a forget removes its addresses.

The user can edit a proposed rule before approving it. The edit stays an allow rule, passes the
condition check, and replaces the proposal with a new one that keeps the group and its approvals.
nixie refuses the edit when the proposal closed or changed since the user saw it.

## Mandates

The assistant or the user proposes a mandate, a short list of allow rules that share one end, and
the user approves it. A mandate ends at the next midnight in the user's zone by default, and nixie
refuses a mandate whose end, the default included, falls past the longest length the config sets.
Every rule of a mandate holds the mandate's ID and its end, so the decision point stops each one at
the end even before the expiry timer runs.

A mandate's rule IDs belong to the mandate. nixie refuses a runtime change with no mandate field
that would write over one, and the client can't edit one, so Always allow, a proposed rule and the
client never replace a mandate's rule before the mandate ends, at its end or when the user ends it
early. The export leaves out every runtime change whose rule holds a mandate field, because a
mandate ends on its own. A rule in the repo that holds a mandate field is an ordinary rule, though a
runtime change to it that keeps the field stays out of the export.
