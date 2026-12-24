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

| What v1 does                                                                           | v2      | v1 test to carry across, or the reason for a change                                          |
| -------------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------- |
| Warns about an unknown key in the configuration, names its path, and starts            | changed | The start refuses, and names the setting                                                     |
| Names a bad setting without printing its value                                         | kept    | A new test, because v1 has none                                                              |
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
const outage = await readOutage(parts.dataPath, parts.clock.now());
// The secrets service's alsoKnown is parts.mountedSecrets, a set that grows. Add to it, and never copy it
for (const text of rootKeyTexts) parts.mountedSecrets.add(text);
const nixie = buildNixie(installation.actors, { ...parts, outage });
const { host } = openedOrExit(await startHost(installation, nixie.plan));

await openConversation(host); // so a feature can write to it before you do
const signOutAll = (once: string) => hostCommands.act('devices.sign-out-all', {}, { once });
openedOrExit(await endRestoredSessions({ restoredFrom: host.restoredFrom, signOutAll }));
listening.attach({
  web: nixie.serveWeb(host),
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
refused unknown-setting: nixie reads no setting named NIXIE_EGRES_DENY. Did you mean NIXIE_EGRESS_DENY?
refused unknown-setting: nixie reads no setting named NIXIE_SERVICE_HOST. Kubernetes adds it: set enableServiceLinks: false on the pod
refused bad-setting: NIXIE_PORT must be a port from 1 to 65535, or 0 for any free port
```

These settings join the ones built. A deployment changes nothing else from outside.

| Setting                      | Holds                                                                                   | Left out                                                                                  |
| ---------------------------- | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `NIXIE_LISTEN`               | the address the server listens on, with no port. `NIXIE_PORT` stays the port            | `127.0.0.1`                                                                               |
| `NIXIE_ORIGIN`               | the address your browser opens                                                          | `http://localhost:<port>`, and refused when `NIXIE_LISTEN` isn't this machine alone       |
| `NIXIE_LOCAL_ORIGINS`        | origins on this machine that nixie may reach, each checked by the rules                 | none                                                                                      |
| `NIXIE_MODEL_BASE_URL`       | the address of your own model server                                                    | the address of the provider that lists the model. When none does, nixie refuses the start |
| `NIXIE_MODEL_CONTEXT_WINDOW` | the context window of the model on your own server, in tokens                           | the window that the provider lists. For your own server, nixie refuses the start          |
| `NIXIE_MODEL_WITHIN`         | the private network that the name of your own model server resolves in                  | none, and a private IPv4 address names itself                                             |
| `NIXIE_MODEL_SEES_PICTURES`  | `yes` when the model on your own server takes pictures                                  | `no`, and the model reads a marker for each picture                                       |
| `NIXIE_READER_TOKENS`        | the file of read-only tokens, each 32 to 200 characters on its own line                 | none                                                                                      |
| `NIXIE_BACKUP_DIR`           | the folder nixie shares with the backup job                                             | no backups, and health says so                                                            |
| `NIXIE_BACKUP_EVERY`         | how often a backup is staged, such as `1h`, or `off` for no backups at all              | `1h`                                                                                      |
| `NIXIE_LOG_LEVEL`            | the lowest level that is written                                                        | `info`                                                                                    |
| `NIXIE_REQUEST_COPIES_DIR`   | the folder for copies of model requests, outside the files folder and the backup folder | nixie offers to keep none                                                                 |

## Constraints

### Settings

- A command refuses before it opens the store when any non-empty `NIXIE_*` name is unknown. It
  prints every such name, sorted, and never a value.
- A command refuses a value nixie can't read the same way. It prints those lines after the unknown
  names, and never the value.
- The schema requires no setting, so a command can go on with what was read. Each command checks for
  the settings it needs, and `start` alone checks that the model's settings fit together.
- `install`, `start`, `backup`, `stage-backup`, `restore` and `export` refuse. `enrol-code`,
  `health` and `check-encoder` print the same lines and go on, because you may need them to get back
  in.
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
- The deployment recipes allow 45 seconds or more.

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

- **The start refuses an unknown name instead of warning.** A warning in a log goes unread until
  something is wrong. The cost is that an older release refuses a newer setting after you go back,
  and it says which one to unset.
- **The server opens its port before the store,** so a long upgrade reads as live and not ready. A
  start that is refused later closes the port again.
- **Assumes the kernel closes each service that started when a later one fails,** as its start does
  at the version this design was checked against. A start that is refused before the services start
  closes the search indexes and the network itself. The builder ports the tests of the app's own
  clean-up, and deletes that clean-up when they pass.

## Accepted risks

- **A setting that Kubernetes adds stops the start once.** The line says what to change.

## Builder decides

- How close a name must be before the refusal suggests it.
- The names of internal functions, files and tests.

## Out of scope

- The container images and the recipes, which the [deployment sketch](../features/deployment.md)
  covers.

## Build order

1. Add `libs/environment` and move the settings built today onto it, under the names they have.
2. Add `adapters/local-server`, with `serveStarting` and the host socket. Move the `enrol-code` of
   [the small distribution](distribution.md) onto that socket, so it works while that distribution
   is running.
3. Build the order of the stop on the kernel's `stop({ graceMs })`, which is built.
4. Join the start as above, all but `endRestoredSessions`, which
   [backup and restore](backup-and-health.md) adds. Change the verify CLI to read the
   `nixie.serving` line in the same change. The other lines of `nixie start` become log lines once
   [the logger](health-and-logs.md) is built.

**Write these tests first:**

- `it refuses a misspelt setting before it opens the store, and prints no value`
- `it lets a step under way commit on a stop, and starts no other`

## Done when

- [ ] Each setting in use today still works under its name, and one misspelt name stops the start.
- [ ] A start that fails at each step leaves no lock, port, socket or process behind.
- [ ] A stop in the middle of a model's answer keeps the answer.
- [ ] A second nixie on the same data refuses, and the first keeps its socket.
- [ ] Every v1 test named above passes on v2.
