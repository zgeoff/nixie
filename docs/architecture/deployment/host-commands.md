# Host commands

A host command is one of nixie's commands that an operator or a deployment's scripts run inside
nixie's container, beside the running server: it issues an enrolment code, reports health, lists the
sandbox images, answers a memory or skill proposal, resets the event log, or backs up and restores
nixie's data. The image puts a `nixie` command on the PATH, so a script runs `nixie enrol-code` and
never names the bundle's file or any other path in the image. The commands are the whole interface a
deployment has into the container, so nixie may move its files, its database and its data directory
between releases without breaking a deployment that calls only the commands. `run-cli.ts` in
`apps/server/src/cli/` registers every command, such as `places mark-known`, `prompt-approve`,
`spend raise` and `mcp allow`, and each area's doc covers that area's commands.

[The server](server.md) covers the process the commands talk to, [Kubernetes](kubernetes.md) covers
the pod a deployment runs them in, and [names in impd](impd-names.md) covers the names that the
sandbox images and the model secrets take.

## The commands a deployment runs

A deployment's scripts call these commands, each through `nixie <command>` inside nixie's container.
Each command prints its answer on stdout. A command that cannot reach the server, or that the server
refuses, exits non-zero with a `command.failed` log line that holds the reason. The health command
is the one exception: a server that answers not ready makes it print the report and exit 1 with no
log line, so a deployment's check reads the report and not the log.

| Command                              | What it prints                                                                              | Exits 0 when                         |
| ------------------------------------ | ------------------------------------------------------------------------------------------- | ------------------------------------ |
| `nixie health`                       | the readiness report of the running server, as JSON                                         | every part is ready                  |
| `nixie health --live`                | the liveness report, as JSON                                                                | the process and the database are up  |
| `nixie enrol-code`                   | an enrolment code on its first line, then until when it works                               | the server issued a code             |
| `nixie sandbox-manifest`             | each image key with its image's ref and the name nixie gives it                             | the server would accept the manifest |
| `nixie reset --keep-sessions …`      | the sequence the reset removed up to, and the device sessions it kept                       | the server finished the reset        |
| `nixie reset --only memories …`      | the number of memory items it forgot, and the key backup state                              | every forget finished                |
| `nixie reset --only conversations …` | the number of records it shredded, the sequence it shredded up to, and the key backup state | the server finished the reset        |
| `nixie pause`                        | the pause state as JSON, with the cause `owner`                                             | the server paused nixie              |
| `nixie resume`                       | the pause state as JSON, which is null once nixie runs                                      | the server answered                  |
| `nixie recovery`                     | the last restore and each task it left to check, as JSON, or null before any restore        | the server answered                  |
| `nixie passkey-code`                 | a one-time code that registers a passkey, then until when it works                          | the server issued a code             |
| `nixie passkeys`                     | every passkey, live and revoked, as JSON                                                    | the server answered                  |
| `nixie passkeys revoke <id>`         | the revoked passkey's ID                                                                    | the passkey existed and is revoked   |
| `nixie sessions`                     | the live device sessions, as JSON                                                           | the server answered                  |
| `nixie export <path>`                | the number of records it wrote, the path and the number of gaps                             | the server wrote the new file        |
| `nixie backup --to <directory>`      | each database it copied, then the directory and the number of copies                        | both copies match                    |
| `nixie stage-backup`                 | the sequence and kind of the set it staged                                                  | the server staged a set              |
| `nixie restore --from … --yes`       | the databases it restored and the directory they came from                                  | both databases were replaced         |

