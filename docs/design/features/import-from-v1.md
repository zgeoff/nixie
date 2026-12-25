# Import from v1

You stop v1 and run one command. It fills a new v2 store with everything v1 kept, under the same IDs
and times. You start v2 and go on talking to the same assistant: it remembers what it remembered,
your reminders still come, and your tasks run at their next time. A report lists what came over,
what didn't and why. The v1 folder is never changed. Once you are happy with the move, all the code
that knows v1 is deleted.

## The whole feature in code

It has no operations, no page and no cards of its own. It is a command, two entries in the list of
things that fill a new installation, and one importer for each area of v1.

```ts
// import-from-v1.ts, beside your own distribution. You delete the file after the move.
process.exitCode = await runV1Import({
  build: buildMyNixie, // your distribution: the function that its start and its install call
  importers: V1_IMPORTERS, // every area's importer, from migration/, in the order they run
  args: process.argv.slice(2),
  env: process.env,
});
```

The report says what became of every row of v1, and what is left for you to do by hand.

## What changes from v1, and why

v1 has no import. This is what looks different to you after the move. Everything else that v1 kept
comes over as it was, including what you forgot, which stays forgotten.

| In v1                                       | After the move                                                                                                                                                  |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Your rules, from files, the app and cards   | They are the starter rules of your own distribution. An agent translates them before the move, and you read them there once. No card asks you about an old rule |
| Persona, prompts and skills in a repository | They are items in nixie, which you change in the app or through the assistant. nixie no longer reads the repository                                             |
| Model profiles and roles                    | Each role keeps its model when v2 has the provider. You connect each provider again, because the import brings no model key                                     |
| Signed-in browsers                          | Each browser signs in once more, because its session belongs to the old server                                                                                  |
| Browsers that get notifications             | You turn notifications on again in each browser, because nixie makes its own push keys                                                                          |
| MCP servers                                 | Each one comes over. For one that needs a sign-in, you add nixie's new return address to its client, then press "Sign in" once                                  |
| Your second currency                        | You set `display_currency` in the settings file again                                                                                                           |
| Backups                                     | v2 backs up to a new place. v1's backups stay where they are                                                                                                    |

These are easy to overlook, and today's importers leave most of them out:

- **Your passkeys keep working**, and still open your locked passwords and cards, as long as nixie
  keeps its address. At another address, you add them again and use your recovery code once.

- **Old pictures and recordings still show** in the message that brought them.
- **A task keeps its model, its skills, its accounts, its limits and how it reports.** One that was
  turned off arrives paused.
- **A task that you keep open stays open.** It rests, and your next message wakes it.
- **A note keeps its links** to memories and moments, and those that start at one item of a list.
- **Your own words for the summary and for calls** come over with your other prompts.
- **The history comes over as it is.** Each blocked place also becomes an entry in
  [places](places.md). The old records of the two block rules still name it, so it stays in the
  history when you forget the entry. The report says so.
- **You move once, after every feature that you use is in v2.** The log takes old events only while
  the store is new, so nothing can be added after the move.

## What shouldn't come along

- **The copies of model requests.** v1 deletes each one within 30 days at most. v2 makes such copies
  too, so you lose the old ones a little early.
- **The stored pages and numbered links of web fetch, and the counts of searches.** The model starts
  v2 from its last summary and your messages, so it no longer sees the results that numbered those
  links. The words that it read stay in the history.
- **The records of exports to Git, and the list of v1's backups.** v2 has no such repository, and
  can't open those backups.
- **v1's waits for mail, for texts and for replies.** No wait can start before you connect the
  mailbox or the number. Ask for each again once it is connected.
- **The disk of the assistant's computer.** Its desktop starts new, so sign in to its sites again.
  Copy a file that you want to keep off the computer before you stop v1. This was asked for.
- **Your wall screens and their saved layouts.** A layout goes back only on its own screen, and
  every screen signs in again after the move. [Widgets](wall-screens.md) come along.
- **The holds, raises and stops of v1's model gateway.** Each belongs to one day or month, and v2
  has no gateway to apply it to.
- **v1's suggested rules, and the counts of how often a rule fired.** The rules in v2 are new ones,
  so their counts start again. The changes you made to your rules stay readable in the history.

Each one stays in the report with its count of rows and this reason.

## The detail a builder needs

### Inside the command

