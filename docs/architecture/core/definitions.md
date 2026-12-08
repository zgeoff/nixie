# Definitions

The definitions are what the user writes to shape nixie: the persona, the task definitions, the
skills, the prompt overrides, the rules, the tool effects, the budgets and the places. They live as
files in a repo that the user owns, and nixie reads them from a directory, checks them, and puts
them in force as one snapshot named by the hash of its content. Every record nixie writes names the
snapshot it was written under, so a record shows which version of the definitions nixie acted on.
The repo stays the source of truth: a change made inside nixie lies over the repo's version, and
when an export is configured, nixie offers the change back to the repo as a pull request. The repo's
version takes over again once the user merges that pull request, so the user's merge is what keeps a
change. Without an export, nixie opens no pull request, and a change stays in force over the repo.

```mermaid
flowchart LR
  repo[definitions repo] -->|kept in sync by the deployment| dir[definitions directory]
  dir -->|seed| snap[snapshot in force]
  change[change made inside nixie] -->|in-force seed| snap
  change -->|export| pr[pull request]
  pr -->|the user merges| repo
```

A seed reads the definitions directory and puts a new snapshot in force. An in-force seed builds the
snapshot from what nixie stores, the repo's version from the last seed plus each change made inside
nixie, and never reads the directory. A change is adopted when the repo comes to hold the change's
exact version: from then on the repo's version is in force, and the change is no longer nixie's own.
The content hash covers the files the seed reads, byte for byte, and the snapshot hash covers what
the seed built from them.

