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
| Conversation, memory, notebook, reminders, tasks, skills, instructions, code files                                                                                  | kept    | Each comes in with its feature                                                                                                                         |
| Mail, texts, calls, images, projects, moments, coding sessions, connections, tool servers, wall screens, the vault, the wallet, places, spending and backup history | kept    | The rows wait in the v1 source, and come in when their feature lands                                                                                   |
| Model profiles and roles                                                                                                                                            | kept    | Each role keeps its model when a provider offers it, and keys are pasted again. The report names each setting that has no home, such as a provider pin |
| Signed-in browsers and passkeys                                                                                                                                     | changed | You sign in again with a code, because sessions belong to the old server                                                                               |
| Notification sign-ups                                                                                                                                               | changed | Each browser asks again                                                                                                                                |
| Definitions in a Git repository                                                                                                                                     | changed | They become items in nixie, and the repository is no longer read                                                                                       |
| Rules                                                                                                                                                               | changed | The import carries none and asks about none. You write them as the starter rules of your own distribution                                              |
| Backup repositories                                                                                                                                                 | changed | v2 backs up to new ones. The old ones stay as they are, for as long as you keep the old folder                                                         |
| Leases, read models and other derived rows                                                                                                                          | dropped | v2 builds its own                                                                                                                                      |

## In code

```text
nixie-v1-import --source <stopped_v1_folder> --key-file <v1_key> --fingerprint <sums_file>
                --target <new_store> --target-key-file <v2_root_key> [--v1-config <config.yaml>]
exit 0: imported, with the manifest as JSON
exit 2: refused, with every reason, and no store left behind
exit 64: bad arguments  exit 1: a crash
```

```ts
// Each area is one importer, and the import runs them in order. This is built.
interface FeatureImporter {
  readonly name: string;
  readonly tables: readonly string[]; // the v1 tables whose rows it accounts for
  readonly check: (source: V1Source) => Promise<readonly Refusal[]>;
  readonly historyReferences?: (
    source: V1Source,
  ) => Promise<ReadonlyMap<number, readonly Reference[]>>;
  readonly historyPayloads?: (source: V1Source) => Promise<ReadonlyMap<number, JsonObject>>; // what an old record keeps of its payload
  readonly run: (source: V1Source, target: StagedStore) => Promise<ImportReport>;
  readonly convert?: (source: V1Source, session: ConversionSession) => Promise<ConversionReport>; // through v2's operations
  readonly verify: (source: V1Source, target: StagedStore) => Promise<readonly Mismatch[]>;
}
```

```ts
// The import makes its nixie with the function that a start uses, so the real rules judge it.
await createInstallation(store, {
  clock,
  ids,
  keyRing,
  roles: ROLES,
  build: (actors) => {
    const nixie = buildNixie(actors, parts); // making the parts reaches nothing

    return { plan: nixie.plan, imports: [...nixie.imports, importV1({ source, importers })] };
  },
});

// Models come in through the choice you would make yourself. No key comes with them.
await session.act('owner', 'models.choose', { conversation, taskModels });
```

- Before the move, translate each v1 rule that is in force, those made from a card included, into
  the starter rules of your deployment's own distribution, and read them there once. v2 has other
  actions with other names, so the same words can cover more. nixie writes these rules as it makes
  the new store. On the day you move, look in v1 for rules added since. The old changes to v1's
  rules come in as history alone.
- Each blocked place comes over as an entry in [places](places.md), which alone keeps the list, so a
  forget of the entry reaches it. In the history, each change to the two block rules keeps who
  changed the rule, when, and whether a place was added or removed, without the list. The report
  counts them. The history then no longer says which place you once unblocked. The old records of a
  place that has no entry here come over without their words. A place can still stand in the answer
  to a call that a rule of blocked places stopped, until you forget that conversation. The report
  says so. Any other rule keeps its sentence, so a place that it names stays in the history when you
  forget the entry.
- Every row of every v1 table is imported, skipped with a reason, or listed as waiting for its
  feature. A row that is none of these refuses the import.
- The import refuses a v1 that is running, paused, held by a restore, or part-way through a forget.
  Finish each forget and resume v1 before you stop it. It also refuses a key that opens none of its
  records.
- Both recipes keep files in a folder, so the import writes them there. It takes `NIXIE_FILES_DIR`,
  writes each file's bytes before the store's write commits, and checks them through the same
  storage. Today's import writes them into the store and refuses the setting, so this must land
  before the move.
- `NIXIE_DEFINITIONS_DIR` names the folder of definitions, for this command alone. Take it away
  before you start nixie, which refuses a setting it doesn't know.
- The import writes today's stored shapes, so later releases open the store like any other.
- The import never changes the v1 folder. You keep it until every feature you use has landed.
- A forget in v2 reaches neither the v1 folder nor v1's backups, which keep the words and the keys
  that open them. The import's report says so, and tells you to delete both once you no longer need
  them.
- The report pairs each v1 setting with its v2 name, or says that it has none, such as
  `IMP_HOST_ADDRESSES` with `NIXIE_HOST_ADDRESSES` and `IMP_EGRESS_DENY` with `NIXIE_EGRESS_DENY`.
  It reads the names and prints no value.
- The report names what v1 may have left on the sandbox host, such as sandboxes whose names start
  with `code-run-`. nixie removes only the sandboxes that it labelled, so you delete those by hand,
  once.
- Nothing fires, sends or asks during the import. A reminder that came due while nixie was off says
  that it is late.
- Kept secrets come in through `secrets.importKept`, and locks through the vault's `importLocks`. A
  locked entry with no recovery copy stops the import, by name.
- IDs stay, so a link in an old message still opens what it names.
- A trial on a copy of a real v1 store comes before the move. It shows records with no key, and
  kinds of record that the import does not know. An early trial refused the store for records with
  no key that no forget explained, and for three kinds: `model.session_reset`, `task.routed` and
  `connection.picker_set`. Give each kind an importer or a reason to skip it, and decide whether a
  record with no key is listed as lost or stops the import.

**A crash half-way.** The store isn't turned on until the last importer has checked its work, so no
start accepts it. You delete it and run the import again. The v1 folder is as it was.

## Core designs it uses

- [Putting a distribution together](../core/distribution.md): one function builds nixie for a start
  and for an import.
- [Stored shapes](../core/stored-shapes.md): what an import may write.
- [Events and forgetting](../core/events-and-forgetting.md): old events with their own times, on a
  fresh store alone.
- [Model providers](../core/model-providers.md): which provider each v1 profile becomes.
- [The vault's locks](vault-locks.md): a locked password opens in v2 with its recovery code.

## Open choices

- **When do you move, if a feature you rely on hasn't landed?** The design moves once, after those
  features land, so the store never takes old events late.
