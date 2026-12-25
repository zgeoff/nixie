# Features and operations

Every action in nixie runs an operation that a feature or the kernel declares. The model's tools,
the web client and the host's own commands each reach an operation through a capability, and the
kernel runs every action on one path: it parses the input, asks the policy, asks the user when the
policy says to, then prepares, applies and sends.

Put the facts of a domain in its feature: its input and output, its impact, the sentence that
describes one action, and the guidance the model reads. In the distribution, choose which features
run, wire each port a feature declares, and settle every consent question. Give each operation of a
new feature a row in the distribution's capabilities table that names who may run it, as
[step 4](#a-feature-from-start-to-end) says. The model then gets each operation whose row names
`conversation` or `tasks`. The web client can run each operation whose row names `you`, but shows it
only once you add a screen for it.

A capability is an actor's handle on a set of operations, which the distribution makes and narrows.
A port is a function that one part of nixie calls on another, not as an operation. The policy rules
on each action, and the standard distribution builds it from the user's rules. When a capability
names the work it was made for, such as a task run,
[a rejection lasts as long as that work](../decisions/0062-the-kernel-holds-mechanism.md#decision).

## Layers

A package imports only the layers its edges allow, as [the code layout](code-layout.md#edges) says.

| Layer        | Kind         | Holds                                                                                                                                               |
| ------------ | ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Kernel       | core         | the one action path: actions, rulings, questions and answers, capabilities, sends, actions under a caller's key, short IDs and the feature kit      |
| Core tier    | core         | storage, the event log, threads, timers, files, sandboxes, search, versions, settings and secrets, each a service or a helper that names no feature |
| Agent layer  | core         | the model loop that runs a feature's threads, and its contracts for context, the model's tools and harnesses                                        |
| Feature      | feature      | one domain's operations, tables, projections and workers                                                                                            |
| Adapter      | adapter      | one outside system behind a port that a feature or the core tier declares                                                                           |
| Distribution | distribution | the features it installs, the wiring between them, its policy, its configuration, and what it serves to the model and to clients                    |
| Client       | client       | a program that calls nixie only through the API contract                                                                                            |

The kernel holds mechanism and never a consent choice, so a cautious default, such as when to ask
the user, goes in the distribution's configuration and never in the kernel or a feature. Read
[0062](../decisions/0062-the-kernel-holds-mechanism.md) for the reason. The standard distribution's
starter rules allow reads and undoable changes inside nixie, and allow others by name, such as
cancelling a reminder. nixie asks before any other action, such as forgetting a note, unless the
user is the one who takes it. Declare `impact` truthfully, because the starter rules match on it.

## Operations

An operation needs `description`, `input`, `output`, `impact`, `describe` and `apply`.

- Write `description` for the model. It is the one place for when and how the model uses the
  operation, and the regular tool's description is this text, word for word.
- Write `describe` for the user. It draws the account of one action that a question shows, and the
  model never reads it.
- Write `describeRefusal` for the user and the model. It is the sentence that a client and the model
  read for a refusal. When the model needs other words, such as the tool to call next, give the
  refusal a `sentence` or `message` field, which the model reads instead.
- Declare `impact` truthfully, because the policy rules on it: whether the action changes data, can
  be undone, reaches an outside destination or widens access.
- Give each input field a `describe()` in the zod schema. The regular tool's input schema carries it
  to the model.
- Leave `toolName` out unless the default name won't do. The default is the operation name with `.`
  and `-` turned into `_`, so `water.log` becomes `water_log`.
- List in `content` the input fields that hold content, such as a message's text, which a rule must
  not read. Leave `content` out, and the policy treats every field as content.
- Read a record's content from its sealed event with `tx.readPayload`. To read several records, pass
  all their event IDs to one `tx.readPayloads`, and never call `tx.readPayload` in a loop, for the
  reason in [the event log](./event-log.md#what-the-root-key-protects). To read the current versions
  of several items of a versioned type, pass them all to the type's `readMany`. Call the type's
  `read` in a loop only when the loop stops early, so it opens no item past the one it stops at.
- Read the actions of one of the feature's own operations, newest first, with
  `tx.readOwnActions(operation, { limit })`.
- Read each hold on some work that was lifted since a time, such as a pause, with
  `tx.readPastHolds`. For work that the user let through a pause, it gives the whole pause. For the
  hold of a restored store, it names the copy that the store came from.
- Expect the kernel to count a subject as a source of a result when the operation wrote it, opened
  one of its payloads or attachments, whether one at a time or in a batch, or wrote or opened an
  event that copies it. It also counts each subject that an action read with `readOwnActions` drew
  on. A refused or failed result counts only what the action read. A forget of the subject also
  erases the results drawn from it, and the input of each action that wrote it. It leaves a result
  drawn only from the feature's own tables.
- Expect a forget to cut off each action still running when the forget commits, if it erases the
  action itself, or the action read an erased subject or its cause holds one. The action ends
  failed, the cause records no stop, and its next action runs. A forget never cuts off the action
  whose apply runs it.
- Forget an action with `tx.forget({ type: 'kernel.action', id })` only for the feature's own work:
  its cause names one of the feature's subjects, or shares one, such as the thread, with the action
  whose apply forgets. Any other action throws.
- Test whether an action can go ahead in the operation's one `check`, which reads the input and the
  store before the rules: return `invalid(field, message)`, or a refusal, which asks nobody. When
  something an action names in `uses` changes, call `tx.withdrawQuestions` for it, which
  [closes each card about it](./cards-and-answers.md#the-card-the-user-saw).
- Show in `describe` every field the user's answer depends on. The kernel draws `describe` again
  when the user answers a question, and answers `stale` when the drawing changed, so the user never
  approves something they didn't see. Set `basis` for a change that no field shows. Return words for
  an item that is gone, because activity keeps a new drawing if `apply` forgets one `describe` read.
- Mark a line of `describe` with `isPrivate` to show its label alone until the user opens it, and
  keep the line's words out of the card's sentence. Name the argument behind an editable private
  line in `content` when the operation declares `content`. Read what the user changed on the card
  from `tx.action.edits`, and when they last opened private words about one of the feature's own
  subjects with `tx.readPrivateOpenedAtMs`.
- Write state only by appending the feature's own events, from an operation's `apply`, a port or a
  worker. A projection turns them into the feature's tables in the same transaction, so a rebuild
  from the log gives the same rows.

Start refuses a host whose features break a naming rule, and says which:

- A feature name is lowercase letters and digits, starting with a letter, and none of the reserved
  names `events`, `kernel`, `sqlite`, `storage` and `system`.
- An operation's name is `<feature>.<action>`, with the action in lowercase words joined by hyphens.
- A subject's type is `<feature>.<subject>`, and an event kind is `<feature>.<event>`. The subject,
  the event and a worker's name are each lowercase words joined by hyphens.
- A subject's `shortIDPrefix` is three lowercase letters that no other subject uses, and never `act`
  or `qst`, which the kernel holds. Its short IDs read like `drk_3k9a`.

A tool name starts with a letter and holds lowercase letters, digits and underscores, at most 64
long. The kernel refuses a capability that reaches two operations with the same tool name. Name each
table `<feature>_*`, and add migrations only at the end of the feature's list, because the store
records a checksum of each one and refuses an edited migration.

## A feature from start to end

This invented feature logs glasses of water.

```ts
import { defineFeature, done, parseStored } from '@heynixie/kernel';
import { z } from 'zod';

interface WaterTables {
  readonly water_glasses: { readonly event_id: string; readonly glasses: number };
}

export function water() {
  const kit = defineFeature<WaterTables>()({
    name: 'water',
    subjects: { drink: { shortIDPrefix: 'drk', forget: 'plain' } },
    migrations: [
      {
        name: 'create-glasses',
        up: (db) =>
          db.schema
            .createTable('water_glasses')
            .addColumn('event_id', 'text', (column) => column.primaryKey())
            .addColumn('glasses', 'integer', (column) => column.notNull())
            .execute(),
      },
    ],
  });

  const glasses = kit.projection({
    name: 'glasses',
    version: 1,
    kinds: ['water.drank'],
    reset: async (db) => {
      await db.deleteFrom('water_glasses').execute();
    },
    apply: async (db, event) => {
      const data = parseStored('water.drank', z.object({ glasses: z.number() }), event.data);

      await db
        .insertInto('water_glasses')
        .values({ event_id: event.eventID, glasses: data.glasses })
        .execute();
    },
    forget: async (db, event) => {
      await db.deleteFrom('water_glasses').where('event_id', '=', event.eventID).execute();
    },
  });

  const log = kit.operation({
    description: 'Logs glasses of water the user drank. Use it when the user says they drank some.',
    input: z.strictObject({ glasses: z.number().int().positive().describe('How many glasses.') }),
    output: z.strictObject({ total: z.number() }),
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: (input) => ({
      sentence: 'Log water',
      fields: [{ label: 'Glasses', value: String(input.glasses) }],
    }),
    apply: async (tx, input) => {
      await tx.append({
        kind: 'water.drank',
        subject: tx.newSubject('water.drink'),
        copies: [],
        payload: { glasses: input.glasses },
      });

      const row = await tx.db
        .selectFrom('water_glasses')
        .select((eb) => eb.fn.sum<number>('glasses').as('total'))
        .executeTakeFirstOrThrow();

      return done({ total: Number(row.total) });
    },
  });

  return { feature: kit.feature({ operations: { 'water.log': log }, projections: [glasses] }) };
}
```

A projection receives each event with its opened payload as `data`. Test the feature beside it on
the real kernel. `startTestHost` from `@heynixie/kernel/test-utils` starts the feature over a test's
own SQLite store, with a policy that allows every action unless the test passes one:

```ts
test('it adds each logged glass to the total', async () => {
  const testHost = await startTestHost({ features: [water().feature] });
  const you = testHost.capability();

  await you.act('water.log', { glasses: 2 });
  const result = await you.act('water.log', { glasses: 1 });

  expect(result).toMatchObject({ kind: 'done', value: { total: 3 } });
});
```

To install the feature:

1. Give the package a `package.json` named `@heynixie/water` with a `description`. Find what a
   feature may import in [the code layout](code-layout.md#edges).
2. Add the feature to the `features` list that `buildNixieFeatures` returns in
   `apps/nixie/src/start/build-nixie-features.ts`, and list `@heynixie/water` in
   `apps/nixie/package.json`.
3. Run `bun install`, `bun run package-map`, `bun run schema:revisions` and
   `bun run contract:operations`, and commit `bun.lock`, the code layout,
   `apps/nixie/src/schema/revisions.txt` and `apps/nixie/web/operations.ts`.
4. Add a row for each operation to the capabilities table in
   `apps/nixie/src/start/build-nixie-capabilities.ts`, such as `'water.log': ['you']`. The start
   refuses a table that misses an installed operation. To let the assistant run the operation, add
   `conversation` to its row, and add `tasks` to let a task use it as a tool. The model finds the
   tool with a search, and the function that a script calls with `nixie.scripts.help`. To give the
   model both from the start of each transcript, add the operation to `STARTS_LOADED` in
   `apps/nixie/src/loop/constants.ts`. Prove the model gets the tool with `startAssistantTestHost`
   from `apps/nixie/src/loop/test-utils/`: post a message, and check that the scripted model's first
   request lists the tool.
5. Add the feature's part of the story to `STORY_PARTS` in
   `apps/nixie/src/saved-stores/test-utils/`. The part runs each operation and worker that writes
   events, and names the operations that read them. For a kind that no story can write, give the
   reason in `UNWRITTEN_KINDS`. Then run `bun run stores:save`, and commit
   `apps/nixie/saved-stores/`.

## Wiring between features

Keep each feature free of every other feature, which the [boundary checks](code-layout.md#edges)
enforce. When a feature needs another's help, it declares the port it needs in its own types, and
the distribution passes an implementation in. Use `kit.port` to make a port that writes. It runs in
the caller's transaction and appends only the implementing feature's own events, which that
feature's projection turns into its own tables. When the implementation returns `declined`, the
kernel rolls back only those writes and hands the declined value to the caller.

To bring outside input into a feature that has no operation for it, give the feature a write port,
and call it from the distribution through `host.writePorts`. That call runs in one transaction and
records no action, so no capability or model tool can make it. For a read that leaves no action,
such as a session check, make a port with `kit.readPort` and call it through `host.readPorts`.

To send a message to another feature's thread, such as a reminder into the conversation, list
`threads.messages.use` from `@heynixie/threads` in the feature's `uses`. Call its `deliver` in the
same transaction as the change the message tells of, so a crash keeps both or neither. To have a
model run a feature's own threads, list `agent.modelThreads.use` from `@heynixie/agent`.

To make a feature's records searchable, list `search.use({ declarations })` from `@heynixie/search`
in the feature's `uses`, naming its event kinds and the text each gives for keywords and meaning.
Search feeds the use's index and runs its encode worker in the feature's transactions, so the
vectors are its [derived attachments](event-log.md#derived-attachments) and a forget takes them.

A feature's own code runs with full access to that feature's scope, also when a service calls it. A
service declares in `access` what it takes of a using feature's transactions, and the kernel refuses
the rest. A service that runs code the feature wrote, such as a timer's handler, declares
`feature-code`, and review checks each one that does. The feature's author writes nothing for this.

A service can bring a check of its own in `guard`, such as whether the device that asks is still
signed in. The kernel asks it before the distribution's policy. Turning the service on turns the
check on.

## Configuration

Each value of configuration has one owner.

- The distribution reads what the host needs to open and serve, such as `NIXIE_DATA_PATH`, from the
  settings file and the environment once, before the store opens. It refuses a value it can't read.
  For a name it doesn't know, it logs a warning and starts.
- A feature that keeps a value the user changes while nixie runs declares it with `settingsFor` from
  `@heynixie/settings`, and changes it through its own operation. The wording the model reads stays
  with the feature, and each change leaves an audit line.
- A feature declares each credential with `secrets.use`. The secrets service keeps the value and
  renews each sign-in on its own schedule, whether or not a feature uses it. The feature passes a
  sealed secret to a fetch, a socket or a page, and only the secrets service opens it, as the
  request leaves and only for the secret's sites. Read
  [0076](../decisions/0076-settings-and-secrets-are-two-stores.md) for the reason.
- A feature that needs the user to sign in to an account in the browser declares that sign-in with
  `secrets.signIns.use`. The secrets service takes the return and keeps the token. The feature hears
  how the sign-in ended, and never sees the code or the token.