```ts
// Inside runV1Import, in migration/. NEW: today it is tied to the standard distribution.
const v1 = await openV1Import({ source, importers }); // every check on the v1 folder, before a write

await createInstallation(store, {
  // …clock, ids, keyRing, roles, and importedActors: you and the assistant
  build: (actors) => {
    const nixie = build(actors, parts); // reaches nothing outside. The command closes it at the end

    return {
      plan: nixie.plan,
      // The history goes first: the log takes no old event once it holds a new one, and writing a
      // starter rule makes a new one. NEW: today a copy of the base rules is written instead.
      imports: [v1.history, ...nixie.imports, v1.definitions],
    };
  },
  summary: v1.readReport,
});
```

```ts
// One area of v1. Built, in @heynixie/v1-import/extension.
interface FeatureImporter {
  readonly name: string;
  readonly tables: readonly string[]; // the v1 tables whose rows it accounts for, each row once
  readonly check: (source: V1Source) => Promise<readonly Refusal[]>; // before any write
  readonly historyReferences?: (
    source: V1Source,
  ) => Promise<ReadonlyMap<number, readonly Reference[]>>; // ties an old record to its copy
  // what the history keeps of each old record whose words a later forget couldn't reach
  readonly historyPayloads?: (source: V1Source) => Promise<ReadonlyMap<number, JsonObject>>;
  readonly run: (source: V1Source, target: StagedStore) => Promise<ImportReport>; // old events
  readonly convert?: (source: V1Source, session: ConversionSession) => Promise<ConversionReport>;
  readonly verify: (source: V1Source, target: StagedStore) => Promise<readonly Mismatch[]>;
}
```

`run` belongs to `v1.history`. `convert` and `verify` belong to `v1.definitions`. `convert` acts
through v2's own operations, as you or as the assistant, so your rules judge each one and it lands
as if you had made it in the app. Nothing fires, sends or reaches outside while the import runs.

### The command

```text
--source <stopped v1 folder>  --key-file <v1 deployment key>  --fingerprint <checksums file>  --target <new store>  --target-key-file <v2 root key>  [--v1-config <v1's config.yaml>]

NIXIE_FILES_DIR        the folder that nixie start will use. Required, and empty or not there yet. NEW
NIXIE_OWNER_ZONE       needed when a v1 task's schedule reads in your zone
NIXIE_DEFINITIONS_DIR  v1's definitions folder, as v1 last read it. Unset it before nixie start

exit 0   imported. The report is on stdout as JSON, and nixie keeps it with the installation
exit 2   refused, with every reason found, and no store left behind
exit 64  bad arguments
exit 1   a crash
```

`--fingerprint` names the output of `sha256sum` over v1's `nixie.db` and `keys.db`, which you make
once v1 has stopped. The import refuses when either file differs from it, as it does today.

You run it from a checkout, because no published image holds `migration/`.

### What it refuses

Each refusal says what to do next, and nothing is left behind. The command checks all of this before
you start v2, because the log can't take an old event later.

- v1 is still running, is paused, or was stopped part-way through a restore or a forget.
- A task is part-way through its work, a card is open, or an action hasn't settled. Settle it in v1.
- A scheduled task has a message that it hasn't read, or its next time is snoozed. Let that time
  pass in v1.
- A task uses a tool that v2 has no match for. The refusal names both. Take the tool out in v1.
- The definitions folder is missing, or differs from what v1 last read.
- The key opens none of the records, or the two databases come from different moments.
- v1 is at another schema than the one the import reads.
- A table with rows has no importer and no written reason, or an importer's counts don't add up to
  the table's rows.
- The target exists already, or the files folder holds something.
- A locked entry of the vault has no recovery copy. The refusal names the entry, and you unlock it
  in v1 first.
- What an importer reads back from the new store differs from v1.

A record whose key is gone, with no forget that explains it, doesn't stop the import. It comes over
as lost, and the report lists it apart from what you forgot. A kind of record that the import
doesn't know stays in the history, and the report lists it too.

### What each area becomes

"Built" means that the importer exists. Every other importer comes with its feature's port.