The health report is the body of the server's own health endpoint, with each part's readiness and
its reason, so a deployment's check names the part that is not ready without its own copy of the
port or the path. The sandbox manifest comes from the same loader the server starts with, so a
manifest that the server refuses fails the command too, and the names it prints are the names the
server asks impd for. The reset needs `--yes` as well, as [the reset](#the-reset) describes, and so
does the restore, as [backup and restore](#backup-and-restore) describes.

A deployment never reads, writes or deletes a file in the data directory. The backup and restore
commands are the one way to copy nixie's data out and back, and the reset is the one way to empty
it. The reset destroys every sandbox before it removes anything, so the conversation's transcript on
the sandbox disk goes with the log, and a deleted database file would leave it behind.

## The control socket

Only the writer may write, so a host command never opens the database. It asks the running server
over a Unix control socket in the data directory, in a folder only nixie's user may enter. Starting
the server removes a stale socket file first, because the writer lock proves that no other server
runs. Four commands are the exceptions:

- The health command reads the server's health endpoint on the address the configuration names.
- The sandbox-manifest command reads the manifest in the image. It prints every image and reads no
  configuration. With `--needed`, it reads the configuration that `--config` names, as the health
  command does, and prints only the images that the server adds. It then exits 1 and prints the
  server's refusal when the manifest lacks one of them. `--manifest` names another manifest file.
- The backup command reads both databases through read-only connections, which never write.
- The restore command takes the writer lock itself, so it runs only while no server does.

The socket serves the host contract, a typed oRPC contract of its own beside the one
[the API](../channels/api.md) serves. Each host command calls one of its procedures through an RPC
client, and the contract checks every input before a procedure runs. The host contract stays out of
the API's OpenAPI document, because no device reaches the socket. A refusal keeps the code the part
behind the procedure threw, such as a memory store's stale version, so the command prints the status
and the reason. Any other failure answers 500 with its reason, because only nixie's user reaches the
socket.

## Sessions

The session host commands list the live device sessions and set the label of one, which writes the
label record [the API](../channels/api.md#device-sessions) describes. A label is one line of text,
because each message renders it beside the send time.

## The reset

The reset command, `reset --keep-sessions --yes`, asks the server to
[reset the event log](../core/event-log.md#the-reset) and keep the live device sessions. It refuses
to run without both flags, because only a restore from a backup undoes a reset, and it prints that
backups from before the reset still hold the old data. The server answers once the reset finishes,
then stops and exits 0, so the container runtime starts it again through the normal start. A reset
that fails exits the server 1 instead, and the command exits non-zero.

A reset with `--only memories --yes` forgets every memory item that is active or retired, through
the [bulk forget of every item](../memory/store.md#forgetting-every-item), and removes no record.
The server keeps running, so the command goes through the same gate as any other host command. It
prints the number of items it forgot and the key backup state of the forget.

A reset with `--only conversations --yes` asks the server to
[reset the conversation](../core/event-log.md#resetting-the-conversation), which shreds every record
on the conversation thread, destroys the conversation's sandbox and the code sandbox of each tool
call on that thread before it removes any key, and removes no record. A code sandbox that will not
go fails the reset with every key in place. It passes the gate as the full reset does, and the
server stops and exits 0 once it answers. It prints the key backup state of the reset, as a forget
reports it.

Both filtered resets print one key backup line, which reads the state a forget reports:

| State    | What the line says                                                                   |
| -------- | ------------------------------------------------------------------------------------ |
| off      | nixie stages no backup, so a backup copied before the reset still holds the old data |
| pending  | the next backup job run removes the old keys, within the backup interval             |
| failed   | the job's failure, and that the next scheduled set removes the old keys again        |
| complete | no key backup holds a key that the reset removed                                     |
| unknown  | the server could not read the state, and the reset still finished                    |

A reset answers before any backup set covers it, so the line reads pending, or off when the
[backup schedule](backups.md) is off. A reset of the memories that finds no item to forget removes
no key, so its line reads complete. The `memory-forget` command prints the same state in its JSON
answer, under `backup`. The warning that each filtered reset prints without `--yes` says that, when
backups are on, the next backup job run removes the old keys, and that a backup copied by hand keeps
them.

## Exporting the log

`export <path>` asks the server to [export the log](../core/event-log.md#exporting-the-log) into a
new SQLite file at the path, which the command makes absolute against the folder it runs in. The
file is a plain copy of every conversation, and only the account that runs nixie can read it. The
command exits non-zero when a deny rule covers the `export` effect, when something already holds the
path, or when nixie cannot create a file there. It passes the gate as any other host command does.

## Backup and restore

The [restore runbook](../../runbooks/restore.md) gives the steps on a new host.

Run `stage-backup` before a deploy, so that the next job run ships a fresh set off the host before
the deploy's migrations. The command asks the running server to stage a set now, and exits 1 with
the reason when backups are off, nixie is paused after a restore, or a set still waits for the
backup job. It never waits for the job, and it never uploads anything: `backup --to` instead copies
the databases into a local directory, with no server and no backup job. See
[staging a set](backups.md#staging-a-set).

The backup command, `backup --to <directory>`, copies `nixie.db` and `keys.db` into a directory it
creates, which a deployment then uploads as one snapshot. It refuses a directory that exists, so two
backups never write into one directory. It runs in any container of nixie's image that mounts the
data directory and the configuration, beside a live server or with none, and never waits on the
writer. Each copy is SQLite's VACUUM INTO, which writes one consistent copy from a single read
transaction while writers go on. SQLite's online backup API copies in steps, and restarts the copy
when another connection writes between steps, so a busy database could hold a backup back without
limit. The copy holds the rows still in the writer's write-ahead log, and the other files in the
data directory, such as the pre-migration copies and the control socket, stay out of the backup.

The two copies have to match: the `keys.db` copy holds the key of every record the `nixie.db` copy
keeps readable. The writer creates a record's key before it commits the record, and commits a forget
before it removes the key, so the command copies `nixie.db` first and `keys.db` after it. When
another connection commits to `keys.db` between the start of the first copy and the end of the
second, the pair could hold a record whose key the second copy lost, so the command copies both
again. After a fixed number of attempts that each meet a commit, it gives up and exits non-zero.
Each attempt writes into a hidden folder inside the directory, and the pair moves into place only
once it passes the check. The backup writes a marker into the directory before its first copy and
removes it once the pair is in place. The restore command refuses a directory that holds the marker
or lacks either database, so it never takes a pair from a backup that stopped part way.

The restore command, `restore --from <directory> --yes`, replaces both databases with the copies in
a directory that the backup command or `nixie-backup fetch` wrote. It takes the writer lock first,
so it refuses while a server runs and no server starts until it ends. It runs SQLite's integrity
check on each copy, refuses a copy that lacks its database's own tables, because an empty file
passes that check, and stages both in the data directory before it replaces either, so a failed
check, a full volume or an I/O error stops it before it changes a database. It then removes each
database's write-ahead log files, which belong to the database it replaced.

The restore also reads `fetched-pair.json` from the directory, and refuses one that does not parse
before it replaces anything. A directory without the file is one that the backup command wrote, and
has no pair. After the databases move, the restore empties the backup staging folder of every set
folder, under the backup job's staging lock, and writes the restore note. A set staged from the
replaced database must never publish. When a backup job pass holds the lock, the restore fails with
its marker in place, and the operator stops the backup job and runs the restore again. A rerun
writes the same note. The operator stops the backup job before a restore, and keeps it stopped until
a restore succeeds, because the restore never keeps a job run from starting: a job run after a
failed restore can publish a set staged from the replaced database. The restore refuses to run
without `--yes`, because the data written since the backup is lost.

The two databases move one at a time, so a restore that stops between them leaves a pair from two
backups. The restore writes a marker in the state `replacing` into the data directory before the
first database moves. After the restore note is written, it writes the pending restore's ID, its
time and the backup's newest record time to a second file and renames that file over the marker,
which puts the marker in the state `holding` and leaves a marker in place at every instant. A server
refuses to start on `replacing`. On `holding`, the server's next start pauses nixie, records the
tasks to check, and removes the marker ([the start sequence](./server.md#the-start-sequence)). Every
other process refuses to start on `holding`. The backup command refuses `replacing` and copies the
pair on `holding`. A lock file in the data directory keeps a backup and a restore apart, because the
writer lock cannot: backups share the lock, and a restore holds it alone, so neither copies a pair
that the other is replacing.

## Memory

The memory host commands list the pending memory proposals and approve or reject one. The server
answers each through the memory gate's own answer path, so an approval applies the bound operation
with its approval record and keeps the proposal's provenance ([memory writes](../memory/writes.md)).
An answer names the proposal and the action hash the listing showed. The gate refuses an answer
under another hash, to a proposal that closed or lapsed since the listing, or to one whose item
moved on, and applies nothing. Its approval record names the host as the identity that answered,
because a shell in the container reaches the socket and no device session does. The memory commands
answer once the memory store starts, and refuse before then. An approval that the gate holds for a
close match prints the matching item, and the user answers it again as a revision of that item or as
a new item. An approval may carry the user's own text in place of the proposal's, and the approved
version then records the user as its origin.

The memory item host commands show one item with every version, and edit, retire, restore, pin or
unpin it. Each change runs through the memory store as the user's own action, as a change in the
memory view does, so its version records the user as origin and source, and the earlier versions
stay in the item's history. An edit, a retirement and a restore name the version the user read, and
the store refuses one whose item moved past that version. A pin adds no version, because it changes
where the item shows and not what it says.

The skill host commands list the pending skill proposals and approve or reject one, as
[the skills](../core/skills.md#skills-that-nixie-writes) describes. An approval puts the skill in
force for the next task, with the user's edited files in place of the proposal's when the command
carries them, and a rejection needs a reason, which the conversation reads in its next turn. The
same commands list the skills nixie wrote that are in force, each marked as a conflict when the
user's definitions changed it after the approval and with the pull request that exports it, and
resolve one by keeping nixie's version or the definitions' version.

The subjects command counts the memory items and proposals of each subject, owner, shared or self,
from the running server. Its dry run reads no server: it copies a database file the operator names,
such as a backup, runs every migration of the build on the copy, and prints the counts before and
after, so the operator sees what the release's migrations do to memory before the release starts.
The dry run reads the file it names only through a read-only connection, which copies one snapshot
of the database and its write-ahead log, so it never changes the database and a server that writes
meanwhile never splits the copy.

## Tasks

The task host commands pause, resume, stop, restart, close or interrupt one task by its ID, through
the same transition table as the [API](../channels/api.md#controlling-a-task), and print the task's
state after the control. A control the task's state refuses changes nothing and fails the command
with the state it met, as does a close of the conversation.

The `task-raise` command raises the limit of a started task that its
[limit](../core/started-tasks.md#limits) paused, and resumes the task when it is still paused. A
task that the user stopped after the pause stays stopped, and `task-restart` runs it again under the
raised limit. The command takes the task ID and `--turns`, `--dollars` or both, such as
`nixie task-raise k3x9m2p7qa --turns 40`, and prints the task's state and its new limits. It fails,
and changes nothing, for a task that no limit holds and for a value that raises nothing.

## Budgets

`nixie budgets list` prints each budget in force and each built-in paid-tool budget as JSON, with
its counts, limit in micros and period, what its current period has spent and when it resets.
`nixie budgets ledger <budget_id>` prints the charges of one budget in its current period, each with
what it is for and whether it was credited. The ledger command fails, with the reason in the
`command.failed` log line, for an ID that no budget defines. [Budgets](../policy/budgets.md) covers
the ledger.

## Pausing nixie

`nixie pause` and `nixie resume` pause and resume all of nixie, as the
[API](../channels/api.md#pausing-nixie) does, and write `host` as the actor. A pause replaces a
restore pause, and a resume ends either, so the command after a restore is `nixie recovery` to read
the tasks to check, then `nixie resume`.

## Turn inputs

The turn-input commands drive the [turn-input log](../policy/turn-input-log.md) through the
`turnInputs` procedures of the host contract. They never reach the client API. With no
`turn_input_log` section, each command fails with `NOT_CONFIGURED`.

| Command                            | Effect                                                                                   |
| ---------------------------------- | ---------------------------------------------------------------------------------------- |
| `turn-input on [--for <duration>]` | captures from now on, for the duration capped at `max_window`, or until `turn-input off` |
| `turn-input off [--drop]`          | stops capturing, and with `--drop` removes every logged request                          |
| `turn-input list [--limit <n>]`    | prints the newest requests and misses as JSON, with no key and no body                   |
| `turn-input open <input_id>`       | writes the request body to stdout, byte for byte                                         |

An open records `model.input_opened` before it reads a body. It exits 1 with `NOT_FOUND` for an
unknown ID, `REMOVED` for a removed request or a missing body, and `OPEN_NOT_RECORDED` when the
record cannot commit.

The [reset](#the-reset) removes every body, and the other resets leave them to retention.
