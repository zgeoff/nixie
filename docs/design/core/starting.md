# Starting, stopping and settings

- **Decision records:** [0079](../../decisions/0079-a-restored-store-starts-held.md)

`nixie start` reads its settings, refuses what it doesn't know, opens the store and serves. Health
answers from the first moment, and nothing else answers until the start has finished. A stop lets
work under way finish. Each step is one call into a package, so another distribution starts the same
way.

## Shape

```mermaid
flowchart LR
  env[environment] -->|readSettings| parts[adapters]
  parts -->|serveStarting| health[health answers]
  health --> store[open store and installation]
  store -->|buildNixie| host[startHost]
  host -->|sign-out-all after a restore| attach[attach the web server]
```

## Behaviours

v2 does every row, except where a row says otherwise. The tests named are v1's, and v2 covers them
under its own titles.

| What v1 does                                                                           | v2      | v1 test, or the reason for a change                                                          |
| -------------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------- |
| Names a bad setting without printing its value                                         | kept    | None in v1                                                                                   |
| Fills in the default of each setting that the deployment leaves out                    | kept    | `it reads every section, with the default of each setting the file leaves out`               |
| Refuses a data folder on a network file system                                         | kept    | Built in the store's adapter                                                                 |
| Refuses a second nixie on the same data                                                | kept    | `it refuses a second process while the first is frozen, and the first resumes after SIGCONT` |
| On a stop, starts nothing new and lets each step under way commit for up to 30 seconds | kept    | `it stops claiming steps on SIGTERM, lets the turn in flight commit and exits 0`             |
| Warns at the start when no rule is in force                                            | dropped | The standard distribution installs starter rules, and the cards show what they ask           |

## Contracts

### Starting

```ts
// apps/nixie, for nixie start. Each line is one call into a package.
const read = readNixieSettings(process.env);
if (read.kind === 'refused') return printRefused(read.lines); // exit 1, with nothing opened

const parts = openParts(read.settings); // makes the adapters, and reaches nothing
// health answers from here on, all else 503. A second nixie or a taken port refuses here
const listening = openedOrExit(await serveStarting(parts.listening));
const outage = await readOutage(parts.dataPath, parts.clock.now()); // before the store opens
const { store, keyRing, rootKeyTexts } = openedOrExit(
  await openInstalledStore(parts, { log: parts.log }), // reads the root key, and takes the writer lock
);
const upgrade = createUpgradeCopy(store, parts);
// openedOrExit logs a refusal, closes what was opened and exits 1.
const opening = await openInstallation(store, {
  keyRing,
  clock: parts.clock,
  ids: parts.ids,
  roles: ROLES,
  // Each is required. An app that wants no copy says null
  beforeUpgrade: upgrade.before,
  endUpgrade: upgrade.end,
  rootKeyTexts, // each form of the root key. startHost refuses a plan that doesn't scrub them
});
const installation = openedOrExit(opening);
// The secrets service's alsoKnown is parts.mountedSecrets, a set that grows. Add to it, and never copy it
for (const text of rootKeyTexts) parts.mountedSecrets.add(text);
const nixie = buildNixie(installation.actors, { ...parts, outage });
const { host } = openedOrExit(await startHost(installation, nixie.plan));

await openConversation(host); // so a feature can write to it before you do
const signOutAll = (once: string) => hostCommands.act('devices.sign-out-all', {}, { once });
openedOrExit(await endRestoredSessions({ restoredFrom: host.restoredFrom, signOutAll }));
listening.attach({
  web: serveWeb(nixie, io), // the feeds, the clock, the address and the log
  health: nixie.health,
  commands: openHostCommands(host), // the host actor's column, for the socket
});
startHeartbeat({ dataPath: parts.dataPath, clock: parts.clock, onError: logHeartbeatFailure });
```

