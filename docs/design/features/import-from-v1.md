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
  args: process.argv.slice(2),
  env: process.env,
});
```

```ts
// Inside runV1Import, in migration/. NEW: today it is tied to the standard distribution.
const v1 = await openV1Import({ source, importers }); // every check on the v1 folder, before a write

await createInstallation(store, {
  // …clock, ids, keyRing, roles, and importedActors: you and the assistant
  build: (actors) => {
    const nixie = build(actors, parts); // reaches nothing outside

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
  readonly run: (source: V1Source, target: StagedStore) => Promise<ImportReport>; // old events
  readonly convert?: (source: V1Source, session: ConversionSession) => Promise<ConversionReport>;
  readonly verify: (source: V1Source, target: StagedStore) => Promise<readonly Mismatch[]>;
}
```

`run` belongs to `v1.history`. `convert` and `verify` belong to `v1.definitions`. `convert` acts
through v2's own operations, as you or as the assistant, so your rules judge each one and it lands
as if you had made it in the app. Nothing fires, sends or reaches outside while the import runs.

## What changes from v1, and why

v1 has no import. This is what looks different to you after the move. Everything else that v1 kept
comes over as it was, including what you forgot, which stays forgotten.

| In v1                                       | After the move                                                                                                                                                  |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Your rules, from files, the app and cards   | They are the starter rules of your own distribution. An agent translates them before the move, and you read them there once. No card asks you about an old rule |
| Persona, prompts and skills in a repository | They are items in nixie, which you change in the app or through the assistant. nixie no longer reads the repository                                             |
| Model profiles and roles                    | Each role keeps its model when v2 has the provider. You connect each provider again, because the import brings no model key                                     |
| Signed-in browsers and passkeys             | You sign in with a code from the host and add your passkeys again, because the old ones belong to the old server                                                |
| Locked passwords and cards                  | They stay locked. You open them once with your recovery code, and then with a passkey that you added in v2                                                      |
| Browsers that get notifications             | Each one asks you again                                                                                                                                         |
| Backups                                     | v2 backs up to a new place. v1's backups stay where they are                                                                                                    |

## What shouldn't come along

- **The recorded bodies of model requests.** They are v1's optional debugging log. v2 keeps its own
  copies of requests, in another shape.
- **The numbered links and stored pages of web fetch, and the counts of searches.** They serve a
  model session that ends with v1. The words that the assistant read stay in the history.
- **The records of exports to Git, and the list of v1's backups.** v2 has no such repository, and
  can't open those backups.
- **The holds, raises and stops of v1's model gateway.** v2 has no gateway to apply them to.
- **v1's suggested rules, and the counts of how often a rule fired.** They speak of rules that v2
  doesn't have. The changes you made to your rules stay readable in the history.

Each one stays in the report with its count of rows and this reason.

## Choices only you can make

**Does the move wait until every feature you use is there?** My pick is yes. The log takes old
events only while the store is new, so nothing can be added after the move. A feature that lands
later would start empty.

## The detail a builder needs

### The command

```text
--source <stopped v1 folder>  --key-file <v1 deployment key>  --fingerprint <sha256sum of both databases>
--target <new store>  --target-key-file <v2 root key>  [--v1-config <v1's config.yaml>]

NIXIE_FILES_DIR        the folder that nixie start will use. Required, and empty or not there yet. NEW
NIXIE_OWNER_ZONE       needed when a v1 task's schedule reads in your zone
NIXIE_DEFINITIONS_DIR  v1's definitions folder, as v1 last read it. Unset it before nixie start

exit 0   imported. The report is on stdout as JSON, and nixie keeps it with the installation
exit 2   refused, with every reason found, and no store left behind
exit 64  bad arguments
exit 1   a crash
```

You run it from a checkout, because no published image holds `migration/`.

### What it refuses

Each refusal says what to do next, and nothing is left behind.

- v1 is still running, is paused, or was stopped part-way through a restore or a forget.
- A task is part-way through its work, a card is open, or an action hasn't settled. Settle it in v1.
- The key opens none of the records, or the two databases come from different moments.
- The files differ from the fingerprint, before the import or at its end.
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

| Area of v1                                                 | How it comes over                                                                                                    | State                 |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | --------------------- |
| Every record                                               | an old event with its ID, its time and its place in the order                                                        | built                 |
| Conversation and model turns, memory, notebook, reminders  | old events of the v2 feature, tied to the records they came from, so a forget takes both                             | built                 |
| Skills the assistant wrote                                 | the same                                                                                                             | built                 |
| Code files                                                 | the same, with their bytes in the files folder                                                                       | bytes go in the store |
| Persona, prompts and your skills                           | `instructions.change` and the skills operations, as you                                                              | built                 |
| Tasks with a schedule                                      | `tasks.create`, as whoever made it. It counts on from the last time v1 handled, and keeps the ID of its last v1 task | built                 |
| Tasks without a schedule                                   | history alone, because their work is over                                                                            | built                 |
| Model profiles and roles                                   | `models.choose`, as you                                                                                              | built                 |
| Rules                                                      | history alone. The report lists the ID and last change of each rule in force                                         | to change             |
| Kept keys and sign-ins                                     | `secrets.importKept`, which is built, called for the feature that uses each one                                      | with their features   |
| The vault's entries                                        | the same, through the vault's `./import`. A locked entry stays locked, and the import never sees its value           | with the vault        |
| Mail and its wake rules, texts, calls, Google, MCP servers | old events of the v2 feature                                                                                         | with their features   |
| Images, moments, projects, coding sessions                 | the same, with bytes in the files folder                                                                             | with their features   |
| Places, wallet, spending, wall screens                     | the same                                                                                                             | with their features   |
| Leases, read models, search indexes                        | nothing. v2 builds its own                                                                                           | built                 |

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
  report lists it as pending.

### Files

- Write each file's sealed bytes through the same `FileStorage` that nixie runs with, and only then
  commit the event that names the file.
- `verify` reads the bytes back through it and compares them with v1's.
- The import writes no bytes into the store. Both deployment recipes set a files folder, and a nixie
  that has one never looks in the store.

### What the report holds

Every v1 table with its rows and what became of them, the records that are lost, what v2 couldn't
hold, what waits for your yes, and what to do by hand. You see things by ID, with no value and no
content. What to do by hand is:

- set your name, your zone and the addresses nixie must not reach, each under its v2 setting;
- connect each model provider, sign in on each device, and allow notifications there;
- delete the sandboxes that v1 left on the sandbox host, such as those whose names start with
  `code-run-`, because nixie removes only sandboxes that it labelled;
- keep v1 stopped. Two running copies would both answer your mail and use up each other's sign-ins;
- delete the v1 folder and its backups once you no longer need them. A forget in v2 doesn't reach
  them, and they hold both the words and the keys.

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
   real reminders and tasks. Delete it afterwards.
6. Each port adds its importer. Repeat the trial after the last one, with your translated rules.
7. **Move.** Settle what is open in v1, stop it, take the fingerprint, run the import, read the
   report, start v2 and take a first backup.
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

No journey in `bun verify` starts from an imported store. After the last trial, drive the main ones
on it by hand: read an old message, find an old memory, open an old file, cancel an imported
reminder, forget an imported note, and look for its words.
