# Definitions

The definitions are what the user writes to shape nixie: the persona, the task definitions, the
skills, the prompt overrides, the rules, the tool effects, the budgets and the places. nixie reads
them as files from a local directory, checks them, and puts them in force as one snapshot named by
the hash of its content. Every record nixie writes names the snapshot it was written under, so a
record shows which version of the definitions nixie acted on. The repo stays the source of truth: a
change made inside nixie lies over the repo's version until the repo holds that exact version. When
an export is configured, nixie offers each change back as a pull request for the user to merge, and
without one, the change stays in force over the repo.

```mermaid
flowchart LR
  repo[definitions repo] -->|a git sync, or edits in place| dir[definitions directory]
  dir -->|seed| snap[snapshot in force]
  change[change made inside nixie] -->|in-force seed| snap
  change -->|export| pr[pull request]
  pr -->|the user merges| repo
```

The repo is the definitions as the user keeps them: a git repository that the deployment syncs into
the directory, or the directory itself. Only a directory seed takes the definitions from the
directory, so an edit to the repo takes force at the next directory seed. An in-force seed rebuilds
the snapshot from what nixie stores, the repo's version from the last seed plus each change made
inside nixie, so a change made inside nixie takes force without waiting for the repo. The content
hash covers the path and bytes of each file the seed keeps, and the snapshot hash covers what the
seed built from them.

