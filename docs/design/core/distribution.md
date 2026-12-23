# Putting a distribution together

- **Decision records:** [0057](../../decisions/0057-every-optional-feature-has-a-switch.md),
  [0064](../../decisions/0064-capabilities-decide-reach.md),
  [0070](../../decisions/0070-a-distribution-chooses-the-model-tools.md),
  [0077](../../decisions/0077-no-bridge-packages.md)

A distribution chooses the features, services and adapters that make one nixie, and joins them. This
design makes that one function that reads from top to bottom, with nothing filled in afterwards. The
app then holds only wiring and settings, and every piece of machinery sits in a package that another
distribution can use. A second, smaller distribution in the same repo proves it.

## Shape

```mermaid
flowchart LR
  env[environment] -->|readSettings| settings
  settings --> parts[adapters, clock, log]
  store[open store] -->|openInstallation| actors
  actors --> build["buildNixie(actors, parts)"]
  parts --> build
  build --> plan[the host's plan]
  plan -->|startHost| host[running host]
  host --> web[web server]
```

## Behaviours

| What v1 does                                                                     | v2      | v1 test to carry across, or the reason for a change                                          |
| -------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------- |
| Leaves out the parts of a feature that is off, and starts without what they need | kept    | `it leaves out a part whose feature is off`. The distribution leaves out the wiring          |
| Refuses a feature whose needed feature is off, and names both                    | changed | A missing port is a type error, so no release holds that mistake                             |
| Refuses an unknown key in the configuration, and names its path                  | kept    | `it loads a file with an unknown key inside a module’s section, and names its path`          |
| Warns about an unknown `NIXIE_` variable, and starts                             | changed | A misspelt deny list would go unnoticed, so the start refuses                                |
| Never prints a bad value, only the name of its setting                           | kept    | `it refuses a file that holds an unknown key and a bad value, and names only the bad value`  |
| Fills in the default of each setting that the deployment leaves out              | kept    | `it reads every section, with the default of each setting the file leaves out`               |
| Keeps the data of a feature that is turned off, and forgets it on request        | kept    | `it reads, erases and reports events of a kind whose feature is not installed`, which v2 has |
| Holds the queued work of a feature that is turned off                            | kept    | Its open card can only be rejected or dropped until the feature is back, as built            |
| Shows no tool, page or prompt words of a feature that is off                     | kept    | `it lists no group of a feature that is off`                                                 |
| Refuses a data folder on a network file system                                   | kept    | Built in the store's adapter                                                                 |
| Refuses a second nixie on the same data                                          | kept    | `it refuses a restore while a server runs on the data directory`                             |
| Starts parts in the order that they declare                                      | changed | The order is the order of lines in one function, and services start before workers           |

## Contracts

### One function, from top to bottom

Every start, install, import and test calls the same function. Each part is a `const`.

