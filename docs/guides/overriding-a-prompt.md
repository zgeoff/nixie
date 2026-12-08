# Overriding a prompt

Replace part of one of nixie's built-in prompts, or rearrange its parts, from your definitions repo.
Anything you leave unset keeps nixie's built-in text.
[Prompt overrides](../architecture/core/definitions.md#prompt-overrides) covers how nixie renders a
prompt and what the seed checks.

## Before you start

- A checkout of your definitions repo whose `nixie.yaml` holds `format: 3`. Format 2 loads, and
  lists every override file as unapplied.

## Steps

1. Write the new text of a part in a file under `prompts/`, such as
   `prompts/compaction-instruction.md`. A `{{ path }}` slot in the text takes a value from the
   tables under [Parts and paths](#parts-and-paths).
2. Name the file in the `prompts:` map of `nixie.yaml`, under the prompt and the part it replaces:

   ```yaml
   format: 3
   prompts:
     compaction:
       instruction: prompts/compaction-instruction.md
   ```

3. To rearrange the parts, add an inline `_template` under the prompt:

   ```yaml
   prompts:
     compaction:
       _template: |
         {{ parts.instruction }}
         {{ parts.safety }}
   ```

4. Merge the change and let nixie seed the definitions. Expect a `definitions.seeded` line with
   `status` `seeded` in the operator log. A `status` of `refused` carries an error that holds the
   file's path and the fault.
5. When an override replaces a `safety` part or leaves `{{ parts.safety }}` out of a template,
   expect a `prompts.safety_missing` line in the operator log that lists each such prompt. That line
   is the one sign that a prompt runs without its built-in safety rules.
6. When a `prompts.task._template` override exists, add `{{ parts.skillCatalog }}` to it. Without
   that line, a job run never sees the catalog of its skills.

## Answering an override that nixie proposes

When the definitions export is configured, nixie can propose an override itself. Answer each
proposal from the host where nixie runs:

1. List the proposals that wait for your answer:

   ```bash
   nixie prompt-pending
   ```

   Expect a JSON list. Each entry holds the proposal's `proposalID`, its `proposalHash`, the `entry`
   and `files` it proposes, its `reason`, and `inForce`, the override in force for that prompt. An
   entry with `isStale` set was proposed against an override that has changed since.

2. Approve a proposal as it stands:

   ```bash
   nixie prompt-approve <proposal_id> --hash <proposal_hash>
   ```

   To approve your own version instead, add `--entry` with the prompt's entry as a JSON map and
   `--files` with the part files as a JSON list of `path` and `text`. Expect the approval's IDs
   back. nixie then opens a pull request to your definitions repo, and the override applies once you
   merge it and promote `live`.

3. Or reject it with a reason that nixie reads:

   ```bash
   nixie prompt-reject <proposal_id> --hash <proposal_hash> --reason "<why>"
   ```

An answer that fails prints the status and the reason: a hash that does not match, a proposal
already answered or lapsed, a stale proposal, or an edit that fails the checks in [Steps](#steps).

## Parts and paths

A template reads `parts.<name>` for each part of its prompt, and every path in its row. A part reads
every path in its row and the parts listed before it.

| Prompt               | Parts                                                                             | Paths                                                                                           |
| -------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `content-checker`    | `nameRule`, `instruction`, `safety`                                               | `owner.name`, `owner.nameAtSentenceStart`                                                       |
| `retirement-checker` | `instruction`, `safety`                                                           | none                                                                                            |
| `session`            | `skillCatalog`, `placement`, `placementTask`, `deferredTools`, `output`, `safety` | `persona`, `skillCatalog`, `owner.name`, `deferredTools`                                        |
| `compaction`         | `instruction`, `safety`                                                           | `owner.name`, `owner.nameAtSentenceStart`, `summary.words`                                      |
| `task`               | `persona`, `frame`, `skillCatalog`, `inputs`, `instructions`, `safety`            | `persona`, `skillCatalog`, `owner.name`, `task.name`, `task.brief`, `task.reportTargetSentence` |

Each path holds one value:

| Path                        | Value                                                                             |
| --------------------------- | --------------------------------------------------------------------------------- |
| `persona`                   | The persona in force                                                              |
| `skillCatalog`              | The catalog of skills the conversation or the job run may load, or empty text     |
| `deferredTools`             | One line for each group of tools the assistant loads with a search, or empty text |
| `owner.name`                | Your configured name, or "your human" when you set none                           |
| `owner.nameAtSentenceStart` | Your name at a sentence start, with its first letter capitalized                  |
| `owner.label`               | The author label on your messages, such as `Avery (owner)`                        |
| `owner.mention`             | The words a memory uses for you, such as `the owner "Avery"`                      |
| `assistant.name`            | The assistant's configured name, or "the assistant"                               |
| `assistant.label`           | The author label on the assistant's messages                                      |
| `assistant.mention`         | The words a shared memory uses for the assistant                                  |
| `summary.words`             | The word target of a compaction summary                                           |
| `task.name`                 | The name of the task that the prompt runs                                         |
| `task.brief`                | The brief of the task that the prompt runs                                        |
| `task.reportTargetSentence` | The sentence that names where the report of the task run goes, or empty text      |

`owner.nameAtSentenceStart` capitalizes the first letter of your name and keeps the rest as you
wrote it, so a configured `river` reads as `River`. With no name set, it reads "Your human".

A part with a condition renders as empty text when its condition fails, whatever its text: `persona`
when no persona is in force or the task runs without one, `nameRule` when no name is configured or
the name is the default "your human", `skillCatalog` when the conversation or the job run has no
skills, `placementTask` in a phone call, which holds no tool to start a task, and `deferredTools`
when the turn loads every tool in full or no group has a tool.