| Area of v1                                                    | How it comes over                                                                                                                                                   | State                                              |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| Every record                                                  | an old event with its ID, its time and its place in the order                                                                                                       | built                                              |
| Conversation and model turns, memory, notebook, reminders     | old events of the v2 feature, tied to the records they came from, so a forget takes both                                                                            | built, but for the gaps below                      |
| Skills the assistant wrote                                    | the same                                                                                                                                                            | built                                              |
| Code files                                                    | the same, with their bytes in the files folder. Long output that v1 kept as a file stays off the Files page, as [code runs](scripts.md) says                        | bytes go in the store                              |
| Persona, prompts and your skills                              | `instructions.edit` and the skills operations, as you                                                                                                               | built, but for the gaps below                      |
| Tasks with a schedule                                         | `tasks.create`, as whoever made it. It counts on from the last time v1 handled, and keeps the ID of its last v1 task                                                | built, but for the gaps below                      |
| Tasks that are turned off                                     | the same, then `kernel.pause` with `only` set to the task                                                                                                           | to build                                           |
| Tasks that you keep open, and those that only a message wakes | `tasks.create` with `ongoing: true` and no `when`. It arrives resting, and its transcript opens with its brief, its messages and its last report                    | to build                                           |
| Tasks that have ended                                         | history alone                                                                                                                                                       | built                                              |
| Model profiles and roles                                      | `models.set-model` for a model that v2's list lacks, then `models.choose`, as you. [Models](models.md#what-comes-across-from-v1) has the rest                       | built, but for the parts that the models page adds |
| Rules                                                         | history alone, as v1 kept it. The report lists the ID and last change of each rule in force, and says that old records of the two block rules still name the places | the report's line is to build                      |
| Kept keys                                                     | `secrets.importKept`, which is built, called for the feature that uses each one                                                                                     | with their features                                |
| Google's sign-ins                                             | `secrets.importKept`, then old events of each account under its v1 ID. An account waits for you to sign in again, and one that was off stays off                    | built                                              |
| The vault's entries                                           | the vault's `importLocks`, then `secrets.importKept`, in one write. A locked entry stays locked, and the import never sees its value                                | with the vault                                     |
| The copies of the lock's key                                  | NEW: `importLocks` takes v1's copy for each passkey, under the passkey's new ID                                                                                     | with the vault                                     |
| Passkeys                                                      | old events of the devices service, with their public keys, when the address is the same                                                                             | to build                                           |
| Mail, texts, calls, Google                                    | old events of the v2 feature. The waits for mail and texts stay out                                                                                                 | with their features                                |
| MCP servers                                                   | an `mcp.connected` for each, as `needs-sign-in`. The report prints your corrections of tools for the settings file                                                  | with MCP                                           |
| Images, moments, projects, coding sessions                    | the same, with bytes in the files folder                                                                                                                            | with their features                                |
| The budgets of paid tools                                     | `spending.set-allowance`, as you. [Spending](spending.md#what-comes-across-from-v1) has the rest                                                                    | with spending                                      |
| Places, wallet                                                | the same                                                                                                                                                            | with their features                                |
| Widgets                                                       | the same, after the images importer, because a widget's pictures come from there under their v1 IDs. Its packages come from `device-packages/` in v1's folder       | with [wall screens](wall-screens.md)               |
| Leases, read models, search indexes                           | nothing. v2 builds its own                                                                                                                                          | built                                              |

The gaps in the importers that exist:

- The conversation importer leaves pictures and recordings in the history, where nothing shows them.
  Save each as a file, opened to the conversation, and name it on its message.
- The tasks importer drops a task's model, its skills, how it reports, its accounts and its own
  notes. Each has a field in [tasks](tasks.md). It also refuses a task that caps how often it uses a
  tool. v2 has no field for that, so drop the cap and name it in the report. Bring Google and the
  other accounts over first, then pass `accounts` as every account that the task's tools were held
  to, by its new ID.
- v1 holds each tool to its own accounts, and v2 holds the whole task. Where passing them all would
  let a tool use an account that it couldn't, or an account is gone, the task arrives paused and the
  report says why. When such a task has one time alone, the report gives it, because a one-off that
  is still paused then ends without running. When that time has passed, the report says to create
  the task again.
- The tasks importer refuses a task that you keep open, and leaves out one that only a message
  wakes. Create both with `ongoing: true` and no `when`, because such a task rests until its first
  message, and one without `ongoing` starts at once.
- The tasks importer makes one task of two that share a name. Give the second one a number.
- Pass every tool that v1's task had as `actions`, and `[]` for one that named none. It then has the
  clock alone, as in v1.
- A task that `readCarriedTask` gives opens no card. What its rules from v1 don't cover asks you, as
  in v1.
- The report says once how many code runs from v1 have no record of what they read. When you later
  forget a file that one of them read, what it printed stays until you forget that code run too.
- The reminders importer refuses the whole import while one repeating reminder is active. Bring over
  its name, its note, its schedule, the last 3 times it came and a snoozed next time, as in
  [reminders](reminders.md). The importer also joins the name and the note of every reminder into
  one text. Keep them apart.
- The memory importer reads the quote that an older fact was saved with, then drops it. Write it
  with the fact, as in [memory](memory.md).
- The notebook importer drops links to memories and moments, and refuses one that starts at an item
  of a list.
- The definitions importer drops your words for the summary. Bring them over as the prompt
  `compaction` of [instructions](instructions.md).
- It writes a whole prompt with `instructions.change`. That becomes `instructions.edit`, which takes
  one part, so a prompt with several parts is several edits, each with the version from the last
  one.
- It leaves out each skill that v1 kept from the conversation, and a task that names one loses it.
  Write the skill as well, then call `skills.switch` with `isOn: false`, as in [skills](skills.md).
- It runs after the tasks importer. Run it before, because `tasks.create` refuses a skill that it
  doesn't know. In a task's list, `devices:widgets` becomes `screens:widgets`, which comes with
  [wall screens](wall-screens.md).

Bring the vault over in one write, in this order. `importLocks` takes the locks and returns the IDs
of their keys, and `importKept` takes the values and names those keys as `sealed.keyID`. The
passkeys go before both, because each copy names one. [The vault's locks](vault-locks.md) says how a
locked entry opens afterwards.

The type of `build`, which each distribution's own function already nearly has:

```ts
type BuildForImport = (
  actors: Actors,
  parts: NixieParts & {
    // The ID and the last time of the task that the import makes next. Hand it to tasks.
    readCarriedTask: () => CarriedTask | null;
  },
) => {
  plan: HostPlan;
  imports: readonly Import[];
  close: () => Promise<void>; // NEW: today the command closes the search index by its name
};
```

- `verify` of the tasks importer refuses when a task didn't get the ID that it was given. So a
  distribution that forgets `readCarriedTask` can't move, and no rule misses its task.
- The import refuses when v1 holds rows of a feature that your distribution leaves out.

A port brings its importer as one package, `migration/v1-<feature>`, and changes the entries of its
tables in `v1-tables.ts`. The feature exports what the importer writes with from `./import`, as
memory and code do, so an import can't store a shape that the feature doesn't read. When the last
port lands, delete the class `no-feature-yet`. From then on, a table that nobody handles refuses the
import.

### Your rules

- An agent writes each v1 rule in force into the starter rules of your distribution, with v2's names
  for actions. That includes the rules made from a card, and leaves out those of a mandate, which
  end within a day.
- v2's actions are not v1's, so one rule can cover more or less than it did. You read the translated
  rules once, before the move.
- On the day, compare the report's list with the rules you translated. A rule that is new or changed
  since then is missing in v2 until you add it.
- A starter rule can name a task that has run in v1, because that task keeps its ID. Write a rule
  for any other single task in the app, after the move.
- When one of your rules asks before a task is created, the import leaves a card for that task. The
  report lists it as pending. Such a task gets a new ID when you approve it, counts its times from
  then, and doesn't make up the ones it missed. To keep the ID and the times, let your starter rules
  allow `tasks.create`.

### Files

- Write each file's sealed bytes through the same `FileStorage` that nixie runs with, and only then
  commit the event that names the file.
- `verify` reads the bytes back through it and compares them with v1's.
- The import writes no bytes into the store. Both deployment recipes set a files folder, and a nixie
  that has one never looks in the store.

### What the report holds

Every v1 table with its rows and what became of them, the records that are lost, what v2 couldn't
hold, what waits for your yes, and what to do by hand. You see things by ID, with no value and no
content. Each port adds its own lines to what you do by hand:

- set your name, your zone and the addresses nixie must not reach, each under its v2 setting;
- connect each model provider, sign in on each device, and turn notifications on there;
- set how long the conversation rests before the clock wakes it, your quiet hours and the sizes of
  memory, unless a port reads them from `--v1-config`;
- set what v1 read from its secrets file: the keys for search and images, the mailbox's token, and
  the Google client;
- add `https://<your nixie>/sign-in/return` to the Google client in Google's console, then sign in
  again to each Google account;
- add nixie's new return address, `https://<your nixie>/sign-in/return`, to the client that you
  registered on each MCP server, then press "Sign in". Without `--v1-config`, type each server's
  description again too, because v1 keeps it only there;
- delete the sandboxes that v1 left on the sandbox host, because nixie removes only those that it
  labelled. The report takes their names from v1's `sandboxes` table and sets the computer's apart.
  Keep that one until you are happy with the move, because going back to v1 needs it;
- keep v1 stopped. Two running copies would both answer your mail and use up each other's sign-ins;
- delete the v1 folder and its backups once you no longer need them. A forget in v2 doesn't reach
  them.

### When something goes wrong

| What happens                            | What you see                                                                                                                           |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| The import refuses                      | It removes the store and the files it made. Fix the reason and run it again                                                            |
| It crashes or the machine stops         | The store was never switched on, and every start refuses it. Delete the store and the files folder, then run it again                  |
| A reminder came due while nixie was off | It comes at the first start of v2 and says how late it is, under the same rules as after any stop                                      |
| v2 disappoints you after the move       | Stop v2 and start v1 again. It is as you left it, and knows nothing of what happened in v2. A sign-in that v2 renewed may need redoing |

## How it's built

Built today: the command for the standard distribution, every check on the source, the history, the
report, and the importers marked "built".

1. Write the bytes of files to the files folder, and drop the refusal of `NIXIE_FILES_DIR`.
2. Take any distribution's `build`, and split the import into `history` and `definitions` around its
   starter rules. Delete the importer that writes a copy of the base rules.
3. Replace `migration/v1-rules` with the list of rules in force. Move its table of v1's tool names
   to `v1-tasks`, which reads a task's tools with it.
4. Read v1's newest schema. It is at 133, and the import reads 132. Do this again before the move if
   v1 changes.
5. **Trial.** Import a copy of a real v1 store. Read the report, and settle each line that surprises
   you. Start the result only on a machine with no way out to the network, because it holds your
   real reminders and tasks. Open a locked entry there with a v1 passkey, because nobody has tried
   an old copy in v2 yet. Delete it afterwards.
6. Each port adds its importer, and closes the gaps listed above for its feature. Repeat the trial
   after the last one, with your translated rules.
7. **Move.** Settle what is open in v1, stop it, run the import, read the report, start v2 and take
   a first backup.
8. **Delete the code**, once you say that the move is good:
   - `migration/`, with the edges, ignores and scripts that name it;
   - every feature's and service's `src/import`, and the events and kernel entries that only an
     import calls, such as `importEvents`, `importedActors` and the `write` of an import;
   - the v1 stores under `apps/nixie/src/test-utils/fixtures` and the tests that import them.

   An imported event stays an ordinary event in your store. So what reads one stays too, such as a
   forget that follows a copy back to its old record.

**What proves it.** These tests exist and keep passing:
`migration/v1-import/src/run/run-import.test.ts` for the refusals, the kill part-way and the
untouched source; `migration/v1-cli/src/build-import-plan.test.ts` for reminders, tasks and sign-in
after a start; and `apps/nixie/src/test-utils/write-imported-journey-store.test.ts` for a whole
store. Its fixture holds marked words that v1 forgot, and no file of the new store may contain them.
The tests of converted v1 rules go with that code. Add these:

- `it writes the distribution's starter rules after v1's history, and signs a device in`
- `it reads an imported file from the files folder after a start`
- `it removes the files it wrote when the import refuses`
- `it lists each v1 rule in force and writes none`
- `it signs in with a v1 passkey, and opens a locked entry with it`
- `it shows a v1 picture in the message that brought it`
- `it brings a task over with its model, skills, accounts and report`
- `it brings over a skill that v1 kept from the conversation, turned off, and a task that names it`
- `it brings over a repeating reminder with a skipped next time, and it comes at the one after`
- `it shows the quote of an older fact`
- `it brings over a task that was turned off as paused`
- `it brings over a task that was kept open, and starts nothing until a message comes`
- `it refuses when the distribution gives a task another ID than v1's`

No journey in `bun verify` starts from an imported store. After the last trial, drive the main ones
on it by hand: read an old message, find an old memory, open an old file, cancel an imported
reminder, forget an imported note, and look for its words.