```ts
export function buildNixie(actors: Actors, parts: NixieParts) {
  const vault = secrets.create({/* … */});
  const log = scrubLog(parts.log, vault.scrubText);
  const signedIn = createDevices({ sessionKinds: listSessionKinds(actors), ...DEVICES });
  const threading = threads.create({
    operationsFor: (kind): readonly string[] => capabilities.forKind(kind), // made below
    // …the rest of its options
  });
  const readZone = threading.readZone;
  const chatting = createConversation({
    readZone,
    wordForUser: (wired, message): Promise<string | null> => running.wordForUser(wired, message),
  });

  const rules = createRules({
    consent: { ...CONSENT, you: actors.owner.id, isPresent },
    readZone,
    maxMandateHours: 24,

    // tasks is made below. Nobody calls a port before the host runs, so this is safe.
    readTask: async (wired, taskID): Promise<RuledTask | null> => {
      const grant = await tasks.readTaskGrant(wired, taskID);

      return grant === null ? null : { ...grant, actorID: actors.assistant.id };
    },
  });

  const tasks = createTasks({
    listTools: (): readonly TaskTool[] => pickTaskTools(capabilities, features),
    rules: { readProposal: rules.readTaskProposal, takeBack: rules.takeBackTask },
  });

  const running = agent.create({ buildSurface /* …, below */ });

  const features = [rules.feature, signedIn.feature, chatting.feature, tasks.feature] as const;
  const services = [timers.create({ readZone }), vault, threading, running] as const;

  // One row for every operation installed. A missing or unknown row is a type error.
  const capabilities = defineCapabilities<OperationsOf<typeof features, typeof services>>(features)(
    {
      'tasks.create': ['you', 'conversation'],
      'tasks.end': ['tasks'],
      // …
    },
  );

  const plan = {
    features,
    services,
    capabilities,
    policy: signedIn.guard(rules.policy),
    onAnswered: rules.recordAnswer,
    outbox: threading.outbox,
    network: withSecrets(parts.network, vault.unsealing),
    log,
    scrubText: vault.scrubText,
    ...LIMITS,
  };

  return { plan, imports: [starterRules(actors)], signedIn, threading, running };
}
```

A part that needs one made further down names it inside a function, as `readTask` does. That
function states its return type, or the compiler goes round in a circle and says so.

```ts
// The kernel module.
interface HostPlan {
  // …existing fields
  outbox: Outbox; // was a Deferred that the plan filled in. createDeferred goes
  log: Log; // see backup and health
}

// build gives the imports with the plan, so an import takes the actors as values too.
createInstallation(store, {
  clock,
  ids,
  keyRing,
  roles: ROLES,
  build: (actors) => buildNixie(actors, parts), // → { plan, imports }
});
```

### Starting

```ts
// apps/nixie, for nixie start. Each line is one call into a package.
const read = readNixieSettings(process.env); // below
if (read.kind === 'refused') return printRefused(read.lines); // exit 1, with nothing opened

const parts = openParts(read.settings); // makes the adapters, and reaches nothing
const listening = await serveStarting(parts.listen); // both health addresses answer from here on
const store = await openStore(parts.dataPath); // takes the writer lock
const installation = await openInstallation(store, parts); // copies the store before an upgrade
const outage = await readOutage(parts.dataPath);
const nixie = buildNixie(installation.actors, { ...parts, outage });
const host = await startHost(installation, nixie.plan);

await endRestoredSessions(host, installation.restoredFrom); // devices.sign-out-all, once for each copy
listening.attach(createWebServer(host, nixie));
startHeartbeat(parts.dataPath, parts.clock);
```

### Settings

```ts
const read = readSettings({
  env: process.env,
  prefix: 'NIXIE_',
  schema: nixieSettings, // a zod object, whose keys are the full names
  elsewhere: {
    NIXIE_BACKUP_DATA_PASSWORD: 'it belongs to the backup job, and nixie must not hold it',
  },
});
// → { kind: 'read', settings } or { kind: 'refused', lines }
```

```text
refused unknown-setting: nixie reads no setting named NIXIE_EGRES_DENY. Did you mean NIXIE_EGRESS_DENY?
refused unknown-setting: nixie reads no setting named NIXIE_SERVICE_HOST. Kubernetes adds it: set enableServiceLinks: false on the pod
refused bad-setting: NIXIE_PORT must be a port from 1 to 65535
```

These settings join the ones built. A deployment changes nothing else from outside.

| Setting               | Holds                                                                   | Left out                                            |
| --------------------- | ----------------------------------------------------------------------- | --------------------------------------------------- |
| `NIXIE_LISTEN`        | the address the server listens on                                       | `127.0.0.1`                                         |
| `NIXIE_ORIGIN`        | the address your browser opens                                          | needed once `NIXIE_LISTEN` isn't this machine alone |
| `NIXIE_LOCAL_ORIGINS` | origins on this machine that nixie may reach, each checked by the rules | none                                                |
| `NIXIE_BACKUP_DIR`    | the folder nixie shares with the backup job                             | no scheduled backups, and health says so            |
| `NIXIE_BACKUP_EVERY`  | how often a backup is staged, such as `1h`, or `off`                    | `1h`                                                |
| `NIXIE_LOG_LEVEL`     | the lowest level that is written                                        | `info`                                              |

