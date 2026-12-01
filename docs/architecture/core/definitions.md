# The definitions

The definitions are the user's own configuration of nixie: the persona, task definitions, rules and
skills, kept outside the nixie repo in a definitions source such as a git repo or a local directory.
nixie reads them as a snapshot of files, parses what it applies, and seeds them into the database
under a snapshot hash. Every record in the [event log](./event-log.md) carries the snapshot hash of
the definitions in force when it was written, so a replay of any decision can read exactly the
persona and policy it ran under. `modules/definitions` owns sources, the seed and the snapshot hash.
The seed applies the persona, the skills, the prompt overrides, the rule files, the task
definitions, the budgets and the MCP overrides, each from the
[definitions format](#the-definitions-format) that adds it.

```mermaid
flowchart LR
  S["definitions source"] -->|"probe, then snapshot"| F["files and content hash"]
  F --> P["parse"]
  P --> C["canonical form<br>persona and policy"]
  B["the build's policy<br>rules and tool declarations"] --> C
  C --> H["snapshot hash"] --> D["seed transaction"]
```

A snapshot has two hashes, and they answer different questions. The content hash covers the source
files, so the same files give the same hash from any source. The snapshot hash covers the
definitions in force, which include the build's policy as well as the files, so the same files under
two releases can give two snapshot hashes.

## Sources

A source has a probe and a snapshot. The probe returns a token that changes when the definitions
change, so a poll takes a snapshot only on a token that has not seeded yet. A snapshot holds the
files by path relative to the definitions root, a revision, the content hash, and the paths the
source skipped. The local path source is the one source built, and it lives in the module because it
reaches nothing outside nixie. A plain directory has no commit, so the path source uses the content
hash as both its revision and its probe token.

A git-sync sidecar checks each commit of the definitions repo out as a linked git worktree, and the
path source reads that commit from the files git keeps beside the checkout, without running git.
When the root resolves to a linked worktree with a detached HEAD, whose `HEAD` file holds a commit
ID in place of a branch name, that commit becomes the revision. The source names the repo by the
origin URL in the repo's git config, with any user name, password, query and fragment removed,
because a sync can carry its credential in that URL. The probe token joins the commit and the repo
to the content hash, so a new commit or a new origin over the same files seeds again. A checkout on
a branch, or a directory with no git file, keeps the content hash as its revision and names no repo.

A source reads only the known definitions paths: the manifest, `nixie.yaml`, `places.yaml` and the
persona at the root, and the `budgets`, `effects`, `mcp`, `prompts`, `rules`, `skills`, `tasks` and
`voice` folders. It skips every other entry at the root by name, without reading or entering it, so
that entry never enters the content hash, never has to parse, and never counts towards the size
limits. A definitions repo can then hold its own docs and scripts, and editing a readme never makes
a new definitions version. The snapshot still lists every skipped root entry, so a misnamed folder
such as `rule/` shows in the seed's record instead of its rules going unread without a trace.

Within the known paths, every source applies one filter. It skips every path with a part that starts
with a dot, such as `.git`. It keeps every file under `skills/`, whatever its extension, because a
skill brings its scripts. It keeps only `.yaml`, `.md` and `.ts` files under `tasks/`, and only
markdown, YAML and JSON files under each other known folder. Every kept file must decode as UTF-8
text, so a binary file under `skills/` fails the snapshot. A snapshot past the per-file or the total
size limit fails too, and its error lists the files at fault.

The path source never follows a link out of the root: a symlink that stays inside the root is
skipped, and one that leads outside it, or resolves nowhere, fails the snapshot. A file can change
between the walk and the read, so the source checks each kept file again when it opens it and
refuses one that turned into a link. No file from outside the definitions ever reaches the seed.

The content hash covers a format version line, then each file in path order with its path, its byte
length and its own hash. Every source turns CRLF line endings into LF before it hashes, and git
metadata, mode bits and file times never enter the hash. A git commit and a checkout of it, on any
platform, therefore give the same hash, and a persona file saved with CRLF endings hashes the same
as its LF copy. Without the CRLF step, a Windows checkout with `core.autocrlf` on would give the
commit a second hash.

## The definitions format

The manifest holds the definitions format version. A release reads formats 2 to 7 and refuses any
other, because an image upgrade and a definitions change land in separate repos, in either order.
The persona must be UTF-8 text and not blank.

The seed applies the files of the repo's format and of every format before it. Each format adds
these files, and the seed lists as unapplied each file from a format later than the repo's own:

- Format 2: each skill under `skills/`.
- Format 3: the prompt overrides in the manifest's `prompts:` map, as
  [prompts](prompts.md#overrides-from-the-definitions) describes, and each `rules/*.yaml` file as a
  rules file, as [rules in force](../policy/rules.md#rules-in-force) describes, except a file that
  the `prompts:` map lists as a prompt part. From format 3, the seed therefore refuses a repo whose
  existing rule files fail the [rule format](../policy/rules.md#the-rule-format), and the error
  lists each file with its fault.
- Format 4: each folder under `tasks/` as a [task definition](#task-definitions), and each file in
  `effects/` as a change to a tool's effects, as [the decision point](../policy/decision-point.md)
  describes.
- Format 5: each `budgets/*.yaml` file as [budgets](../policy/budgets.md#the-budget-format), and
  `voice/voice.yaml` and `voice/lines.yaml` as the
  [voice settings](../channels/calls.md#configuration). The seed leaves a voice file with a fault
  unapplied, and never refuses the repo over it.
- Format 6: each `mcp/<server>.yaml` file as the
  [overrides](../connectors/mcp-proxy-declarations.md#override-files) of one MCP server's tools. The
  seed reads the folder only when the config has an `mcp` section, and it refuses the repo over an
  override file with a fault, or one that is not UTF-8 text, because a dropped override leaves its
  tool under the declaration its annotations make. With no `mcp` section, the files in the folder
  stay unapplied, and a manifest can still keep a prompt part under `mcp/`.
- Format 7: `places.yaml`, a list of `place`, `trust` (`blocked`, `known`, `read` or `act`) and an
  optional `name`. A `place` is a site or a mail domain, with a leading `*.` for its subdomains. The
  seed adds each listed place to the [directory](../policy/places.md), removes one that it added and
  the file no longer lists, and replaces one whose level or name the file changed. It never changes
  an entry that the user added or changed, and it refuses the whole file over one bad line. An
  address, a phone number or a handle never comes from the repo. The snapshot lists each place of
  the directory by ID and level, and each live address of the user's own accounts by its reference
  at `self`. A snapshot from before format 7 lists the contacts the user marked, which a call reads
  as places at `known`.

The prompt and task exports raise the manifest's `format` line to the format they need, as
[prompts](prompts.md) and [the export of task definitions](#the-export-of-task-definitions)
describe. The seed applies no file outside the formats above, and lists each such file in its record
as unapplied. The seed refuses the repo over an unapplied YAML or JSON file that does not parse,
except a file under `tasks/` from format 4 on and a file in the folder of a section, such as
`voice/`. A section that the deployment holds judges its own files, as the voice section does, and
the seed lists the folder of a section that the deployment leaves out without reading it.

A manifest may still hold the retired `prompts.writer` or `prompts.consolidator` key, which named
the prompts of the memory tasks that nixie no longer has. The seed drops each one, whatever it
holds, keeps every other prompt and the rest of the manifest, and logs one
`definitions.prompt_key_retired` warning that names each key it dropped. Any other unknown prompt
key still refuses the repo. Under format 2, which ignores the rest of the prompts map, the seed
still names each retired key it finds. The published JSON Schema accepts both retired keys for the
same reason. In `config.yaml`, the retired `memory_writer` and `memory_consolidation` sections and
the `memory-writer` and `memory-consolidator` model roles are unknown keys, which
[the loader](../deployment/configuration.md#the-schema) removes with a `config.unknown_key` warning.

nixie owns the format, and each release publishes the manifest's rules as a JSON Schema, the
`definitions-manifest.schema.json` asset, so a definitions repo checks its manifest against the
formats a release reads without a copy of nixie. The seed parses the manifest with the same schema
that the published one comes from, and a test fails when the committed file differs from it. After a
change to the manifest's rules, `bun run --cwd modules/definitions manifest-schema` rewrites the
committed file. The published schema covers the manifest alone, including the prompts and parts that
a `prompts:` map may name, so only the seed checks the persona, the other files, that each listed
skill exists and that each prompt override reads only the paths its prompt accepts.

## Skills

A skill is a folder under `skills/` in the
[Agent Skills format](https://agentskills.io/specification), whose `SKILL.md` opens with YAML
frontmatter. The seed refuses the whole snapshot when any skill fails one of its checks, and the
error lists each file with its fault:

1. The `SKILL.md` frontmatter follows the format's rules for its name, description, compatibility
   and metadata fields, and its name matches the folder's name. A `tools` field, when present, is a
   list of non-empty names. The seed ignores the other fields the format leaves to each product, and
   keeps `allowed-tools` only to show it, because a skill grants nothing.
2. Every file is UTF-8 text within the size limits, which the filter checks for every source.
3. No file holds an invisible or bidirectional control character, such as a tag character, a
   zero-width space or a right-to-left override, because such a character hides text from the person
   who reviews the skill. Tab, line feed and carriage return stay, and so do the emoji variation
   selectors.
4. A vendored skill's files hash to the content hash in its entry in `skills/skills.lock.json`, and
   every entry matches a skill folder.

A skill's content hash is the content hash over its own folder, with each path relative to that
folder, so the user computes it by hand from a checkout with the snippet in
[vendoring a skill](../../guides/vendoring-a-skill.md). A skill with a lock entry is vendored, and
any other skill is the user's own. Each skill version lives under its content hash with its
frontmatter and its files, and the version stays after a later seed changes the skill, so a task
pinned to it keeps reading it. A new or changed skill applies with the seed, with no confirmation,
because a skill widens nothing. The seed's record lists the skills it added, changed and removed
against the definitions it replaced, as the skill notice.

A skill's `tools` field lists the tools whose first call in a context shows the model the skill's
body, as [a skill's body before its tools](./skills.md#a-skills-body-before-its-tools) describes.
Each entry takes one of the forms of a task definition's tool list: nixie's own name, such as
`web_fetch`, the name the model sees, such as `mcp__nixie__web_fetch`, or `<server>.*` for every
tool of a configured MCP server. The stored version keeps each name once, in the order written, and
a version stored before the field existed reads back with an empty list. Unlike a task definition's
parser, the seed keeps a name that no tool answers to and fails nothing for it, because a proxied
server lists its tools after the seed. The server logs such a name as `skills.tool_unknown` when a
run calls one of the skill's tools, except a name under a configured server that has not listed its
tools yet, as [an unknown name](./skills.md#an-unknown-name) describes. The skill hash covers the
`SKILL.md` text, so a change to `tools` makes a new skill version, which reaches a task's pin only
through a reload.

The seed stores the conversation's skill list from the manifest's `skills` field, and the list holds
every skill when the field is unset. A listed name with no skill folder fails the snapshot, because
a misspelled name would otherwise drop a skill without a trace. The list enters the snapshot hash
beside the skills.

### Skills that nixie wrote

A skill that nixie wrote goes into force when the user approves it, or at once under an allow rule
that names `skill_write`, as [writes under a rule](./skills.md#writes-under-a-rule) describes,
before the user's definitions hold it. The store of written skills keeps one row for each approval
or rule that applied a skill: the version, an approval ID, the ID of the proposal or of the write
under a rule, and the version of the skill in the user's definitions when it applied, which is the
base. Each seed lays every written skill in force over the skills it parsed, so the written version
replaces the definitions' version, or joins the skills when the definitions lack it. A new written
skill joins the conversation's skill list, because the conversation wrote it, and a written version
of an existing skill keeps that skill's place on the list. The snapshot hash covers the result with
each written skill's origin as nixie and the approval that applied it, so every record names the
skills that nixie wrote, and a version that a later approval brings back gets a snapshot of its own.

The seed compares each written skill with the definitions' version of it:

- **The definitions hold the written version.** The user merged it, so the seed marks the written
  skill adopted and the skill's origin becomes the definitions. The written skill's row records the
  definitions' version and its origin, and the export closes on its next run. Every seed checks each
  adopted skill for that record, so an adoption that lacks it gets it at the next seed. An approval
  of the version the definitions already hold is adopted at its own seed, which records the adoption
  though the skills in force stay the same.
- **The definitions hold the base, or lack a new skill.** The written skill stays in force.
- **The definitions hold another version.** The user changed the skill before the written version
  reached the definitions. The written skill stays in force, and its row keeps the definitions'
  version beside the base, which shows the conflict. The user resolves it through the skill host
  commands: keeping nixie's version makes the definitions' version its base, and keeping the
  definitions' version retires nixie's. Each choice is a record.

An approval or a retirement takes effect at once through a seed of the definitions in force: it
reads the user's skills back from the seed in force and lays the written skills over them again,
without a fresh snapshot from the source. The store keeps the change when that seed fails, and the
definitions poll seeds again while the store and the snapshot in force disagree, even on an
unchanged source. A second approved version of a written skill supersedes the first and keeps its
base. Each state change goes through one transition table, in which only a written skill in force
moves, once: to adopted, superseded or retired.

#### The export to the definitions repo

nixie exports each written skill in force to the user's definitions repo as a pull request, and the
user merges it. The export runs at start, after each approval and each choice on a conflict, and on
one hour after the last export ends, which retries a failed export. Each skill has one branch, which
the export builds again on the base branch's newest commit, so a later approval of the same skill
updates the open pull request. Each export pins that commit once and reads the skill's folder at it,
so the change writes the skill's folder and removes each file that the folder holds at that commit
and the written version lacks. It also removes a vendored skill's lock entry, so the seed after the
merge reads the folder as the user's own skill and marks the written skill adopted.

The export serves any kind of approved change, and nixie registers 4 kinds: a written skill, an
approved [prompt override](./prompts.md), the
[runtime rule changes](../policy/rules.md#the-rule-export), and the
[runtime task definition changes](#the-export-of-task-definitions). Each change kind reads the
approvals due for export and the exports to close, builds the branch, files, title and body of each
pull request, and stores the state of its own exports. The export run marks, records and closes an
export the same way for every kind. When the close of an export fails, the run skips any export due
on the same branch until a later run closes it.

Every export run closes the export of each approval that left force, whether a seed adopted it, a
later approval superseded it, or the user retired it. Export runs never overlap, so a seed and an
approval change only the written skill's state and leave its export to the next run. An export
checks that its approval is still in force in the transaction that marks it in flight and in the one
that records its pull request, and closes at once when it is not. A retired skill's pull request
closes. An adopted skill's pull request usually merged, so the run closes only an open one on the
skill's branch. A superseded approval leaves its pull request open, because the approval after it
exports on the same branch. The export run never closes a pull request while the export of another
approval records that pull request as open.

A choice on a conflict changes the export. Keeping nixie's version gives the skill a new base, and
the export builds the pull request again on it. Keeping the definitions' version retires the skill,
and the export closes its pull request. The export records itself before it writes to the repo, so
when an export run stops before it records the pull request it opened, the close finds that pull
request by the skill's branch. A new skill joins the conversation's list through the overlay alone,
so when the manifest lists the conversation's skills, the pull request asks the user to add the
skill to that list. The seed refuses definitions at format 1, so it never adopts a skill merged into
them. When the manifest holds format 1, the pull request tells the user to move it to format 2 with
the merge.

The export runs only when the configuration names the definitions repo on GitHub. It writes through
GitHub's REST API and signs in one of 2 ways. A configuration that names the repo with both ways, or
with neither, stops nixie at start, and the message says which. Without the repo, a written skill
stays in force over the definitions until the user copies it into them.

- **A fine-grained token.** The token holds contents and pull-requests write on that one repo, and
  lives in the secrets file under `definitions_export_token`.
- **A GitHub App.** `definitions.export.app` names the App's `client_id` and the `installation_id`
  of its installation on the definitions repo, and the App's private key (a PEM) lives in the
  secrets file under `definitions_export_app_key`. The App holds contents and pull requests write
  and metadata read, and is installed on that one repo. The export signs a JWT with the key (RS256,
  backdated against clock drift, valid for less than GitHub's maximum), trades it at
  `POST /app/installations/{installation_id}/access_tokens` for an installation token, and sends
  that token where the token path sends the fixed one. The export keeps the installation token and
  mints a new one shortly before its `expires_at`.

The key and each token stay out of every log line, record, error message and tool result. The key is
one of the secrets file's own values, which
[the secret scan](../connectors/secret-scan.md#the-own-values) refuses in a fetched URL. A failed
mint fails the export, and the log holds only GitHub's HTTP status and error message.

Two optional templates under `definitions.export` set the export's text: `title` for the commit
subject and the pull request's title, and `message` for the commit body and the pull request's body.
The export fills each `{name}` placeholder with its value: `{skill}`, `{operation}` (`add` or
`update`), `{agent}` and `{owner}` (the configured names of the agent and the user), and
`{approval}` and `{proposal}` (their IDs). The message template takes `{notes}` too, which holds the
notes that the export writes without a template. nixie refuses a configuration whose template holds
any other placeholder, and names that placeholder. Without a message template, the commit holds the
title alone and the pull request's body holds the notes.

## Task definitions

A task definition is a folder `tasks/<id>/`. Its name is the definition ID, 1 to 64 characters from
`a-z`, `0-9` and `-`. The folder holds a required `task.yaml`, an optional `instructions.md`, and an
optional step file, a `.ts` file that `step.file` names. The seed refuses the repo over a `.ts` file
that `step.file` does not name. The seed hashes a step file and never runs it.

`task.yaml` holds the keys of the `task.start` input of the sandbox runner (`name`, `brief`,
`model`, `persona`, `memory`, `log`, `tools`, `report`, `reportShape`, `limits`) and these keys of
the definition:

| Key            | Value                                                                             | Default |
| -------------- | --------------------------------------------------------------------------------- | ------- |
| `enabled`      | boolean                                                                           | `true`  |
| `trigger`      | `{ schedule }` or `{ at }`, as the contract library's `Trigger` type defines them | none    |
| `context`      | `fresh` or `continuing`                                                           | `fresh` |
| `wakeable`     | boolean                                                                           | `false` |
| `step`         | `{ file, api: 1 }`                                                                | none    |
| `destinations` | a list of destination patterns, as a rule's `destinations` list takes them        | `[]`    |
| `maxCalls`     | a map from a listed tool name to a whole-number cap of 1 or more                  | `{}`    |
| `skills`       | a list of skill names, each a skill that the definitions hold                     | none    |
| `connections`  | a map from a listed tool name to the short IDs of the connections it may use      | `{}`    |

List `skills` to give each task run of the definition the [skill tools](./skills.md#the-skill-tools)
that read and reload, the skill catalog and the code tool's `/skills/<name>/`, limited to that list.
Leave the key out to give its task runs no skills. The seed refuses a name that no skill in the
definitions carries with `bad_definition`, as the manifest's `skills` list does. The parse stores
the list sorted, with no repeats, and omits the key when the file leaves it out, so a definition
that never listed skills keeps its hash.

The parser takes the decoded texts of the files and never reads the source. For each folder, it
checks in this order:

1. The folder: a bad ID or a missing `task.yaml`.
2. The YAML: text that is not YAML, or not a mapping.
3. The unknown fields. A key that no schema of `task.yaml` knows, at any depth, skips the
   definition: the seed loads no part of it, lists its files as unapplied, and logs a warning that
   names the definition and the dotted path of the field. A `runner` key, or a trigger that holds
   only `log` or `poll`, is an unknown field. The one exception is a top-level `target` key, which
   the `target_removed` fault below refuses.
4. Every other fault, which refuses the seed.

A definition may name a tool in `tools` by nixie's own name, such as `web_fetch`, or by the
[SDK name](../connectors/tool-calls.md#tool-names) the model sees, such as `mcp__nixie__web_fetch`.
The parser drops a name that is neither a registered tool nor the SDK name of one, with a warning,
before it takes the hash. The parsed `task.yaml`, which the hash covers, lists the base tools that
every task holds first: `tasks.list`, `task.message` and `task.report`. Then it lists each kept tool
under nixie's own name. To check each name, the parser takes the registered tool names from the
server. It also runs the server's check of a start: the sandbox runner's plan, with the bounds of
the conversation's `task.start`. A definition in `tasks/` may list any registered tool except a
conversation tool, which [changes from the conversation](#changes-from-the-conversation) describes,
and a memory tool unless its `memory` is `read` or `self_notes`. A version whose `memory` is `read`
may list any memory tool and gets the read-only ones without listing them.

A version whose `memory` is `self_notes` gets the read-only tools and the 4 self-note write tools
without listing them, and keeps each memory tool it lists, as `read` does. The seed and
`task.define` accept `self_notes`, and the task run of a version that holds it gets the self-note
grant that [started tasks](./started-tasks.md#start-options) describes. The check of a start plans
such a version as `read`, because the grant holds every tool that `read` does, and a `task.start`
from the conversation still refuses the value.

The seed refuses the whole repo over one fault, and the definitions of the last accepted seed stay
in force. An unknown field is no fault, and the seed skips only the definition that holds it. The
refusal is a `TaskSeedRefusedError`, a kind of definitions parse error. Its `problems` field, which
every definitions parse error has, and its own `faults` field both list each file's path with its
fault code:

| Code                | Path              | Cause                                                                                                                                |
| ------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `bad_id`            | the folder        | an ID outside the pattern                                                                                                            |
| `missing_task_yaml` | the folder        | a folder with no `task.yaml`                                                                                                         |
| `unnamed_step_file` | the `.ts` file    | a `.ts` file that `step.file` does not name                                                                                          |
| `bad_slot`          | `instructions.md` | a slot that the `task` prompt does not accept, which includes every `trigger.*` and `inputs.*` slot                                  |
| `target_removed`    | `task.yaml`       | a `target` key, which no definition reads, because every definition runs as a task; delete the line                                  |
| `bad_schedule`      | `task.yaml`       | a trigger that breaks a rule of `Schedule`                                                                                           |
| `at_without_offset` | `task.yaml`       | an `at` date-time with no offset or `Z`                                                                                              |
| `start_refused`     | `task.yaml`       | start keys that fail the start schema, or a start that the check refuses                                                             |
| `bad_max_calls`     | `task.yaml`       | a cap below 1, or a cap on a tool that `tools` lacks                                                                                 |
| `bad_definition`    | `task.yaml`       | text that is not a mapping, a wrong value in a key of the definition, a skill that no skill carries, or a step file the folder lacks |

A file directly under `tasks/`, a nested folder, and any `.yaml` or `.md` file other than
`task.yaml` and `instructions.md` belong to no definition, and the seed lists them as unapplied
without reading them, so a malformed one is no fault.

The definition hash covers the folder name, the parsed `task.yaml` with the defaults filled, as
canonical JSON, the hash of `instructions.md` after the same normalisation as the persona, and the
hash of the step file. Two folders with the same content hash differently, because the folder name
is in the hash. A comment in `task.yaml` leaves the hash unchanged, and an edit of `instructions.md`
changes it. The form omits the start keys that a file leaves out, so nothing from the configuration
enters the hash.

The seed stores each accepted version in `task_definition_versions`, keyed by its hash, with its
form and its files. nixie never deletes a row. `readDefinitionVersion` reads one by hash, and fills
each start key the file omits with the value that a `task.start` leaving out that key gets: no
model, no profile, the default persona, memory `none`, the task's own log (`own`), and the default
tools. When the version lists `tools`, the reader puts the base tools first. A version that an older
parser stored can list only its own tools, or the SDK names of tools. The base tools reach its task
runs from the reader, and the [tool endpoint](../connectors/tool-calls.md) maps each SDK name to
nixie's own when a task run starts.

## The task of a definition

Each enabled definition has one task, which `task.definition_set` binds to the definition. The seed
creates it in the seed's own transaction, with a `task.created` record that has no starter, and the
record `task.definition_set` then holds the definition ID and the hash in force. A seed that changes
the hash writes the record again. A seed that drops the definition or disables it writes it with a
null hash, and the task stays: its history and any open task run outlive the definition. A task
never closes, so the close control of a definition's task gets `definition_task_never_closes`.

The tasks module reads definitions only through 3 readers that the server passes in: the version a
hash names, the run policy of a pinned hash, and the next fire of a definition. The tasks module
therefore imports neither the definitions module nor the triggers module. The seed's hook compares
the definitions in force with the task rows, and for each one does the first that fits:

1. A definition with no row gets `task.created` and `task.definition_set`.
2. A definition whose row holds another hash, or null, gets `task.definition_set` with the new hash.
3. A definition whose row holds the same hash gets nothing.
4. A row that holds a hash for a definition no longer in force gets `task.definition_set` with a
   null hash.

A second task for one definition fails a unique index and the seed's transaction with it. A
definition that comes back in force under the same ID gets its old task back, with its thread, its
read cursor and its sleeping sandbox. A crash before the seed's commit writes no task, and the next
seed finds case 1 again. A rebuild of the projections gives the same task rows. Between task runs
the task holds the binding, the thread, the read cursor, the session boundary, each message that did
not wake it and its sandbox, and holds no timer, no options and no count toward a limit. Its states
are `waiting`, `ready`, `running`, `paused`, `stopped` and `failed`. A definition that goes out of
force opens no further task run, whether a fire or a message arrives. A task run that is pending or
open at that commit runs to its end on its pinned version and limits, and the user ends it sooner
with the stop control.

At every accepted seed, the same transaction also arms each definition that holds a trigger, and
leaves out a spent one-shot, as [Triggers](./triggers.md#which-definitions-can-fire) describes.

### What opens a task run

When a step claims a definition's task and finds no open task run and no limit hold (a task that
reached a limit and that the user has not raised), the claim follows the first of these that holds:

1. An unread `trigger.fired` whose dedupe key no task run of the task holds opens a task run that
   pins the fire's own hash, whatever hash is in force, so a one-shot runs although its own fire
   puts it out of force. When 2 such fires are unread, the newest opens the task run, and its first
   step marks both as read.
2. A raise of the limit or a restart by the user, after a task run that ended with `limit`,
   `stopped` or `failed`, opens a carrying task run: a task run that carries on the work of the
   ended one. It pins the hash of the task run it carries, keeps its fire's key and brief, resumes
   its session even under `context: fresh`, and reads an unread message.
3. An unread waking message, while a hash is in force, opens a task run that pins the hash in force.
4. Anything else, such as a resume, a server start, or a message while the hash in force is null,
   opens none. The step commits with a hold, the task is `waiting`, and an unread message stays
   unread.

An unread fire comes first because a fire stays unread at a carry only after the user stopped an
idle task run, and that task run has no work to carry. A message after a `limit` end belongs to the
work that the raise carries on. A claim marks read a `trigger.fired` whose kind it does not know and
opens no task run for it. A task run of a definition has no limit of its own on effects: the
decision point treats its calls as it treats the conversation's.

In the transaction that delivers a fire, the [trigger core](./triggers.md) asks the tasks module
whether the task takes the fire, before it writes the fire's record. The answer is the first of
these that holds:

1. `held`: the task's [gate](./pause.md#the-task-gate) answers `ended` for a task that is not
   `failed`, or answers `limit` or `task`, or the task failed while the user's pause request waited
   on its step. The core records a skip with `task_held`, and the definition fires again at the
   first slot after the user resumes, restarts or raises the task.
2. `wait`: the gate answers `spend` or `nixie`. The core writes nothing and takes no key, so the
   source delivers the fire again at its next tick.
3. `revive`: the task is `failed`, the gate answers no other reason, and no pause request of the
   user waited on the step that failed it. The core writes `task.revived`, which returns the task to
   `ready` with no step errors, and then records the fire. The next claim opens a fresh task run for
   the fire, so one failed task run never stops the schedule.
4. `still_running`: the task has a pending task run, or an open one that is active or waiting on a
   reply. The core records a skip with `still_running`.
5. `take`: the task has no pending task run, and its open task run is idle or absent. The core
   records the fire.

The tasks module computes whether a task run is pending, because no table records one. With no open
task run, a task run is pending when item 1, 2 or 3 of the list in "What opens a task run" holds.
With an idle open task run, it is pending when the inbox holds an unread fire whose key no task run
holds. A task therefore holds at most one unread fire, except after a stop, when it can hold 2.
nixie skips a fire and never queues it, because 2 task runs at once would write to one thread, and a
queue would hide a task run that never ends. A fire that was written before a hold opens a task run
after the hold ends, however old it is. nixie writes no record for a fire of a disabled definition.
While nixie is paused, the core delivers no schedule fire to a paused task, and the source applies
the catch-up rule to the first fire after the resume.

The task listing and the dashboard show a definition's task while its hash in force is not null,
with the name, brief and model of that version, and while a task run of a task out of force is
pending or open, with the name of the pinned version, so the user reaches its stop control. A
message cannot address a task out of force. The runner destroys the sandbox of a definition's task
that is out of force and has no pending or open task run. A forget's session cleanup covers every
task that a definition binds. The time a definition was first enabled is the time of the first
`task.definition_set` of its task that holds a hash.

The listing shows `nextRunAt` for a definition's task that it lists as `asleep`, from the next fire
of the definition's trigger row, as an ISO instant in UTC. For a window schedule, the instant is the
window's start. It is the slot as the trigger code gives it, even when the slot is already past,
because the trigger core decides whether that slot fires. It is null when the definition has no row
or a withdrawn row, no `schedule` or `at` trigger, or an `at` trigger whose dedupe key the core
already holds. The rendered trigger's `next` is a display string, so the listing never reads it.

A fire opens a task run. The trigger core writes a `trigger.fired` record on the task's thread, with
the hash that the fire pins. The next claim opens a task run for it, and the record
`task.run_opened` holds the hash, the fire's dedupe key as the trigger key, the report mode and
target, the report shape, and the limits of the version's file over the defaults. An idle task run
ends with the cause `no_report` when a fire arrives, and the new task run opens in the same
transaction. The trigger core reads the task's answer to a fire with
`readDefinitionTaskInTransaction`.

When a task run ends at a limit, stopped or failed, a raise of the task's limits or a restart opens
a task run that carries the ended one, as [limits](./started-tasks.md#limits) describes. A task run
and every task run that carries it on, directly or through others, form one piece of work.

The first input of a definition's task run holds a `trigger` block before its report shape:
`<input name="trigger">` with one sentence that gives the time the task run was scheduled for, the
time it started, whether it is a catch-up and the skipped times, then the zone those times are in.
The block comes from the fire that opened the first task run of the piece of work, so a carried task
run shows the same block when its session is rebuilt. A schedule's zone is its own IANA zone. A
schedule with the zone `owner`, and an `at` trigger, take the zone of the user's newest message
recorded before the fire, else the configured default zone. A task run that a message opened has no
`trigger` block, and neither has a task run that a stored `trigger.fired` record of the kind `poll`
opened, a kind that no trigger writes.

Each task run of a definition gets a `since` block among its run blocks. It holds the start of the
previous task run, or the time the definition was first enabled when there is none, and the start of
this task run. A carried task run counts from the start of the first task run of its piece of work,
so each task run reads from where the previous one's read ended. A scheduled task passes the first
time as the `from` of `log.read` and the second as its `to`. A rebuilt session renders the block
again, and a resumed session of a carried task run renders none.

A definition's task run has a brief with no record: the `brief` of the version that the task run
pins, which the model reads in an envelope from the label `task definition: {name}`, last in the
first message's preamble, as [the session opening](./session-opening.md#the-brief) describes. The
`trigger.fired` record that opened the task run renders no text on the task's own thread, because
the `trigger` block already tells the model, and the step that opens the task run marks the record
read itself, so the guest need not report it. A fire that lands during a turn stays unread for the
step that opens its task run. A `task.message` call that passes the brief ID as `replyTo` gets the
refusal for an unknown message ID, because the ID names no message.

A definition never fires into the conversation. A reminder does, as [reminders](./reminders.md)
describes.

The sandbox runner reads the version that the open task run pins, else the newest task run, else the
hash in force. It takes the persona, the memory, the log, the tools and the model from that version.
A version with memory `read` also gets each read-only memory tool, as a `task.start` with memory
`read` does. The runner adds those tools without writing them into the version's form. A version
that names no model runs on the profile of the model role `task`, and a version that names a
selectable model runs on that model's profile. A task's
[tool endpoint](../connectors/tool-calls.md#one-endpoint-per-run), through which its model loop
calls tools, keeps the tool list of the version it started with and can serve several task runs. A
task run that pins a hash other than the one the task's endpoint started with therefore gets a new
endpoint, so the tool list of a version applies from its first task run.

Under `context: fresh`, each piece of work opens a session of its own: a carried task run resumes
the session of the task run it carries, and any other task run starts one. Under `continuing`, each
step resumes the session that the task last kept.

## The runtime layer of task definitions

nixie holds changes of task definitions that no repo commit made, such as a definition the
conversation creates. Each change is a runtime change, and it lies over the repo's definitions until
a seed reads the same version in the repo, the user ends it, or nixie retires it. No table stores
the merged list of definitions in force. Each read lays the runtime changes in force over the repo's
task list of the last accepted seed, so the repo's version stays recoverable underneath.

Two projections hold the layer, and a fold writes each row from its records:

| Table                      | Row                            | Records folded                                                                                      |
| -------------------------- | ------------------------------ | --------------------------------------------------------------------------------------------------- |
| `runtime_task_definitions` | one runtime change             | `definition.changed`, `definition.settled`, `definition.repo_moved`, `definition.conflict_resolved` |
| `task_definition_exports`  | one export of task definitions | `definition.export_moved`                                                                           |

A change is `in_force`, then moves once to `superseded`, `adopted` or `retired`, as
`canMoveRuntimeChange` allows. A partial unique index holds each definition to one change in force,
and a move the table forbids throws in the fold. `definition.changed` sits on the conversation's
thread and holds the version in an erasable field. A fold reads no erasable field, so the writer of
the change stores the version in `task_definition_versions` in the same transaction. A forget of
`definition.changed` is refused, so the key of a version stays until the log goes.

The seed record carries the repo's own task list, which the snapshot's list cannot give: the
snapshot lists the definitions in force, runtime ones included, with origin `nixie` and the change
ID. A seed of the definitions in force, which takes no fresh snapshot from the source, reads the
repo's list from the seed record of those definitions. When that seed record holds no list, the seed
takes the snapshot's entries with origin `definitions` in its place.

At each seed, for each runtime change in force:

- When the repo holds the change's version, the seed writes `definition.settled` as `adopted`. An
  undefine counts as held when the repo lacks the definition.
- When the repo holds another version than the one the change last read, the seed writes
  `definition.repo_moved`. A seed that finds the same version again writes nothing.
- A change whose base differs from the repo's version is a conflict. nixie stores no flag, because
  the base and the repo's version in the row show it, and the change stays in force.
- A change whose version has no readable body leaves the definition out of force, and the row stays.

An undefine, a change with a null hash, takes the definition out of force even when the repo holds
it.

`requestDefinitionChange` and `undoDefinitionChange` make a change. One pure decision,
`pickDefinitionMove`, covers a define, an undefine and an undo, so every caller meets the same
refusals. An undefine and an undo first run the seed of the definitions source, and go on with the
repo version last read when that seed fails. In one write transaction the function then decides the
move, writes `definition.changed` and runs `runInForceSeedInTransaction`, the body of the in-force
seed, so the seed's hooks bind the task and arm the trigger at the commit. When that seed refuses,
`runInForceSeedInTransaction` returns the refusal as a value and the function throws its error, so
the transaction leaves no record. After the commit the function wakes the export without waiting for
it. A fire written before the change keeps the hash it holds, because a record never changes.

`nixie definitions resolve <id> --keep nixie|repo` ends a conflict. `nixie` moves the base to the
repo's version. `repo` retires the change, and the seed in the same transaction puts the repo's
version in force at the commit. Both write `definition.conflict_resolved`. A definition with no
conflict answers `NOT_FOUND`.

The `retireOneShot` that the server gives the trigger core also writes `definition.settled` as
`retired`, with a null hash and the cause the core passes, when the spent one-shot has a runtime
change in force.

### The export of task definitions

The export puts every runtime change in force into one pull request on the branch `nixie/tasks`,
except a one-shot and a change whose version is unreadable. A one-shot retires after it fires, so
the user's definitions never keep it. An unreadable version has lost its files, and the seed already
leaves that definition out of force.

The ID of an export hashes the branch, each exported change's ID with its base and definitions
hashes, the count of changes that left force, and the snapshot hash in force. A new change, an undo,
an adoption, a resolved conflict or a seed of another snapshot therefore starts a new export, which
rewrites the same pull request and closes the one before.

A defined version writes each file of its version at its path under `tasks/<id>/`, byte for byte,
and deletes each path that the folder holds at the pinned commit and the version lacks. An undefine
deletes every file that the folder holds. The export writes and deletes only paths under
`tasks/<id>/` of its own definitions, and it throws on a version that holds any other path.

When the repo's manifest reads a readable format below the current one, the export sets the
manifest's `format` line to the current format in the same commit that writes the task folders. It
edits only that line, so the trailing comment, the line endings and every other key stay. The pull
request body says that the format was raised.

A raise must never apply a file nobody reviewed, because an `effects/` file can change which rules
match. Before it raises, the export parses the repo under the old and the current format, leaving
out the task folders it rewrites. Each file that the old format leaves unapplied and the current
format applies blocks the raise, and so does a `prompts:` map that format 2 ignores. An `effects/`
file and a task folder written by hand both block it.

The export fails, calls `onError` and opens no pull request when:

- the repo's manifest reads a format that this release cannot read, either older or newer than the
  formats it reads;
- the manifest's format line is not one that the export can edit, such as a format written in flow
  style (`{format: 3}`);
- a file blocks the raise; the error lists each such file, and tells the user to review them and
  raise the format by hand, or remove them;
- the seed's parse of the changed repo refuses a task folder.

When no file of the change differs from the repo, the repo already holds the changes and the next
seed adopts them. The export opens no pull request, logs `definitions.export_skipped` at info, and
does not call `onError`.

A failed or skipped export keeps its attempt mark, so the next run retries it. When no exported
change is left, each open export closes its pull request on the branch, and a merged pull request
stays. A pull request that the user closes by hand opens again at the next export.

### Changes from the conversation

The conversation holds 3 tools for definitions. `task.define` and `task.undefine` have the effect
`schedule`, and `tasks.definitions` has the effect `read`. A task's tool list never holds any of
them: a `task.start` that names one is refused with `conversation_tools`, because the start bounds
list them as conversation tools. The 5 [reminder tools](./reminders.md#tools) that change reminders
and `tasks.runs`, which [tasks](./tasks.md) describes, are conversation tools too. A task may hold
`reminders.list`.

- **`task.define`** takes a name, a brief and a trigger, and returns the ID, the trigger in words,
  the next fire and the short ID of the change. A schedule has a zone, and an `at` may hold no
  offset. The tool reads the user's zone and gives that `at` the zone's offset at that time before
  it calls `requestDefinitionChange`. A refusal comes back as `refused` with the code and what the
  model needs to retry. A change that leaves out `model`, `persona`, `memory`, `tools` or `report`
  puts each back to its default. An optional `connections` list pins the task's connector tools to
  those connections, as [job pins](../connectors/google-connections.md#job-pins) says. When the user
  approves a call that the define refuses, its card shows it as failed with the refusal code.
- **`task.undefine`** takes a definition ID and answers the same way.
- **`tasks.definitions`** lists each definition that the repo or a runtime change holds, with its
  trigger in words. A definition in force has `outOfForce` null, and its next fire when it has a
  trigger and no hold. Each definition out of force has no next fire, and one reason in
  `outOfForce`: `disabled`, `spent` for a one-shot whose fire happened or was skipped, `removed`, or
  `unreadable`. Out of force means only that the definition never fires, and a disabled definition
  still enters the [snapshot hash](#the-snapshot-hash). When several reasons hold, the tool gives
  the first in the order `removed`, `unreadable`, `disabled`, `spent`. A removal comes first because
  the form shown for a removed definition is the one before the removal, and an unreadable version
  has no form to show as disabled or spent. A definition from the repo stays listed after a runtime
  change removes it, with the short ID of that change in `removedBy`, and with the form of the
  version in force before the removal, or no form when that version is lost. A `task.undefine` of it
  refuses with `NOT_FOUND`, because no version of it is in force. A definition that only a runtime
  change added leaves the list when a change removes it. For a definition in force whose task holds
  its fires, the tool gives the hold in `held`, as `stopped`, `paused` or `limit`, and no next fire.
  The tool gives `paused` for a failed task whose step failed while the user's pause request waited
  on it. For a failed task with no other hold, the tool gives no hold, because the next fire revives
  the task. For a definition from the repo whose version names no tools, the tool lists the default
  task tools.

A define over a definition whose version has an `instructions.md` file, a step file or a file-only
key off its default (`context`, `wakeable`, `maxCalls`, `step`, `reportShape`, `log`,
`destinations`, `skills`) refuses with `FILE_ONLY_KEYS`. `requestDefinitionChange` reads the version
in force inside its transaction and gives `pickDefinitionMove` a boolean for it. The check applies
to a define only, so an undefine of such a definition goes through. The define refusals come in this
order: `NOT_FOUND`, `ID_TAKEN`, `FILE_ONLY_KEYS`, `UNCHANGED`, `ONE_SHOT_OVER_REPO`.

The ID of a defined task is the slug of its name: the lowercase name with each run of characters
outside `a-z` and `0-9` turned into one hyphen, hyphens trimmed from both ends, and cut to 64
characters. A name with an empty slug is refused with `INVALID`. A define that names no definition
to replace is refused with `ID_TAKEN` when the repo's last accepted seed holds the ID, enabled or
not, or a runtime change in force holds it. An ID whose runtime definition was undone or undefined
is free, and a new definition under it gets the same task back. A change takes the input as the
whole version, so an optional key it omits takes its default and never the value in force. A change
may turn a schedule into a one-shot, except over a definition that the repo holds. The tools take
the starter `conversation`, so a runtime definition holds what a `task.start` from the conversation
can hold, plus `memory: self_notes`, which `task.define` accepts and a `task.start` from the
conversation refuses. A change that puts a definition in force, or an undefine, writes its
`definition.changed` record in the same transaction, so every runtime change in force has a record
to build its notice from.

An undefine or an undo records the repo version it went on with, so the next seed compares it with
the repo. A merge that the decision missed then ends as an adoption or a conflict. One definition
has at most one runtime change in force, so a second change fails the unique index and its
transaction. The lists show a definition whose change lost its body as unreadable.

An undo names a change X, and the first row of this table that fits decides:

| When                                             | Result                                                                                                      |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| X is not the newest change of its definition     | `REPLACED`, with the newest change                                                                          |
| X is in force and replaced a runtime change      | the previous version goes in force as a runtime definition, with the base of X                              |
| X is in force, replaced none, and no conflict    | the base goes in force, and the seed in the transaction adopts the undo                                     |
| X is in force, replaced none, and a conflict     | the repo's version goes in force and the seed adopts it, so the result says it restored the repo's version  |
| X is adopted, and the repo holds its hash        | the previous version goes in force over the merged one, and the next export writes it or deletes the folder |
| X is adopted, and the repo holds another version | `REPO_MOVED`                                                                                                |
| X is retired                                     | `NOT_IN_FORCE`, with the cause                                                                              |

A restore that would bring back a one-shot refuses with `ONE_SHOT_OVER_REPO` when the repo holds the
definition, and with `ONE_SHOT_PAST` when its time is before the clock reading the caller passes. An
undo is a runtime change with its own notice, and an undo of an undo follows the same rows. Only the
user undoes a change, because the agent has no tool that reaches the undo. A merge that races an
undo settles by which seed reads it: when the undo's own seed reads the merge, that seed adopts the
change and the undo takes the adopted-change row of the table above, and when that seed fails, the
undo restores the earlier version, and the next seed reads the merged change from the repo, which
wins.

No fixed rule names `task.define` or `task.undefine`, so the decision point treats them like any
tool of the `schedule` effect with no destination. The user's own request allows a call at the
consent stage, stage 8 of [the decision point's stages](../policy/decision-point.md#the-stages), and
any other call asks at stage 9, the no-rule stage. A `task.define` that sets `memory` to
`self_notes` adds `policy_widen` to the effects in force for the tool, through the tool's `prepare`
step, because the definition hands a task the self-note writes. The tool's other effects stay, so a
deny rule on any of them still denies at stage 3, and stage 4 then asks before the define applies,
whatever allow rule or request would cover a plain define.

Each change shows in the conversation as a notice that carries an undo. No table stores a notice.
`readDefinitionNotices` builds it for the `definition.changed` records that a read returns, from the
change's row, its version, the definitions in force and the spent one-shots, and renders the trigger
in the user's zone at read time. The notice's `next` field gives the next fire, and it is null
unless all of these hold:

- the change is `in_force` or `adopted`;
- the change's version is the one in force;
- that version is enabled;
- its one-shot, if it has one, is not spent.

An undo undoes the change as `undoDefinitionChange` decides, and runs a client action in the same
write transaction, so a refused undo stores no client action and a retry with the same ID gets the
first result.

## The snapshot hash

The snapshot hash is the hash of one canonical form of the definitions in force. The persona enters
that form by its own hash, its persona version, after nixie normalises it to Unicode NFC with LF
line endings, no byte order mark and exactly one final newline. Trailing spaces stay, because two of
them end a markdown line with a break. Each skill enters by its name, its content hash and whether
it is vendored, sorted by name, so a change to any skill gives a new snapshot hash. Each task
definition enters as its ID, its definition hash and its origin, sorted by ID, whether or not it is
enabled. The policy enters as the rules sorted by ID and the tool declarations sorted by name, each
tool's effects sorted and without duplicates. The MCP overrides, when the config has an `mcp`
section, enter by server and tool name, so an edit to an override changes the snapshot hash. Every
object serialises as canonical JSON, with sorted keys and no whitespace, so the same definitions
always give the same bytes.

The policy holds the rules in code, the rules in force and every tool declaration in the build's
registry. A rule enters with its revision, as [rules in force](../policy/rules.md#rules-in-force)
describes, so an edit to a rule changes the snapshot hash. The time a rule last decided a call lives
in its own table, so it never enters the hash. The rules in code are the queue check rule, which
allows `actions.log` alone, and in a test build the test rule. A rule decides by a tool's declared
effects ([the decision point](../policy/decision-point.md)), so a replay needs the declarations that
were in force. A release that changes a tool declaration therefore changes the snapshot hash over
the same files. A probe token follows the source alone, so the change enters with the next seed the
release runs, which compares the snapshot hash as well as the revision.

A migration that rewrites a stored form keeps the snapshot's hash, because the hash names the
snapshot in every record and in copies outside the database, and nothing recomputes it from the
stored form.

## Seeding

A seed reads and parses a snapshot, builds its snapshot hash, and writes in one write transaction:
the persona under its persona version, the snapshot under its snapshot hash with its list of skills,
each skill version under its content hash, a seed record, and a seed row that ties the source, the
repo it names and its revision to both hashes. A persona, a snapshot or a skill version seen before
keeps its first row. The definitions in force are the newest seed, and every record takes its
snapshot hash from it.

| Result    | When                                                                                                                                                                                                                                                             | Writes                                            |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| Seeded    | The source, repo, revision, content hash or snapshot hash differs from the last, a written skill, a runtime rule change or a runtime task change becomes adopted, a runtime task change finds a new repo version, or a pending rule change proposal is withdrawn | The rows                                          |
| Unchanged | The newest seed holds the same source, repo, revision and both hashes, no written skill or runtime change becomes adopted, no runtime task change finds a new repo version, and no pending rule change proposal is withdrawn                                     | Only the record of an adopted skill that lacks it |
| Refused   | The snapshot failed to read, parse or validate                                                                                                                                                                                                                   | Nothing                                           |

The seed's one write transaction runs in this order: every refusal, the hook that binds each task
([the task of a definition](#the-task-of-a-definition)), the hook that arms each trigger
([triggers](./triggers.md#which-definitions-can-fire)), and then the `unchanged` return. A refused
seed calls neither hook, and an `unchanged` seed calls both. A task definition goes through the one
check of a start that `task.start` runs, so the seed applies no separate rule about which memory
tools a task may hold. A definition with no `trigger` is bound to its task and never opens a task
run from a trigger. When a task run's pinned hash has no row in the version store, its step fails,
and after the step error limit the task is `failed`. The definitions module imports the tasks module
for the start input, and the tasks module imports nothing from the definitions module.

The seed also refuses a repo whose task definition holds a fault, and skips only a definition with
an unknown field. A refused seed comes back as a value with its error and the definitions still in
force, never as a throw, so the caller reports the refusal while the last good seed keeps serving. A
failure inside the transaction, such as a projection's fold, rolls the whole seed back and throws,
because a half-applied seed would leave definitions from two revisions in force at once. The caller
runs one seed at a time, because two overlapping seeds could commit an older revision after a newer
one.

A seed's rules reach running tasks at once, because every tool call reads the rules in force at the
call. A task keeps the skill versions it started with until a reload moves it on, as
[the pin](./skills.md#the-pin) describes.