The [event log](./event-log.md) owns records, the single writer and write transactions.
[Tasks](./tasks.md) owns what a task definition starts once it is in force.
[The user's rules](../policy/rules.md) owns rules, rule conflicts, the widening check and the rules
the assistant proposes. [Proposals and approvals](../policy/approvals.md) owns the card the user
answers for a skill write or a prompt override. [Deployment](../platform/deployment.md) owns how the
directory stays in sync with the repo, and the config.

## The definitions directory

The seed reads the definitions from one local directory, and never fetches the repo: the deployment
keeps the directory in sync. When the directory is a git worktree whose `HEAD` holds a commit, as a
git-sync checkout does, the seed records that commit as the revision and the origin as the
repository, with any user name, password or query taken out of the URL. Otherwise, a plain clone
included, the revision is the content hash.

The seed reads only `nixie.yaml`, `persona.md` and `places.yaml` at the root, and the files in the
definitions folders, which are the core folders and the folder of each feature that is on. It lists
every other file and every dotfile as skipped, and leaves them out of the content hash, so an edit
to a README in the repo changes neither the content hash nor the snapshot hash. A symlink that stays
inside the directory is skipped as well. A symlink that leads outside the directory refuses the
whole snapshot, and so does a file past the size limit for one file or a set of files past the limit
for all of them.

The server probes the directory every `probe_interval_ms`, and seeds when the probe sees a change.
After a refused seed, it probes again sooner, with a backoff, until a seed succeeds.

## The format number

Each kind of file has a first format that reads it, so set `format` in `nixie.yaml` to a format that
reads every kind of file the repo uses. A release reads its own format and every earlier one back to
format 2, because an image upgrade and a definitions change reach a deployment in either order. Keep
every earlier format readable when you add one.

Below a kind's first format, the seed reads none of its files, lists each one as unapplied, and
still refuses a YAML or JSON file that fails to parse. A file a newer release would read therefore
never applies by accident under an older format.

When a task definition export or a prompt override export needs a newer format, it raises the
`format` line in its pull request. It edits only that line and keeps the user's comment on it. It
refuses when the manifest has a layout it can't edit that way, and the task definition export also
refuses when the raise would apply a file that the older format left unapplied, because nobody
reviewed that file for the newer format.

## Seeding

A seed puts the whole snapshot in force or none of it. A fault in any file the seed reads refuses
the seed, and the last snapshot stays in force. The definitions readiness check then reports the
refusal until a later seed succeeds. A first start whose seed is refused has no definitions in
force.

These faults leave the seed to go on:

- A task definition that holds a field this release doesn't know is skipped with a warning, because
  the file may be written for a newer release. The skipped definition leaves force, and the rest of
  the definitions still load.
- A tool that a task definition lists and nothing registers is dropped from that definition with a
  warning.
- A rule field this release doesn't know is reported, and the rule still loads.
- A file of a feature's folder that fails is reported and left unapplied, unless that feature asks
  for its files to apply whole.

Every other fault refuses the seed. That includes a fault in a known field of one task definition,
any fault in a skill, a rule file that fails the rule schema, and an effect override for a tool the
release doesn't declare.

A seed runs in one write transaction. In that transaction it writes the seed record, stores each
version, and runs two hooks: one binds a task to each task definition in force, and the other arms
the trigger of each one that has a trigger. A trigger is therefore armed only while its definition
is in force, and a refused seed arms nothing. A one-shot that already fired gets neither a task nor
a trigger, though its definition can still be in force. A seed that would change nothing writes no
record and no new snapshot, though its hooks still run.

Run one seed at a time. The server queues each seed behind the one before, because an older revision
that commits after a newer one would put the older definitions back in force.

A seed applies every edit in the repo at once, a widening as much as a narrowing, and withdraws each
pending rule change proposal, as [decision 0016](../../decisions/0016-trust-the-definitions-repo.md)
records. A widening that starts inside nixie still asks the user, as
[the user's rules](../policy/rules.md) describes.

## The snapshot hash

The snapshot hash covers one canonical form of everything in force:

- the persona's version, which hashes the persona text;
- the policy: the rules, each tool's declaration, the places, and the consent checker's prompt hash
  and model profile;
- each skill by name, version hash and origin, and the conversation's list of skills;
- each task definition by ID and version hash;
- the prompt overrides, the budgets, and the settings of each feature's folder.

The tool declarations come from the release's code, so an upgrade can change the snapshot hash with
no change to the repo, and the seed then writes a new snapshot. A rule firing changes nothing in the
form, so it leaves the hash alone. The persona is normalized before it is hashed: Unicode NFC, LF
line endings and one final newline, so an editor that rewrites those leaves the hash alone. Trailing
spaces stay, because a markdown line break is part of the text.

Each record carries the snapshot hash and the persona version it was written under. A tool call's
decision reads the policy of the snapshot that the call started under, never the latest one, so a
seed during a call never changes the rules that check the call. The form behind a hash never
changes, so [the decision point](../policy/decision-point.md) keeps the last snapshot it read. A
hash with no stored snapshot reads as an empty policy, and the reader never caches that miss,
because the snapshot can be stored later.

nixie stores each version of a skill, a task definition and a rule under the hash of its content,
and never rewrites one. An older snapshot therefore keeps the versions it named after a seed
replaces them.

## Changes made inside nixie

Three kinds of definition change inside nixie, and each lies over the repo's version of the same
thing:

- task definitions, which the assistant defines, changes and removes from the conversation, and
  which only the user can undo, as
  [decision 0024](../../decisions/0024-only-the-user-undoes-a-definition-change.md) records;
- skills, which the assistant writes, and which apply at once when a rule allows the write and
  otherwise wait for the user's approval;
- rules, which [the user's rules](../policy/rules.md) covers.

A change records two of the repo's versions. Its base is the repo's version beneath it when the
first change of the chain was made, and a later change that replaces an earlier one keeps that base.
Beside it, the change records the repo's version when nixie last read the repo. It stays in force
over the repo, keyed by the definition's ID, the skill's name or the rule's ID, until the repo holds
the change's exact version, and then the seed adopts it. When the repo's version moves away from the
change's base, the change stays in force and conflicts with the repo, and the user decides whether
nixie's version or the repo's version stays. Compare versions by hash, never by ID alone, because
only a matching hash shows that the repo took the change.

A task definition change, an undo and a conflict resolution each commit with their in-force seed in
one transaction. When the seed refuses, the transaction rolls back and leaves no record, no change
and no armed trigger. A rule change and a skill write commit first and seed after the commit. When
that seed doesn't run, the poll finds a skill in force that the snapshot lacks, and seeds.

Other writes run the in-force seed too, in their own transaction, such as a change to the user's
places, though they lay nothing over the repo.

A skill write is checked against the version in force that the assistant read. When the skill in
force moved since then, a rule doesn't apply the write, and it becomes a proposal. An approval of a
proposal whose skill moved is refused, because applying it would replace a version the assistant
never saw. Before a task definition is removed or a change is undone, nixie seeds from the directory
first, so a merge that no seed has read yet counts.

A task definition change has these limits:

- The assistant can't replace a definition whose version holds what its define tool can't set, such
  as `instructions.md` or a step file, because the replacement would drop that file.
- A one-shot definition, whose trigger is a single time, can't sit over a definition the repo holds.
  It retires once it fires, and the export never writes it to the repo.
- The change record keeps the definition's version in its erasable part. When
  [forgetting](./forgetting.md) destroys that version's key, the definition leaves force and the
  export skips it.

A prompt override and a vendored skill never lie over the repo. Each takes force only after the user
merges its pull request and a seed reads it. Without an export configured, the assistant gets no
tool to propose a prompt override.

## The export

The export writes the changes made inside nixie back to the repo as pull requests, and runs only
when `definitions.export` names a GitHub repository. It runs on a timer, and each change wakes it.
It opens or updates a pull request and never merges one: the user's merge is what puts a change into
the repo.

Each skill gets a branch and a pull request of its own, by its name, and so does each prompt. All
the rule changes in force share one pull request, and all the task definition changes in force share
another, which each new change rewrites. A task definition's export writes and deletes only inside
that definition's own folder.

The export records that it started before it writes to GitHub, because GitHub can apply a write
whose answer is lost. A later close then still finds the pull request by its branch. The export
records the pull request only while its change is still in force. When a seed, an answer or a
retirement took the change out of force during the export, it closes the pull request it opened.

## Task definitions

A task definition is a folder `tasks/<id>/` that holds `task.yaml`, an optional `instructions.md`,
and an optional step file that `task.yaml` names. A `.ts` file that `task.yaml` doesn't name refuses
the seed, and so does a skill on the definition's list that the definitions lack.

The definition's version hash covers the parsed `task.yaml` with its defaults filled, plus the
instructions and the step file. A comment in `task.yaml` or a change of line endings in the
instructions therefore makes no new version, and an edit to the instructions does. A task run of a
definition opens on one version, by its hash, as [tasks](./tasks.md) describes.

## Skills

Each skill lives in a folder `skills/<name>/`, with a `SKILL.md` whose frontmatter names the skill
by its folder name. A skill grants nothing. nixie shows the `allowed-tools` field of the frontmatter
and never grants it, so every action a skill describes is an ordinary tool call that
[the decision point](../policy/decision-point.md) checks. The skill's version hash covers every byte
of its folder.

A hidden or bidirectional control character in any file of a skill refuses the seed, a leading byte
order mark included. The skill write tool runs the same checks as the seed, so it refuses such a
skill before it proposes one.

A vendored skill is a third-party skill with an entry in `skills/skills.lock.json`. The seed refuses
it when its folder no longer hashes to the entry's content hash, and refuses an entry with no
folder. The vendor tool reads the skill from a public GitHub repository at one full commit SHA,
because only a full SHA can't move. It reads the skill through a fetch sandbox of the
[web fetch](../connectors/outbound-requests.md) part, refuses a symlink or a submodule, and opens a
pull request with the folder, the lock entry and a review report. It refuses to replace a skill of
the user's own that has no lock entry. The tool exists only when an export is configured.

A thread pins the version of each skill on its list when it first loads its skills, and keeps those
versions until it reloads them. A seed therefore never swaps a skill under a running task, and a
written skill reaches the conversation only after the assistant reloads it. The skill catalog in a
system prompt lists each skill's name and description, and lists the names alone for the skills past
its token share. The skill read tool marks a skill's text as untrusted, because a vendored skill
holds text that someone else wrote.
