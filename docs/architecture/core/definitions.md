# Definitions

nixie loads the user's persona, task definitions, skills, prompt overrides and policy from a local
directory. It puts them in force together with any applied edits stored in the database. A refused
load leaves the last accepted definitions available. Tasks and skills can keep using versions that
an accepted load has since replaced.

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
task definition is a recipe for starting work, including any trigger that starts it without the
user. A skill is a procedure the assistant can look up, with instructions and optional reference
files and scripts. A prompt override replaces text or layout in a prompt nixie assembles for the
assistant.

[Tasks](./tasks.md) covers the work a task definition starts. [Triggers](./triggers.md) covers when
nixie starts that work. [Conversation turns](./conversation-turns.md) covers how nixie uses the
assembled prompt in a turn.

## The definitions source

The server reads a path, which can be a plain directory or a checkout kept current by git-sync. The
source reader in `modules/definitions/src/definition/` uses the content hash as the revision unless
it recognizes a worktree with a detached commit. For that worktree it keeps the commit and any
redacted origin separately from the content hash, so changing the files, the commit or the origin
can prompt another seed.

The source skips names that start with a dot and root entries outside the definitions layout, so a
root README stays out of the content hash and byte limits. Skill folders accept scripts and
reference files with any extension. Within the tree it walks, the reader refuses any symlink that
fails to resolve strictly below the root. The reader refuses a snapshot if the sizes found during
the walk exceed the per-file or total limit.

## Seeding

A source seed requires a supported format in `nixie.yaml` and a nonblank `persona.md`. The format
controls which sections take effect, so raising it can put files already in the directory into use.
A file can pass the path filter and still go unapplied. Depending on the section, invalid UTF-8 or
bad JSON or YAML can refuse the seed even when nixie has no use for the file. Feature sections can
report and omit a faulty file or refuse the seed, according to the section's contract.

The server serializes source seeds because file reads happen before the write transaction and an
older read could otherwise commit last. The seed stores the accepted snapshot by hash and records
the source revision separately, so a different checkout can produce a new seed record for the same
effective definitions. Commit the snapshot, its seed record, task bindings and trigger arming in the
same transaction, so a refused write cannot leave triggers set up for a version that failed to load.
An in-force seed combines the last accepted source definitions with current runtime changes from the
database. That path can apply an edit while the checkout is unavailable or invalid.

The server seeds at startup and polls the source afterward. The poll can skip an unchanged probe,
but retries after a refusal and checks for written skills still waiting to be put in force. When the
server refuses a source seed, it marks definitions unready and keeps serving the last accepted
definitions. Before the first accepted seed there are no definitions to fall back to.

The source is a trust boundary. The user controls what reaches the directory, so a seed can apply
repo policy changes that widen what nixie can do. Widenings proposed inside nixie still need the
user's approval. See [rules](../policy/rules.md).

## Task definitions

Use the folder name under `tasks/` as the definition ID. Declare the task's brief, tool list and
optional trigger in `task.yaml`. Keep optional `instructions.md` and any named TypeScript step in
the same folder. Omit the tool list to use the file starter's default tools. Supply a list to choose
which tools the task gets alongside its base tools.

When the parser in `modules/definitions/src/task/` reports an unknown field, it skips that
definition so the rest can load. It warns and drops unavailable tools, and maps former names to
available replacements. Keep that distinction when adding validation. A missing skill or step, an
invalid call cap or a bad declaration can refuse the whole seed. A one-time trigger in a file needs
an explicit offset. The conversation can supply a local time because it resolves it in the user's
zone before saving.

The version hash covers the ID, parsed declaration, instructions and named step. Editing a YAML
comment leaves the version intact. A task run of a definition reads its stored version by hash, so a
later seed can change what starts next while an open task run keeps its declaration. The seed binds
enabled definitions with stored versions and arms the ones with triggers, leaving a definition with
a spent one-time trigger out of both lists.

## Task changes from the conversation

When nixie applies a change from `task.define` or `task.undefine`, it records the change in the same
transaction. A replacement supplies a whole declaration, so the tool refuses to replace a version
that holds files or settings it cannot express. A runtime removal hides the source definition. The
tool refuses to put a one-time trigger over a definition the repo holds.

When the repo diverges beneath a readable runtime change, the seed keeps the change in force and
records the divergence. When the repo matches the change, including when it removes a definition
that the conversation removed, the seed hands control back to the source. With export configured,
nixie groups eligible task changes into one pull request. A runtime definition with a one-time
trigger stays local.

Keep undo on the user's notice. Giving undo to the assistant would let it restore a version the user
had already replaced. Undo refuses a superseded change. If the repo moved under a first runtime
change, undo can restore the repo's current version. Undo refuses when the repo no longer matches
the adopted change.

## Skills

In the source, a skill lives under `skills/<name>/`. Its `SKILL.md` gives the name and description
in frontmatter and the procedure in the body. The name must match the folder. The seed refuses
invalid skill frontmatter, kept skill files with invalid UTF-8 and hidden control characters in
skill text. For a vendored skill, `skills/skills.lock.json` records its upstream source, path,
commit and content hash. The seed refuses a lock entry whose folder is missing or whose content hash
differs.

The manifest's skill list selects which source skills the conversation can pin. Omit it to include
the whole source catalog. A task definition must list the skills it wants. The catalog gives the
assistant names and descriptions, and `skill.read` refuses names outside the caller's available
skills and paths outside the skill folder. A skill grants no tools or permissions, and nixie treats
the returned text and file paths as untrusted.

When definitions are in force and the thread has no pin, the skill loader in
`modules/skills/src/skill/` pins names to stored versions. A task run with its own list can read a
pinned skill only if the list includes it. When a task definition gains a skill, nixie can add it at
the version in force while retaining existing pins. Reloading tries a source seed and uses the
definitions in force to update selected pins or drop skills the caller can no longer load.

A skill written inside nixie can take effect after review or under an explicit allow rule for
`skill.write`. A written skill in force takes precedence over a source skill of the same name.
Vendoring opens a pull request with the upstream files and lock entry and refuses to overwrite a
skill the repo holds without a lock entry. The seed can put the vendored version in force after
reading it from the source.

## Prompts

The registry in `modules/prompts/src/prompt/` owns the built-in parts, layout and accepted template
values. The manifest can replace individual parts by naming files and can replace the layout with an
inline `_template`. For the layout and any displayed part, rendering uses built-in text where the
override supplies none. The parser refuses missing files and references to values outside the
registry's contract, including a part that reads itself or a later part. Replacing the built-in
safety part or omitting it from the layout can still seed and produce a log entry.

The assistant uses `prompt.write` to propose a change for the user to approve. nixie refuses
approval if the override in force has moved from the proposal's base or if the edited proposal fails
validation. The export checks the resulting manifest and part files with the definitions parser in a
mode that skips task declaration validation. The approval gives the exporter a change to put in a
pull request. Rendering picks up the change after a seed accepts it from the local source.