`serveStarting` and the socket for host commands are in `adapters/local-server`, which the
[web server](web-server.md) describes.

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
// → { kind: 'read', settings } or { kind: 'refused', lines, settings }
// A refused read takes each refused setting as left out, for a command that goes on.
```

```text
refused unknown-setting: nixie reads no setting named NIXIE_LISEN. Did you mean NIXIE_LISTEN?
refused unknown-setting: nixie reads no setting named NIXIE_SERVICE_HOST. Kubernetes adds it: set enableServiceLinks: false on the pod
refused bad-setting: NIXIE_PORT must be a port from 1 to 65535, or 0 for any free port
```

A deployment changes these from outside, beside the settings of the data folder, the files, your
name and time zone, the network, the model, the sandbox host, the web client's folder, the search
encoder and the quiet time after which the conversation wakes:

| Setting                        | Holds                                                                                   | Left out                                                                                  |
| ------------------------------ | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `NIXIE_LISTEN`                 | the address the server listens on, with no port. `NIXIE_PORT` stays the port            | `127.0.0.1`                                                                               |
| `NIXIE_ORIGIN`                 | the address your browser opens                                                          | `http://localhost:<port>`, and refused when `NIXIE_LISTEN` isn't this machine alone       |
| `NIXIE_LOCAL_ORIGINS`          | origins on this machine that nixie may reach, each checked by the rules                 | none                                                                                      |
| `NIXIE_MODEL_BASE_URL`         | the address of your own model server                                                    | the address of the provider that lists the model. When none does, nixie refuses the start |
| `NIXIE_MODEL_CONTEXT_WINDOW`   | the context window of the model on your own server, in tokens                           | the window that the provider lists. For your own server, nixie refuses the start          |
| `NIXIE_MODEL_WITHIN`           | the private network that the name of your own model server resolves in                  | none, and a private IPv4 address names itself                                             |
| `NIXIE_MODEL_SEES_PICTURES`    | `yes` when the model on your own server takes pictures                                  | `no`, and the model reads a marker for each picture                                       |
| `NIXIE_READER_TOKENS`          | the file of read-only tokens, each 32 to 200 characters on its own line                 | none                                                                                      |
| `NIXIE_PASSKEY_WINDOW_MINUTES` | how many minutes one passkey tap covers the browser it was given in                     | `10`                                                                                      |
| `NIXIE_BACKUP_DIR`             | the folder nixie shares with the backup job                                             | no backups, and health says so                                                            |
| `NIXIE_BACKUP_EVERY`           | how often a backup is staged, such as `1h`, or `off` for no backups at all              | `1h`                                                                                      |
| `NIXIE_LOG_LEVEL`              | the lowest level that is written                                                        | `info`                                                                                    |
| `NIXIE_REQUEST_COPIES_DIR`     | the folder for copies of model requests, outside the files folder and the backup folder | nixie offers to keep none                                                                 |

