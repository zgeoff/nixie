# Putting a distribution together

- **Decision records:** [0057](../../decisions/0057-every-optional-feature-has-a-switch.md),
  [0064](../../decisions/0064-capabilities-decide-reach.md),
  [0070](../../decisions/0070-a-distribution-chooses-the-model-tools.md),
  [0077](../../decisions/0077-no-bridge-packages.md)

A distribution chooses the features, services and adapters that make one nixie, and joins them. This
design makes that one function that reads from top to bottom, with nothing filled in afterwards. The
app then holds only wiring and settings, and every piece of machinery sits in a package that another
distribution can use. A second, smaller distribution in the same repo proves it.
[Starting, stopping and settings](starting.md) covers what happens around that function.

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

| What v1 does                                                                     | v2      | v1 test to carry across, or the reason for a change                                                                                             |
| -------------------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Leaves out the parts of a feature that is off, and starts without what they need | kept    | `it leaves out a part whose feature is off`. The distribution leaves out the wiring                                                             |
| Refuses a feature whose needed feature is off, and names both                    | changed | A missing port is a type error, so no release holds that mistake                                                                                |
| Keeps the data of a feature that is turned off, and forgets it on request        | kept    | `it reads, erases and reports events of a kind whose feature is not installed`, which v2 has                                                    |
| Holds the queued work of a feature that is turned off                            | kept    | A send waits at the step it is at, as [sends](sends.md) says. Its open card can only be rejected or dropped until the feature is back, as built |
| Shows no tool, page or prompt words of a feature that is off                     | kept    | `it lists no group of a feature that is off`                                                                                                    |
| Starts parts in the order that they declare                                      | changed | The order is the order of lines in one function, and services start before workers                                                              |

## Contracts

### One function, from top to bottom

Every start, install, import and test calls the same function. Each part is a `const`, in this
order: the kernel's ports, the live feeds, the services with devices first, the features, the web
server.

```ts
export function buildNixie(actors: Actors, parts: NixieParts) {
  const ports = createKernelPorts(); // reads of the kernel, for parts made before it runs
  const live = createLiveFeeds({ clock: parts.clock });

  // A core service. It and the vault each take the other's calls, and neither imports the other.
  const signedIn = createDevices({
    sessionKinds: listSessionKinds(actors),
    origin: parts.origin,
    // The vault is made below.
    passkeyHooks: {
      onAdded: (wired, added): Promise<void> => vault.passkeyHooks.onAdded(wired, added),
      onEnd: (wired, passkeyID): Promise<void> => vault.passkeyHooks.onEnd(wired, passkeyID),
      readNeeds: (wired, passkeyID): Promise<readonly string[]> =>
        vault.passkeyHooks.readNeeds(wired, passkeyID),
    },
    ...DEVICES,
  });
  const vault = createVault({
    clock: parts.clock,
    isPasskeyLive: signedIn.isPasskeyLive,
    hasPasskeyEnded: signedIn.hasPasskeyEnded,
    readAskedAction: ports.readAskedAction,
    readActionWork: ports.readActionWork,
    opens: {}, // 'wallet.pay': (wired, input): Promise<readonly string[]> => wallet.readRefsToOpen(…)
  });
  const secretsService = secrets.create({
    alsoKnown: parts.mountedSecrets, // the host's own, such as the root key. Nothing stores them
    keyHolder: vault.keyHolder,
    browsers: {
      isSessionOpen: signedIn.isSessionOpen,
      sessionType: SESSION_SUBJECT_TYPE,
      returnURL: buildSignInReturnURL(parts.origin),
    },
  });
  const log = scrubLog(parts.log, secretsService.scrubText);
  const boxes = sandboxes.create({
    runtime: parts.sandboxRuntime,
    guestProxies: parts.guestProxies,
    scan: ({ url, headers, body, isPage }) =>
      secretsService.scanText(url, { shapes: !isPage, isAddress: true }) ??
      secretsService.scanText(headers, { shapes: !isPage }) ??
      secretsService.scanText(body, { shapes: !isPage }),
  });
  const threading = threads.create({
    operationsFor: (kind): readonly string[] => capabilities.forKind(kind),
    // …the rest of its options
  });
  const readZone = threading.readZone;

  const rules = createRules({
    consent: { ...CONSENT, you: actors.owner.id, isPresent: signedIn.isPresent }, // holds tapLevels
    readZone,
    maxMandateHours: 24,

    // tasks is made below. Nobody calls a port before the host runs, so this is safe.
    grants: {
      read: async (wired, subject): Promise<Grant | null> => {
        const grant = await tasks.readTaskGrant(wired, subject);

        return grant === null ? null : { ...grant, actorID: actors.assistant.id };
      },
    },
  });
  const tasks = createTasks({
    listTools: (): readonly TaskTool[] => pickTaskTools(capabilities, features, surfaces),
    time: TIME_OPERATIONS, // the time feature's own names, which every task keeps
    // null in an app whose tasks propose no rules
    rules: {
      readProposal: (wired, task, grant) =>
        rules.readGrantProposal(wired, task, { ...grant, actorID: actors.assistant.id }),
      takeBack: rules.takeBackGrant,
    },
  });
  const running = agent.create({ surfaces /* …, below */ });

  const services = [
    signedIn,
    secretsService,
    boxes,
    timers.create({ readZone }),
    threading,
    running,
  ] as const;
  const health = createHealth({
    clock: parts.clock,
    checks: listChecks(parts, { boxes, running, models, ports }),
  });
  const features = [rules.feature, tasks.feature, health.feature, vault.feature /* … */] as const;

  // One row for every operation installed. A missing or unknown row is a type error.
  const capabilities = defineCapabilities<OperationsOf<typeof features, typeof services>>(features)(
    {
      'tasks.create': ['you', 'conversation'],
      'tasks.end': ['tasks'],
      'devices.sign-out-all': ['host'],
      // …
    },
  );

  const plan = {
    ports,
    features,
    services,
    capabilities,
    policy: signedIn.guard(rules.policy),
    onAnswered: rules.recordAnswer,
    outbox: threading.outbox,
    network: withSecrets(parts.network, secretsService.unsealing),
    log,
    scrubText: secretsService.scrubText,
    // An event of the vault holds a part of a lock, which opens nothing once a piece is cut.
    scrubPayload: (event): JsonObject =>
      vault.canHoldSecret(event) ? event.payload : secretsService.scrubPayload(event),
    ...LIMITS,
  };
  type Operations = OperationsOf<typeof features, typeof services>;
  const serveWeb = (host: Host<Operations>) =>
    createHTTPTransport({ signedIn, live /* …, over host */ });

  return { plan, imports: [starterRules(actors)], health: health.status, serveWeb };
}
```