### Tuning values

A package takes each value that someone may want to tune as an option. The distribution sets it in
one file.

```ts
// apps/nixie, limits.ts. What the kernel must be told, because it has no default of its own.
export const LIMITS = {
  whenUnknown: { read: 'fail', change: 'ask' },
  policyTimeoutMs: 5000,
  resultsKeptMs: 365 * DAY_MS,
} as const;
```

| The option                                                                                               | What the package does when it is left out                                     |
| -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| decides when nixie asks, stops, refuses or erases, such as `alwaysAsk`, `whenUnknown` or `resultsKeptMs` | has no default. It is required, or its absence means that nixie never does it |
| sets a pace or a size, such as a poll's interval or the number of slots                                  | has a default, written beside the option                                      |

### Regular tools and the script tool together

```ts
// Both read the same operations of the thread's capability, so no feature writes a line for either.
const buildSurface = (host: SurfaceHost) =>
  scripts.addTo(createToolSurface(host, toolOptions), { gate: skills.gate });

// scripts.feature joins the features, and scripts.run gets a row in the capabilities table.
```

Without `scripts.addTo`, the model has regular tools. The `tool-surface` design and
[scripts](scripts.md) own the two calls. This design owns that one distribution uses both.

### The small distribution

```text
apps/small/
  src/build-small.ts      the one function, with both kinds of tool and no rules feature
  src/parcels/            a feature of its own: it reads a carrier's page and books a redirect with a key
  src/decide.ts           its policy, in about 20 lines
  src/main.ts             install, start, enrol-code
  src/first-hour.test.ts  the story below
```

```ts
// Its whole policy. Rules are a feature, so a nixie can go without them.
const decide: Policy = (_wired, input) =>
  Promise.resolve(
    input.actor.id === actors.owner.id || !input.impact.changesData
      ? { kind: 'allow', reason: { text: 'Reads and your own actions run.', credits: [] } }
      : {
          kind: 'ask',
          reason: { text: 'A change asks.', credits: [] },
          expiresAtMs: input.atMs + 72 * HOUR_MS,
        },
  );
```

It installs the conversation, reminders, devices, backups and `parcels`, on the timers, threads,
agent and secrets services, with the web server and health. It leaves out rules, tasks, memory, the
notebook, skills, search, files and code.

**The first hour, as one test.** Install it on an empty folder and sign in with a code. Ask for a
reminder, and it arrives. Ask to redirect a parcel, and approve the card. The carrier's stand-in
gets the key, and the model never does. Do the same through `execute`. Stop nixie before the carrier
answers, start it again, and one redirect went out. Forget the message that asked. Back up, restore,
and resume.

## Constraints

### Assembly

- `buildNixie` declares each part with `const`. It holds no `let`, no assignment to a property, and
  no function whose job is to set something later. A lint rule, `nixie/assemble-once`, refuses the
  first two in the folder that builds a distribution.
- A package's create function never calls a port or a function it was given while it is being made.
  A break throws in the first test that builds the distribution, because the part it names isn't
  there.
- Making an adapter reaches nothing: no file, no process, no network. It opens at its first use or
  at the start. So install and import pass the same parts as a start, and no stand-in for "no model"
  exists.
- An option that a distribution may lack is `null`, never a stand-in that throws.
- A value that comes from the store, such as your time zone, is a port that is read at each use.
- What a caller reaches comes from the capabilities table alone. The names of features in a prompt
  and a task's list of tools are read from it when they are needed.
- The policy covers every action, whichever feature or tool asked for it.

