# Import from v1

One offline command moves a stopped v1 into a new v2 store: the whole history, and each definition
turned into an ordinary v2 item. It refuses rather than lose something unsaid, and prints what it
moved, what it dropped and why. You then start v2 and go on talking to the same assistant. The
command and all that knows v1 go away afterwards.

## Behaviours

v1 has no import, so this table covers what each kind of v1 data becomes.

| v1 data                                                                                                                                                             | v2      | Reason for a change                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Every record, with its time and its order                                                                                                                           | kept    |                                                                                                                                                        |
| What was forgotten                                                                                                                                                  | kept    | It stays forgotten, and a lost key is listed as lost                                                                                                   |
| Conversation, memory, notebook, reminders, tasks, skills, instructions, rules, code files                                                                           | kept    | Each comes in with its feature                                                                                                                         |
| Mail, texts, calls, images, projects, moments, coding sessions, connections, tool servers, wall screens, the vault, the wallet, places, spending and backup history | kept    | The rows wait in the v1 source, and come in when their feature lands                                                                                   |
| Model profiles and roles                                                                                                                                            | kept    | Each role keeps its model when a provider offers it, and keys are pasted again. The report names each setting that has no home, such as a provider pin |
| Signed-in browsers and passkeys                                                                                                                                     | changed | You sign in again with a code, because sessions belong to the old server                                                                               |
| Notification sign-ups                                                                                                                                               | changed | Each browser asks again                                                                                                                                |
| Definitions in a Git repository                                                                                                                                     | changed | They become items in nixie, and the repository is no longer read                                                                                       |
| Allow rules                                                                                                                                                         | changed | Each waits for your yes, because a rule's words may cover more in v2. One you don't answer in time is not written                                      |
| Leases, read models and other derived rows                                                                                                                          | dropped | v2 builds its own                                                                                                                                      |

## In code

```text
nixie-v1-import --source <stopped_v1_folder> --key-file <v1_key> --fingerprint <sums_file>
                --target <new_store> --target-key-file <v2_root_key> [--v1-config <config.yaml>]
exit 0: imported, with the manifest as JSON
exit 2: refused, with every reason, and no store left behind
exit 64: bad arguments      exit 1: a crash
```

```ts
// Each area is one importer, and the import runs them in order.
interface FeatureImporter {
  readonly name: string;
  readonly tables: readonly string[]; // the v1 tables whose rows it accounts for
  readonly check: (source: V1Source) => Promise<readonly Refusal[]>;
  readonly historyReferences?: (
    source: V1Source,
  ) => Promise<ReadonlyMap<number, readonly Reference[]>>;
  readonly run: (source: V1Source, target: StagedStore) => Promise<ImportReport>;
  readonly convert?: (source: V1Source, session: ConversionSession) => Promise<ConversionReport>; // through v2's operations
  readonly verify: (source: V1Source, target: StagedStore) => Promise<readonly Mismatch[]>;
}

// NEW: a feature that lands after the move brings in its own rows, into a store already in use
await runLateImport({ source, target, importers: [v1Mail()] });
```

- Every row of every v1 table is imported, skipped with a reason, or listed as waiting for its
  feature. A row that is none of these refuses the import.
- The import refuses a v1 that is running, paused, held by a restore, or part-way through a forget.
  Finish each forget and resume v1 before you stop it. It also refuses a key that opens none of its
  records.
- Files stay in the store during the import, so `NIXIE_FILES_DIR` stays unset.
  `NIXIE_DEFINITIONS_DIR` names the folder of definitions, and `NIXIE_OWNER_ZONE` your time zone.
- The import never changes the v1 folder. You keep it until every feature you use has landed.
- Nothing fires, sends or asks during the import. A reminder that came due while nixie was off says
  that it is late.
- A failed import leaves a store that no start accepts.
- IDs stay, so a link in an old message still opens what it names.
- A trial on a copy of a real v1 store comes before the move. It shows records with no key, and
  kinds of record that the import does not know.

## Needs from the core

- **Start:** the call that makes a new store, runs imports while nothing fires, and turns it on in
  one commit, which it has.
- **Event log:** write old events with their own times and IDs, which it has for a new store.
- **Event log:** only for a move before every feature lands, add old events to a store in use. Their
  times come before events already there, and every projection reads events in log order.
- **Kernel:** act as you during an import, under the real rules, with nothing sent.
- **Secrets:** take a sealed value from an import, for the vault and the connections.

## Open choices

- **When do you move, if a feature you rely on hasn't landed?** The design moves once, after those
  features land, so the store never takes old events late. Moving earlier needs the late import
  above, and the core offers none.