A part that needs one made further down names it inside a function, as `grants.read` does. That
function states its return type, or the compiler goes round in a circle and says so.

```ts
// The kernel module.
interface HostPlan {
  // …existing fields
  outbox: Outbox; // was a Deferred that the plan filled in. createDeferred goes
  log: Log; // see health and logs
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

`whenUnknown` says what happens when a service never answers. A read fails and says so, and a change
asks you, as [decision 0019](../../decisions/0019-never-retry-a-possibly-sent-action-blindly.md)
says.

### The tool sets a model uses

```ts
// Both tool sets use the same operations of the thread's capability, so no feature writes a line for either.
const execute = createExecuteSurface({ process, words, ownerName, readZone, clock, … });

agent.create({
  startsLoaded: STARTS_LOADED, // for every tool set. Each finds the rest in its own way
  surfaces: [createToolSurface(), execute.surface],
  // …
});
```

A tool set is one way for a model to use nixie's operations: the regular tools, or `execute` for
scripts. Each stands by itself, and none knows of another. To remove one, take it out of `surfaces`.
For `execute`, add `execute.feature` to the features and `execute.surface` to `surfaces`, or take
out both. nixie refuses to start with only one of the two, and says which is missing.

`execute` starts a script, `execute_result` reads one and `execute_stop` stops one. Only the execute
tool set shows them, always loaded, so the search of the regular tools never finds them. Each of the
three has its own row in the capabilities table: `scripts.run`, `scripts.result` and `scripts.stop`.
To give a thread all three, name it in each row. nixie refuses to start when the table lacks one of
the rows, and says which. When a row leaves the thread out, nixie starts, and the thread goes
without that tool. A task that is given `execute` gets the two others with it, because
`execute.surface` lists all three. Rules, cards and the log use the names in the table. A script
reaches what the thread that started it reaches. The `tool-surface` design and
[scripts](../../architecture/scripts.md) own the tool sets.

The standard distribution lists both, because it shows everything that nixie can do. The small one
lists `execute` alone. A test starts each app with the regular tools alone, with `execute` alone,
with both, and with a third tool set beside them.

### The small distribution

```text
apps/small/
  src/build-small.ts      the one function, with no rules feature
  src/surfaces/           its tool sets: execute alone
  src/parcels/            a feature of its own: it reads a carrier's page and books a redirect with a key
  src/decide.ts           its policy, in about 30 lines
  src/main.ts             install, start, enrol-code
  src/test-utils/start-first-hour.test.ts  the story below