The [event log](./event-log.md) owns records, the single writer and write transactions.
[Tasks](./tasks.md) owns what a task definition starts once it is in force.
[The user's rules](../policy/rules.md) owns rules, rule conflicts, the widening check and the rules
the assistant proposes. [Proposals and approvals](../policy/approvals.md) owns the card the user
answers for a skill write or a prompt override. [Deployment](../platform/deployment.md) owns how the
directory stays in sync with the repo, and the config.

## The definitions directory

The seed reads the definitions from one local directory, and never fetches anything. When the
directory is a git-sync checkout, a linked worktree at a detached commit, the seed records that
commit as the revision and the origin, when it has one, as the repository, with any user name and
password taken out of the URL. For any other directory, a plain clone or a branch checkout included,
the revision is the content hash.

The seed keeps only the files of the layout: the root files it names, the core folders, the folder
of each feature that is on, and the MCP folder even while MCP is off, whose files then count in the
content hash and apply nothing. It skips dotfiles and every other path and leaves them out of the
content hash, so an edit to a README in the repo changes neither hash. In a kept path, a symlink
whose target resolves strictly inside the directory is skipped, and any other symlink refuses the
whole snapshot. A file or a set of files past its size limit refuses it too.

The server probes the directory on an interval, and seeds when the files, the revision or the
repository changed, while the last seed stays refused, and when a skill write that the snapshot
lacks is pending. A probe that fails, as one does on a symlink that leads outside, logs the error
and backs off without a seed, so the definitions readiness check doesn't report it.

## The format number

Each kind of file has a first format that reads it, so set `format` in `nixie.yaml` to a format that
reads every kind of file the repo uses. A release reads its own format and every earlier one back to
format 2, because an image upgrade and a definitions change reach a deployment in either order. Keep
every earlier format readable when you add one.

Below a kind's first format, the seed applies none of its files, and still refuses a kept YAML or
JSON file of that kind that fails to parse, so a file a newer release would read never applies by
accident under an older format. A part file that a prompt override names is the one exception: it
applies as part of that prompt from any folder the seed keeps, and a named part the seed doesn't
keep refuses the seed.

When a task definition export or a prompt override export needs a newer format, it raises the
`format` line in its pull request. The task definition export refuses when the raise would apply a
file outside its task folders that the older format left unapplied, because nobody reviewed that
file for the newer format. It refuses for the same reason when the raise would apply the `prompts`
map.

## Seeding

A seed puts the whole snapshot in force or none of it. A fault in any file the seed reads refuses
the seed, and the last snapshot stays in force. When the server gets a refused seed, the definitions
readiness check reports the refusal until a later seed succeeds. A first start whose seed is refused
has no definitions in force.

These faults leave the seed to go on:

- A task definition that holds a field this release doesn't know is skipped with a warning, because
  the file may be written for a newer release, and the skipped definition leaves force. A fault the
  seed finds before the unknown field, such as the removed `target` key, still refuses the seed.
- A tool that a task definition lists and nothing registers is dropped from that definition with a
  warning.
- A rule that holds a top-level field this release doesn't know is reported. An allow rule is
  skipped, because the dropped field might have narrowed what it allows, and any other rule loads
  without the field. Either way, a fault in a field the rule keeps still refuses the seed.
- A file of a feature's folder that fails is reported and left unapplied, unless that feature asks
  for its files to apply whole.

Every other fault refuses the seed, such as any fault in a skill or an effect override for a tool
the release doesn't declare.

A seed writes its snapshot in one write transaction, and in the same transaction binds a task to
each enabled task definition in force and arms the trigger of each one that has a trigger. A trigger
is therefore armed only while its definition is in force and enabled, and a refused seed arms
nothing. A one-shot whose trigger already fired or was skipped gets neither a task nor a trigger,
though its definition can still be in force. A seed that would change nothing writes no record, and
a seed that changes only the revision writes a seed record that reuses the stored snapshot. Both
still bring tasks and triggers into line.

The server writes the user's personal removals before a directory seed, and nixie's own places after
it, each in a transaction of its own, so the seed's all-or-nothing rule doesn't cover them. After it
adds a place, it runs an in-force seed, so the snapshot holds the place.

Run one directory seed at a time. The server queues each directory seed behind the one before,
because an older revision that commits after a newer one would put the older definitions back in
force. An in-force seed that a task definition change or a place change runs commits inside that
caller's write transaction instead, outside the queue.

A seed applies every edit in the repo at once, a widening as much as a narrowing, as
[decision 0016](../../decisions/0016-trust-the-definitions-repo.md) records. The exception is an
edit beneath a change made inside nixie, which stays under that change. A seed, an in-force seed
included, withdraws each unanswered rule proposal whose deadline hasn't passed. A widening that
starts inside nixie never applies without the user, as [the user's rules](../policy/rules.md)
describes.

## The snapshot hash

The snapshot hash covers one canonical form of everything in force. The form also records where some
versions came from, such as the change made inside nixie behind a task definition and the approval
behind a skill the assistant wrote, so the same content can get a new snapshot hash when nixie
adopts a change. The policy in the form holds each tool's declaration from the release's code, so an
upgrade can change the snapshot hash with no change to the repo. The persona is normalized to NFC,
LF line endings and one final newline before it is hashed, so an editor that rewrites those leaves
the hash alone. Trailing spaces stay, because a markdown line break is part of the text.

A tool call's decision reads the policy of the snapshot that the call started under, never the
latest one, so a seed during a call never changes the rules that check the call. The form behind a
hash never changes, so [the decision point](../policy/decision-point.md) keeps the last snapshot it
read. A hash with no stored snapshot reads as an empty policy, and the reader never caches that
miss, because the snapshot can be stored later.

nixie stores each version of a skill, a task definition and a rule under the hash of its content,
and never rewrites one, so an older snapshot keeps the versions it named after a seed replaces them.

## Changes made inside nixie

Three kinds of definition change inside nixie, and each lies over the repo's version of the same
thing. The assistant defines, changes and removes task definitions from the conversation, and only
the user can undo one, as
[decision 0024](../../decisions/0024-only-the-user-undoes-a-definition-change.md) records. The
assistant writes skills, which apply at once when a rule allows the write and otherwise wait for the
user's approval. [The user's rules](../policy/rules.md) covers rule changes.

A change's base is the repo's version beneath it when the first change of the chain was made, and a
later change that replaces an earlier one keeps that base. The change stays in force over the repo
until the repo holds the change's exact version, and then the seed adopts it. A removal is adopted
once the repo holds no such definition. When the repo's version moves away from the change's base,
the change stays in force and conflicts with the repo. The user settles the conflict by keeping the
repo's version, which ends the change, or nixie's version, which moves the change's base to the
repo's version. Compare versions by hash, never by ID alone, because only a matching hash shows that
the repo took the change.

A task definition change, an undo, and a task or rule conflict resolution each commit with their
in-force seed in one transaction, so a refused seed rolls back and leaves no record, no change and
no armed trigger. A rule change, a skill write and a skill conflict resolution commit first and seed
after the commit, so a change whose seed doesn't run waits for the next seed.

A skill write takes as its base the version of the skill in force when the write starts. When the
skill in force moves from that base before the write applies, a rule can't apply the write, which
becomes a proposal, and an approval of it is refused, because either would replace a version the
write didn't start from. Before a task definition is removed or a change is undone, nixie seeds from
the directory, so a merge that no seed has read yet counts. When that seed fails or is refused, the
decision goes on against the repo's version that nixie read last.

A task definition change has these limits:

- The assistant can't replace a definition whose version holds what its define tool can't set, such
  as `instructions.md` or a step file, because the replacement would drop that file.
- The assistant can't define or restore a one-shot definition, whose trigger is a single time, over
  a definition the repo holds. A one-shot retires once its trigger fires or is skipped, and the
  export never writes it to the repo.
- The change record keeps the definition's version in its erasable part, which
  [forgetting](./forgetting.md) leaves alone. When nixie no longer holds that version, as after a
  rebuild from the records that can't read that part, the definition leaves force and the export
  skips it.

## Prompt overrides

A prompt override replaces parts or the template of one of nixie's built-in prompts, through the
`prompts` map in `nixie.yaml` and the part files it names. An override never lies over the repo: it
takes force only when a seed reads it from the directory, so an approval puts nothing in force. The
assistant can propose one only when an export is configured, because the export's pull request is
the only way an approved override reaches the repo.

A proposed override always asks the user, whatever the rules say, through the card that
[proposals and approvals](../policy/approvals.md) owns. The approval runs the proposal's checks
again on the version the user approves, edits included, and is refused when the override in force
for that prompt no longer hashes to the one the proposal started from.

The export's pull request for a prompt edits only that prompt's entry and the `format` line in
`nixie.yaml`. It writes the prompt's part files, deletes each part file that no prompt reads after
the change, and moves a part file that another prompt also reads into this prompt's own folder. A
raise of the `format` line can still put another prompt's override in force, when that override
waited for the newer format. The export parses the whole set of definitions as the pull request
would leave them, and opens nothing when they fail to parse. That check leaves task definitions
unvalidated, so an invalid task definition can still refuse the seed after the merge.

## The export

The export writes the changes made inside nixie back to the repo as pull requests, and runs only
when `definitions.export` names a GitHub repository. It opens or updates a pull request and never
merges one.

Each skill and each prompt gets a pull request of its own. All the rule changes in force share one
pull request, and each task definition change the export writes shares another, which each new
change rewrites. The task definition export opens no pull request when the repo already holds what
it would write. A task definition's export writes and deletes only inside that definition's own
folder, apart from the `format` line of `nixie.yaml`.

The export sweep records that it started before it writes to GitHub, because GitHub can apply a
write whose answer is lost, and a later close then still finds the pull request by its branch. The
vendor tool writes its pull request without that record. When a seed, an answer or a retirement took
the change out of force during the export, the export closes the pull request it opened, unless a
newer export of the same thing now holds it. A skill write that a newer approval replaced is the
exception: the export closes nothing for it, so its pull request can stay open.

## Task definitions

A task definition is a folder `tasks/<id>/` that holds `task.yaml`, an optional `instructions.md`,
and an optional step file that `task.yaml` names. The seed ignores the files of any folder nested in
`tasks/<id>/`, though a nested file alone still makes `tasks/<id>/` a definition, which then refuses
the seed for its missing `task.yaml`. In a definition the seed doesn't skip, a `.ts` file that
`task.yaml` doesn't name refuses the seed, and so does a skill on the definition's list that the
definitions lack.

The definition's version hash covers its ID, the parsed `task.yaml` with its defaults filled, the
normalized instructions and the step file as written, so a comment in `task.yaml` or an editor's
rewrite of the instructions' line endings makes no new version. A task run of a definition opens on
one version, by its hash, as [tasks](./tasks.md) describes.

## Skills

Each skill lives in a folder `skills/<name>/`, with a `SKILL.md` whose frontmatter names the skill
by its folder name. A skill grants nothing, and nixie never grants the `allowed-tools` field of the
frontmatter, so every action a skill describes is an ordinary tool call that
[the decision point](../policy/decision-point.md) checks. The skill's version hash covers the path
and bytes of each file the seed keeps in its folder.

A hidden or bidirectional control character in any file the seed keeps in a skill's folder refuses
the seed, a leading byte order mark included. The skill write tool runs the same hidden-character
checks on the files it writes, so it refuses such a skill before it proposes one.

A vendored skill is a third-party skill with an entry in `skills/skills.lock.json`. The seed refuses
it when its folder no longer hashes to the entry's content hash, and refuses an entry with no
folder. The vendor tool exists only when an export is configured. It reads the skill from a public
GitHub repository at one full commit SHA, because only a full SHA can't move, through a fetch
sandbox of the [web fetch](../connectors/outbound-requests.md) part. It refuses a symlink or a
submodule, refuses to replace a skill of the user's own that has no lock entry, and opens a pull
request with a review report. A vendored skill never lies over the repo, and takes force only when a
seed reads it from the directory.

A thread pins the version of each skill it loads, so a seed never swaps a pinned version under a
running task, and a written skill reaches a thread that already pinned it only after the assistant
reloads it. A skill that a change to a task's list adds joins the pin at the version in force. The
skill read tool marks a skill's text as untrusted, because a vendored skill holds text that someone
else wrote.