The settings of suggested rules, mandates and cards are in the
[rules sketch](../features/rules.md#settings).

## Constraints

### Settings

- A command refuses before it opens the store when any non-empty `NIXIE_*` name is unknown. It
  prints every such name, sorted, and never a value.
- A command refuses a value nixie can't read the same way. It prints those lines after the unknown
  names, and never the value.
- The schema requires no setting, so a command can go on with what was read. Each command checks for
  the settings it needs, and `start` alone checks that the model's settings fit together.
- `install`, `start`, `backup`, `stage-backup`, `restore` and `export` refuse. `enrol-code`,
  `sessions`, `session-label`, `passkeys`, `health` and `check-encoder` print the same lines and go
  on, because you may need them to get back in. `health` prints none of them when `NIXIE_DATA_PATH`
  is set.
- An empty value counts as left out.
- Kubernetes sets `NIXIE_PORT` too, for a service named nixie. A value that starts with `tcp://`
  gets the line about `enableServiceLinks`.
- A test build takes its own names out of the environment before it reads the settings.
- A feature, a service and an adapter never read the environment.

### Starting

- Each step that can refuse gives `{ kind: 'refused', reason, detail }`. The start logs it, closes
  what it opened, last first, and exits 1.
- `startHost` tries each form of the root key on the plan's `scrubText` and `scrubPayload`, and
  refuses when either leaves one in. The refusal never prints the key.
- The host socket opens before the store and answers `health` from then on. Every other command gets
  `starting` until the host runs. A start that finds a socket which takes a connection refuses with
  `already-running`, even when that nixie is frozen and answers nothing. The start never takes the
  socket over.
- With no `NIXIE_ORIGIN`, the start passes `http://localhost:<port>` to devices and logs that
  address, so a passkey works with no setting.
- `nixie start` writes log lines alone, and says where it serves in
  `{"time":"…","event":"nixie.serving","url":"…"}`, which the verify CLI reads. Every other command
  prints plain lines, and so does a refused setting, because no log exists yet.

### Stopping

On SIGTERM, in this order:

1. The heartbeat stops, and the web server closes its feeds and takes no new request.
2. `host.stop({ graceMs: 30_000 })` starts nothing new: no step, worker round or send. What is under
   way keeps its signal and may commit.
3. After 30 seconds the signals abort, and the next start treats the rest as cut by a crash.
4. The network and the store close with the host. The port and the host socket close last, so
   another start refuses with `already-running` until this nixie is gone.

- The start exits 0 when nothing was aborted and no step failed, and 1 otherwise.
- A deployment waits 45 seconds or more after SIGTERM before it kills nixie.

### What arrives in the middle

| Arrives                | An install                                                                                        | A start                                                                                 |
| ---------------------- | ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| a forget               | can't: no one is signed in                                                                        | can't: the server answers no action until the host runs                                 |
| a pause                | can't                                                                                             | The hold is in the store. The host starts, and workers wait as they did                 |
| a crash or restart     | The store stays unfinished. The next install refuses the file by name, and a start refuses it too | The next start begins again. An upgrade's copy is taken once for each store and version |
| a silent service       | can't: install reaches nothing                                                                    | The sandbox host or the model may be down. The start goes on, and health shows it       |
| the same request twice | The second refuses, because a file is there                                                       | The second refuses, because the first holds the host socket                             |
| an older store         | refuses it                                                                                        | copies it, upgrades it, then runs. A failure names the copy                             |

## Contracts shared with other pieces

| Contract                                             | Owner                                                              | Who relies on it                                         |
| ---------------------------------------------------- | ------------------------------------------------------------------ | -------------------------------------------------------- |
| `serveStarting`, `attach` and the host socket        | `adapters/local-server`                                            | every distribution                                       |
| `openInstallation`, `Host.restoredFrom`, `host.stop` | the [kernel](../../architecture/actions.md)                        | the start and the stop                                   |
| `createUpgradeCopy`, `readOutage`, `startHeartbeat`  | the store's adapter, in [backup and restore](backup-and-health.md) | the start                                                |
| `devices.sign-out-all`                               | [devices and taps](devices-and-taps.md)                            | the start, after a restore                               |
| `readSettings`                                       | `libs/environment`                                                 | both distributions, and the backup job for its own names |

## Designer's calls and assumptions

- **The start refuses an unknown name.** When you go back to an older release, it refuses a setting
  that only the newer one knows, and says which one to unset.
- **The server opens its port before the store,** so a long upgrade reads as live and not ready. A
  start that is refused later closes the port again.
- **Assumes the kernel closes each service that started when a later one fails,** as its start does
  at the version this design was checked against. A start that is refused before the services start
  closes the search indexes and the network itself.

## Accepted risks

- **A setting that Kubernetes adds stops the start once.** The line says what to change.

## Builder decides

- How close a name must be before the refusal suggests it.
- The names of internal functions, files and tests.

## Not built yet

- **A warning for an unknown setting.** A command refuses a `NIXIE_*` name that it doesn't know. It
  is to print a warning with the name, and go on. A value that nixie can't read is still to stop it.
- No Compose or Kubernetes recipe for a deployment exists. The
  [deployment design](../features/deployment.md) covers them.
- No test fails a start at each step in turn and looks for a lock, a port, a socket or a process
  left behind. The tests cover some of the steps.

## Out of scope

- The container images and the recipes, which the [deployment sketch](../features/deployment.md)
  covers.