```

```ts
// Its whole policy. Rules are a feature, so a nixie can go without them.
const runsFreely = new Set([actors.owner.id, actors.host.id, actors['sign-in'].id]);

const decide: Policy = (_wired, input) =>
  Promise.resolve(
    runsFreely.has(input.actor.id) || !input.impact.changesData || input.operation === 'scripts.run'
      ? { kind: 'allow', reason /* one for a script, one for the rest */ }
      : {
          kind: 'ask',
          reason: { text: 'A change asks.', credits: [] },
          expiresAtMs: input.atMs + 72 * HOUR_MS,
        },
  );
```

You get no card when a script starts, because a script only composes calls. You still get one for
each change that the script makes. In the standard distribution a script starts with no card too,
under the starter rule `allow-undoable-changes`, and your own ask or deny rule on `scripts.run`
wins. There, each change that a script makes meets the same rules as any other change.

The host and the sign-in actor reach only their own rows of the table, such as making a sign-in
code. Without them in the set, nobody could sign in.

It installs the conversation, reminders, backups, scripts, health and `parcels`, on the devices,
secrets, sandboxes, timers, threads and agent services, with the web server. It leaves out rules,
tasks, memory, the notebook, skills, search, files and code.

Pass the model in when you start it, with the sandboxes that the model and its scripts run in. The
program in `src/main.ts` passes neither, so each turn there waits for a model.

**The first hour, as tests.** Each of these starts on an empty folder and signs in with a code:

- Ask for a reminder, and it arrives. Ask to redirect a parcel, and approve the card. The carrier's
  stand-in gets the key, and the model never does. Forget the message that asked. Back up, restore,
  and resume.
- Each change goes through `execute`. Approve one card, for the change that the script makes. Stop
  nixie before the carrier answers, start it again, and one redirect went out.

## Constraints

### Assembly

- `buildNixie` declares each part with `const`. It holds no `let`, no assignment to a property, and
  no function whose job is to set something later. A lint rule, `nixie/assemble-once`, refuses the
  first two in the files that build a distribution.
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
  It opens no file, socket or process itself, except in its own entry point, `src/main.ts`, which
  passes in what the app's other code needs. The lint rule `nixie/open-in-entry` refuses an open
  anywhere else in the app. It finds an open by its name, so it misses one that code reaches through
  a value, such as a value that a function returns. The rule leaves out the programs that build or
  check the app and never run in it: the release build, the lists that CI compares, and CI's checks
  of the image.
- A second distribution never copies a file of the first. When it would have to, the file moves to a
  package.

| Built in the app                                                                                  | Its home                                                                         |
| ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Backup, restore, the copy before an upgrade, the files folder, the heartbeat, the export's writer | the store's adapter, which then holds nixie's data folder                        |
| Reading the root key, and opening or creating the data file                                       | the store's adapter                                                              |
| The web listener and the socket for host commands                                                 | one new adapter, `adapters/local-server`                                         |
| The transport and the live feeds                                                                  | the package of the [web server](web-server.md)                                   |
| The contract of the host socket                                                                   | an entry of `libs/contract` of its own, so the web client's bundle leaves it out |
| The model's tools, and how messages read                                                          | the `tool-surface` package                                                       |
| The check of the encoder's folder                                                                 | the encoder's adapter                                                            |
| Reading the environment                                                                           | `libs/environment`                                                               |
| Printed failures                                                                                  | the log, in [health and logs](health-and-logs.md)                                |

### What fails, and when

| The mistake                                                                                    | What stops it                                                                    |
| ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| An operation with no row, or a row for no operation                                            | a type error                                                                     |
| A feature's port left out                                                                      | a type error                                                                     |
| A 14-day wait set for an operation that nothing has                                            | a type error. With its feature in, the start refuses too, and names it           |
| `beforeUpgrade`, `endUpgrade` or `rootKeyTexts` left out                                       | a type error                                                                     |
| A root key that the secrets service never got, or a plan that scrubs with something else       | the start refuses, and says what to pass                                         |
| A port called while the parts are made                                                         | an error in the first test that builds the distribution                          |
| Two features with one name, a tool name used twice for one caller, a wake on a type nobody has | the start refuses, and names both                                                |
| A tool set without its feature, or a feature without its tool set                              | the start refuses, and names what is missing                                     |
| An older store whose feature was left out                                                      | nothing. Its events stay, its waits go on when it is back, and a forget finishes |
| A brought feature with a mistake                                                               | that one is left out, and health shows why                                       |

## Contracts shared with other pieces

| Contract                                                                    | Owner                                                    | Who relies on it                                           |
| --------------------------------------------------------------------------- | -------------------------------------------------------- | ---------------------------------------------------------- |
| `HostPlan`, `createKernelPorts`, `defineCapabilities`, `createInstallation` | the kernel                                               | every distribution                                         |
| A create function calls no port while it is made                            | this design                                              | every package                                              |
| `rules.policy`, `rules.recordAnswer`, `tapLevels` and the consent options   | [rules](rules.md)                                        | the distribution, which sets every option                  |
| `signedIn.guard`, `isPresent` and the kinds of session                      | [devices and taps](devices-and-taps.md)                  | the plan's policy, and a column of the table for each kind |
| `withSecrets`, `openNetwork` and the denied ranges                          | [outside access](outside-access.md)                      | the plan's network                                         |
| `GuestProxies`                                                              | [sandbox network](../../architecture/sandbox-network.md) | the `scan` line of `sandboxes.create`                      |
| `AgentSurface`, `agent.surfaces.use` and `wordMessage`                      | the [agent](agent.md)                                    | the distribution, each tool set, and threads               |
| `createLiveFeeds`, `createHTTPTransport`                                    | [web server](web-server.md)                              | the last lines of the function                             |
| Saved stores and the story                                                  | [stored shapes](stored-shapes.md)                        | the standard distribution's tests                          |

## Decisions

- **The distribution is the switch for a feature.** You turn a feature on by wiring it in.
  [0057](../../decisions/0057-every-optional-feature-has-a-switch.md)
- **The standard distribution offers the regular tools and `execute`, from the same operations, and
  the small one offers `execute` alone.** Neither distribution writes much for it.
  [0070](../../decisions/0070-a-distribution-chooses-the-model-tools.md)
- **A distribution is configuration and wiring.** It may be long, as long as it is thin.
- **A second distribution proves the architecture.**
- **Cautious defaults are the distribution's settings,** and never the architecture.
- **Features share no bridge package.** [0077](../../decisions/0077-no-bridge-packages.md)

## Designer's calls and assumptions

- **A port may name a part made further down.** Rules read what a task was given and tasks propose
  rules, so one of them must come first. A type check of the real rules, tasks, threads and
  capabilities table passes written this way. Turned down: splitting the operation that grants a
  subject its rules into a third feature, which adds a part to hide an order that nothing sees.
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

## Accepted risks

- **A part named too early fails when the distribution is built, and not when it is typed.** The
  first test that builds it shows the line. No release can hold it.

## Builder decides

- How `buildNixie` is split into files, as long as each returns its parts and fills nothing in.
- The stand-in for the carrier, and the order of the first hour.
- The names of internal functions, files and tests.

## Out of scope

- What each option of a package means. The package's own design says so.
- The words of the prompts and the starter rules.

## Build order

1. Add a plain `outbox` to the kernel, and drop `createDeferred`. Two tests of the timers package
   import it too.
2. Build `apps/small` with its policy and sign-in alone, and keep its first-hour test passing as
   each piece lands.
3. Turn `apps/nixie` into the one function, on the parts that exist, with the lint rule.
4. Move each row of the table above to its home, one at a time, with its tests.
5. Finish the first hour once scripts, secrets and sends are built.

**Write these tests first:**

- `it signs in to the small distribution with a host code, and asks nobody`
- `it builds the distribution with no file, process or network`

## Done when

- [ ] The first hour passes on the small distribution, which imports nothing from `apps/nixie`.
- [ ] `nixie/assemble-once` passes on both distributions.
- [ ] `apps/nixie` opens no file, socket or process outside its entry point, and a lint rule holds
      it.
- [ ] Leaving any one feature out of `apps/nixie` leaves a nixie that builds and starts, or a type
      error that names the port.
- [ ] Every v1 test named above passes on v2.