### What the app may hold

- `apps/nixie` holds settings, wiring, the starter rules, prompt texts and the commands' arguments.
  It opens no file, socket or process itself, except its own entry point.
- A second distribution never copies a file of the first. When it would have to, the file moves to a
  package.

| Built in the app                                                                                  | Its home                                                                         |
| ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Backup, restore, the copy before an upgrade, the files folder, the heartbeat, the export's writer | the store's adapter, which then holds nixie's data folder                        |
| The web listener and the socket for host commands                                                 | one new adapter, `adapters/local-server`                                         |
| The contract of the host socket                                                                   | an entry of `libs/contract` of its own, so the web client's bundle leaves it out |
| The model's tools, and how messages read                                                          | the `tool-surface` package                                                       |
| The check of the encoder's folder                                                                 | the encoder's adapter                                                            |
| Reading the environment                                                                           | `libs/settings`                                                                  |
| Printed failures                                                                                  | the log, in [backup and health](backup-and-health.md)                            |

### Settings

- A start refuses before it opens the store when any non-empty `NIXIE_*` name is unknown. It prints
  every such name, sorted, and never a value.
- `install`, `start`, `backup`, `restore` and `export` refuse. `enrol-code` and `health` print the
  same lines and go on, because you may need them to get back in.
- An empty value counts as left out.
- A test build takes its own names out of the environment before it reads the settings.
- A feature, a service and an adapter never read the environment.

### What fails, and when

| The mistake                                                                                    | What stops it                                                                    |
| ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| An operation with no row, or a row for no operation                                            | a type error                                                                     |
| A feature's port left out                                                                      | a type error                                                                     |
| A port called while the parts are made                                                         | an error in the first test that builds the distribution                          |
| Two features with one name, a tool name used twice for one caller, a wake on a type nobody has | the start refuses, and names both                                                |
| An older store whose feature was left out                                                      | nothing. Its events stay, its waits go on when it is back, and a forget finishes |
| A brought feature with a mistake                                                               | that one is left out, and health shows why                                       |

### What arrives in the middle

| Arrives                | An install                                                                                        | A start                                                                                 |
| ---------------------- | ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| a forget               | can't: no one is signed in                                                                        | can't: the server answers no action until the host runs                                 |
| a pause                | can't                                                                                             | The hold is in the store. The host starts, and workers wait as they did                 |
| a crash or restart     | The store stays unfinished. The next install refuses the file by name, and a start refuses it too | The next start begins again. An upgrade's copy is taken once for each store and version |
| a silent service       | can't: install reaches nothing                                                                    | The sandbox host or the model may be down. The start goes on, and health shows it       |
| the same request twice | The second refuses, because a file is there                                                       | The second refuses, because the first holds the writer lock                             |
| an older store         | refuses it                                                                                        | copies it, upgrades it, then runs. A failure names the copy                             |

## Contracts shared with other pieces

| Contract                                                                   | Owner                                             | Who relies on it                                           |
| -------------------------------------------------------------------------- | ------------------------------------------------- | ---------------------------------------------------------- |
| `HostPlan`, `defineCapabilities`, `openInstallation`, `createInstallation` | the kernel                                        | every distribution                                         |
| A create function calls no port while it is made                           | this design                                       | every package                                              |
| `rules.policy`, `rules.recordAnswer` and the consent options               | [rules](rules.md)                                 | the distribution, which sets every option                  |
| `signedIn.guard` and the kinds of session                                  | [devices and taps](devices-and-taps.md)           | the plan's policy, and a column of the table for each kind |
| `withSecrets`, `openNetwork` and the denied ranges                         | [outside access](outside-access.md)               | the plan's network                                         |
| `buildSurface` and `wordForUser`                                           | the [agent](agent.md)                             | the distribution, and the conversation's own view          |
| The list of what needs you, and the web client's modules                   | the distribution                                  | [web server](web-server.md), notifications                 |
| `readSettings`                                                             | `libs/settings`                                   | both distributions, and the backup job for its own names   |
| Saved stores and the story                                                 | [events and forgetting](events-and-forgetting.md) | the standard distribution's tests                          |

