# Definitions

nixie loads the user's persona, task definitions, skills, prompt overrides and policy from a local
directory. It puts them in force together with any applied edits stored in the database. If nixie
refuses a load, it keeps the last accepted definitions available. Tasks and skills can keep using
versions that an accepted load has since replaced.

```mermaid
flowchart LR
    source["Definitions source"] --> seed["Seed"]
    changes["Runtime changes ready to apply"] --> seed
    seed --> snapshot["Definitions in force"]
    seed --> tasks["Task bindings and trigger arming"]
    snapshot --> skills["Skill catalog and pins"]
    snapshot --> prompts["Persona and prompt rendering"]
```

A seed is a load that checks the input and reconciles it with the definitions already in force. A
task definition describes how to start work and can include a trigger to start it automatically. A
skill is a procedure the assistant can look up, with instructions and optional reference files and
scripts. A prompt override replaces text or layout in a prompt nixie assembles for the assistant.

Before you change how nixie loads definitions or applies edits, check what each seed puts in force.
Trace the source and in-force seed paths in the code as you read [Seeding](#seeding).

Read [Tasks](./tasks.md) for the work a task definition starts and [Triggers](./triggers.md) for
when nixie starts it. Read [Conversation turns](./conversation-turns.md) for how nixie uses the
assembled prompt in a turn.

## The definitions source

The server reads definitions from a plain directory or a checkout kept current by git-sync. It uses
the content hash as the revision unless it recognizes a worktree with a detached commit. For that
worktree, the server uses the commit as the revision and keeps any redacted origin separately from
the content hash. A change to the files, commit or origin can prompt another seed.

The source reader skips dot-prefixed names and root entries outside the definitions layout, so root
documentation stays out of the content hash and byte limits. Use any extension for scripts and
reference files in skill folders. Any symlink the reader encounters must resolve strictly below the
root. The reader refuses a snapshot if the sizes it finds during the walk exceed the per-file or
total limit.

## Seeding

To seed from source, set a supported format in the manifest and include a nonblank persona file.
Raising the format version can put existing files into use because each version determines which
sections take effect. nixie can skip a file that passes the path filter. Depending on the section,
it can still refuse the seed if that file contains invalid UTF-8, JSON or YAML. Follow the section's
contract to decide whether to report and skip a faulty file or refuse the seed.

The server serializes source seeds because file reads happen before the write transaction and an
older read could otherwise commit last. The server stores the accepted snapshot by hash and records
the source revision separately, so a different checkout can produce a new seed record for the same
effective definitions. Commit the snapshot, its seed record, task bindings and trigger arming in the
same transaction, so a refused write cannot leave triggers set up for a version that failed to load.
To apply an edit while the checkout is unavailable or invalid, use an in-force seed. It combines the
last accepted source definitions with current runtime changes from the database.

The server seeds at startup and polls the source afterward. It can skip a seed when the probe finds
no change. It retries after a refusal and checks for written skills still waiting to be put in
force. When the server refuses a source seed, it marks definitions as unready and keeps serving the
last accepted definitions. Before the first accepted seed, there are no definitions to fall back to.

The source is a trust boundary. Because the user controls what reaches the directory, nixie can
apply repo policy changes that widen what nixie can do. The user must approve any proposed increase
in permissions that comes from inside nixie. See [rules](../policy/rules.md).

## Places

`places.yaml` lists sites and mail domains, each with the trust `known`, `read`, `act` or `blocked`.
The seed adds each entry to the directory with the mark `known`, or with no mark for a blocked
entry, and reads the trust into the place rules: `read` into `place-read`, `act` into `place-read`
and `place-act`, and `blocked` into `place-blocked`. A rules file that holds a place rule's ID wins
over the file's entries, and `known` takes no rule. The seed logs `definitions.place_trust_moved`
for each entry whose trust is a place rule, because that trust belongs in a rules file. An address,
a number or a handle never comes from the repo.

The snapshot lists each marked place by its ID and mark, never its key, so a call decides under the
marks it started with. The snapshot also lists the
[rules from an earlier release](../policy/decision-point.md#rules-from-an-earlier-release) that keep
their old meaning.

## Task definitions

Use the task folder's name as the definition ID. Set the brief and any trigger in the task
declaration. Keep any instructions file and named TypeScript step in the task folder. Omit the tool
list to use the default tools for tasks started from files. To add specific tools to the task's base
tools, list them in the declaration.

When adding validation, keep the rules for unknown fields and unavailable tools distinct. If the
task parser finds an unknown field, have it report the field and skip that definition so the rest
can load. Have the parser map former tool names to available replacements and warn when it drops an
unavailable tool. A missing skill or step, an invalid call cap or a bad declaration can cause nixie
to refuse the whole seed. Give a one-time trigger in a file an explicit offset. In conversation, the
user can give a local time because nixie resolves it in the user's zone before saving.

The version hash covers the ID, parsed declaration, instructions and named step. Editing a YAML
comment leaves the version intact. For each task run, nixie reads the stored definition version by
hash. A later seed can change what starts next while an open task run keeps its declaration. During
seeding, bind enabled definitions with stored versions and arm their triggers. Skip both for a
definition whose one-time trigger has fired or been skipped.

## Task changes from the conversation

When nixie applies a change from `task.define` or `task.undefine`, it records the change in the same
transaction. The tool replaces the whole declaration, so it refuses to replace a version with files
or settings it cannot express. A removal from the conversation hides the source definition. The tool
refuses to add a one-time trigger to a definition stored in the repo.

When the repo version changes and nixie can still read the runtime change, nixie keeps the runtime
change in force and records the difference. Once the repo matches the runtime change, nixie uses the
repo as the source again. That includes a removal from the repo that matches a removal from the
conversation. With export configured, nixie groups eligible task changes into one pull request. A
runtime definition with a one-time trigger stays local.

Keep undo on the user's notice because the assistant could restore a version the user had already
replaced. nixie refuses to undo a superseded change. If the repo version changes while the first
runtime change is in force, undo can restore the repo's current version. If the repo matched the
runtime change and then changed again, nixie refuses to undo the runtime change.

When a define creates a job, or changes what the job may do, nixie proposes the rule changes the job
needs in the same transaction, and the tool's result names the card in `ruleProposal`. A change that
leaves the job's authority as it was, such as a new schedule or name, keeps the job's rules and
proposes nothing. When the job's authority leaves force, nixie takes the job's rules back and
withdraws its open card. That happens on an undefine, on an undo that changes the authority, and
when a resolution keeps a repo version of the job with another authority.
[A job's rule changes](../policy/rules.md#a-jobs-rule-changes) describes the card.

## Skills

Put each source skill in its own folder. Put its name and description in the instruction file's
frontmatter and its procedure in the body. The name must match the folder. The seed refuses invalid
skill frontmatter, kept skill files with invalid UTF-8 and hidden control characters in skill text.
Find each vendored skill's upstream source, path, commit and content hash in the skill lock file.
The seed refuses a lock entry whose folder is missing or whose content hash differs.

List the source skills the conversation can pin in the manifest. Omit the list to include the whole
source catalog. List the skills a task needs in its definition. The assistant gets skill names and
descriptions from the catalog. The `skill.read` tool refuses names outside the caller's available
skills and paths outside the skill folder. Reading a skill grants no tools or permissions. nixie
treats the returned text and file paths as untrusted.

For a task that `task.start` starts, name its skills in the start's `skills` option. A start that
leaves `skills` out gives the task no skills. A start may name only skills that are in force and
that its starter can read now, so a skill seeded after the starter's pin waits for the starter's
reload. When a seed removes a named skill after the start, nixie lists that skill as missing in the
task's catalog and tells the task to say so in its report. A task with skills gets `skill.read`,
`skill.reload` and `skill.reload_all`, and the code tool when it is on, as a job run does. nixie
refuses a start that names one of the 3 skill tools in `tools`.

When definitions are in force and the thread has no pin, the skill loader pins names to stored
versions. A task run with its own list can read a pinned skill only if the list includes it. When a
task definition gains a skill, nixie can add it at the version in force while retaining existing
pins. On reload, nixie tries a source seed and uses the definitions in force to update selected pins
or drop skills the caller can no longer load.

A skill written inside nixie takes effect when the rules allow the write, and an ask rule holds the
write as an action proposal. The starter rule `allow-notes` allows skill and prompt writes, so an
upgraded deployment needs no change unless the user removed that rule. A written skill in force
takes precedence over a source skill of the same name. When you vendor a skill, nixie opens a pull
request with the upstream files and lock entry. nixie refuses to overwrite a skill that the repo
holds without a lock entry. The seed can put the vendored version in force after reading it from the
source.

### Covered tools

In the frontmatter of `SKILL.md`, list up to 64 exact tool names under `covered-tools`. Use nixie
names or the names the model sees. Keep the body within 24,000 characters so the instructions fit in
a tool result. Review the tools in the vendor report.

```yaml
covered-tools:
  - memory.remember
  - mcp__nixie__memory_edit
```

In a conversation or task on the loop harness, the assistant must see the pinned version of each
covering skill on its skill list before it can use the tool. If any are missing, nixie returns their
instructions as untrusted text in an error and skips the call. If the instructions span several
results, the assistant retries until it has seen them all. The assistant can also read the whole
skill with `skill.read`. Reading a reference file alone does not count. When replacing sensitive
values makes even one skill too long to show, nixie asks the assistant to read the whole skill and
counts none of it as seen. If the skill covers `skill.read` itself, nixie asks for shorter
instructions instead.

Count only versions in tool results the model received before it wrote the message that requested
the call. Two calls in one message therefore cannot use each other's results. Nixie saves each
version with the result in the transcript, so a restart preserves what the model saw. After
compaction or a reload that changes the skill, the assistant must see the instructions again.

See [Skills](#skills) for which versions a task can read and
[the call’s scope and result](../connectors/tool-calls.md#the-calls-scope-and-result) for the checks
before a call runs.

## Prompts

The built-in parts, layout and accepted template values are in the prompt registry. In the manifest,
name files to replace individual parts and use an inline `_template` to replace the layout. For the
layout and any displayed part, nixie uses the built-in text where the override supplies none. The
parser refuses missing files and references to values outside the registry's contract, including a
part that reads itself or a later part. nixie can accept an override that replaces the built-in
safety part or omits it from the layout. If nixie accepts such an override, it can log the change.

The assistant uses `prompt.write` to write a change. nixie refuses a change that fails validation.
The export checks the resulting manifest and part files with the definitions parser in a mode that
skips task declaration validation. When the rules allow the write, nixie passes the change to the
exporter for a pull request at once, and the user merges that pull request. nixie uses the change
when rendering prompts after a seed accepts it from the local source.