## What other pieces asked for

| Need                                                                               | Answer                                                                                                                                             |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Start refuses an unknown `NIXIE_` variable, by name                                | Provided by `readSettings`                                                                                                                         |
| One log function, handed to the kernel, the services and the adapters              | Provided as `HostPlan.log` and an adapter's option. Its contract is in [backup and health](backup-and-health.md)                                   |
| One helper that finds and replaces text, for the notebook, skills and instructions | Provided as `libs/text-edit`: `applyTextEdits(text, edits)` gives the text, or the edit that matched nowhere or twice. It touches no core contract |
| A folder of text files for a code run: notes, pages and skills                     | Wiring. The code feature takes `textFiles` and `textFolders` as ports, and the distribution passes each feature's read                             |
| A reader for every open question, and a list of what needs you                     | Wiring. The kernel gives the read, and the distribution makes the list                                                                             |
| The rules' view of what is installed                                               | The kernel gives it inside the rules' own transaction, so the distribution passes nothing                                                          |

## Decisions

- **The distribution is the switch for a feature.** You turn a feature on by wiring it in.
  [0057](../../decisions/0057-every-optional-feature-has-a-switch.md)
- **One distribution offers regular tools and the script tool, from the same operations.** Neither
  the distribution nor a feature writes much for it.
  [0070](../../decisions/0070-a-distribution-chooses-the-model-tools.md)
- **A distribution is configuration and wiring.** It may be long, as long as it is thin.
- **A second distribution proves the architecture.**
- **Cautious defaults are the distribution's settings,** and never the architecture.
- **Features share no bridge package.** [0077](../../decisions/0077-no-bridge-packages.md)

## Designer's calls and assumptions

- **A port may name a part made further down.** Rules read a task and tasks propose rules, so one of
  them must come first. A type check of the real rules, tasks, threads and capabilities table passes
  written this way. Turned down: splitting the operation that grants a task its rules into a third
  feature, which adds a part to hide an order that nothing sees.
- **The start refuses an unknown name instead of warning.** A warning in a log goes unread until
  something is wrong. The cost is that an older release refuses a newer setting after you go back,
  and it says which one to unset.
- **The files beside the store stay in the store's adapter.** They exist for that one store, and no
  import rule changes. Turned down: a package for backups that does its own I/O, which needs two
  rules loosened.
- **The small distribution has a policy of its own and no rules feature.** That is the hardest test
  of whether consent is really the distribution's. Turned down: a copy of the standard one with
  fewer features, which would share its mistakes.
- **It has a feature of its own that goes outside with a key.** Sending, secrets, the network and a
  card meet in it before any large feature is ported. The MCP feature joins it once built, for tools
  that come and go.
- **It is a program, and nobody releases it.** You can install it from the repo and read it first
  when you write your own.
- **Assumes the kernel closes each service that started when a later one fails,** as its start does
  at the version this design was checked against. The builder ports the test of the app's own
  clean-up first, and deletes that clean-up when it passes.

## Accepted risks

- **A part named too early fails when the distribution is built, and not when it is typed.** The
  first test that builds it shows the line. No release can hold it.
- **A setting that Kubernetes adds stops the start once.** The line says what to change.

## Builder decides

- How `buildNixie` is split into files, as long as each returns its parts and fills nothing in.
- How close a name must be before the refusal suggests it.
- The stand-in for the carrier, and the order of the first hour.
- The names of internal functions, files and tests.

## Out of scope

- What each option of a package means. The package's own design says so.
- The container images and the deployment recipes, which the
  [deployment sketch](../features/deployment.md) covers.
- The words of the prompts and the starter rules.
