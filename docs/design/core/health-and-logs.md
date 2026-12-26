# Health and logs

- **Decision records:** none

Health tells you when a part of nixie isn't working, and a deployment asks it whether to restart or
stop sending traffic. One log function carries every line that nixie writes. The kernel declares the
types of both, so any package can give a check or write a line, and a distribution wires them in a
few lines.

## Shape

```mermaid
flowchart LR
  checks[checks from the store, sandboxes, agent and backups] --> worker[health.check worker]
  worker --> report[report in memory]
  report -->|one word| public[/health/ready/]
  report --> op[health.read and nixie health]
  worker -->|a change| log[log]
```

## Behaviours

v2 does every row, except where a row says otherwise. The tests named are v1's, and v2 covers them
under its own titles.

| What v1 does                                                                                        | v2      | v1 test, or the reason for a change                                                                                                               |
| --------------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/health/live` fails when the database can't be read                                                | changed | It passes whenever nixie answers. When the store's thread ends, nixie exits and the deployment starts it again                                    |
| `/health/ready` gives 503 when a required part fails, and 200 and `degraded` when a dependency does | kept    | `it answers readiness with 503 while a readiness part is unready`                                                                                 |
| Failing advice never changes the status                                                             | kept    | The v1 test that gives 200 while an advisory part fails                                                                                           |
| Cuts each check off after 2 seconds, and shows only an error's class                                | kept    | `it reports a check that never settles as unready once the timeout passes`, `it reports a check that throws as unready with the error name alone` |
| Checks slow parts in the background, and counts one that hasn't run as failing                      | kept    | `it answers with the last report while a later check runs`, `it reports a part unready before its first check ends`                               |
| Checks the whole database for damage at each start, before it listens                               | changed | nixie listens first, and `/health/ready` gives 503 until the check ends, because the check of a large store takes a while                         |
| Warns at 90% disk, and when no set was received for two intervals                                   | kept    | `it reports unready at 90% full`                                                                                                                  |
| Counts those two intervals from the start, when the last backup is older                            | kept    | `it reports backups ready within twice the interval of a restart, after an upload older than that`                                                |
| Watches the sandbox host and its images, the conversation's sandbox, and failed turns               | kept    | [Sandboxes](../../architecture/sandboxes.md#what-the-user-and-the-log-are-told) and the [agent](agent.md) give the checks                         |
| Logs a part when it breaks, again when its reason changes, and once when it recovers                | kept    | `it logs an unready part again when its reason changes`                                                                                           |
| Reports health at an address                                                                        | kept    | You and the host command read each part                                                                                                           |
| `nixie health` exits 0 only when ready, and `--live` asks about the process alone                   | kept    | `it prints the liveness report and exits 0 from health --live when the server is live`                                                            |
| Writes one JSON line for each event, and drops a field that holds an object or a list               | kept    | `it writes no field that holds an object or a list, such as a message's text or a tool's result`                                                  |
| Has a lowest level that it writes, and leaves the level out of an info line                         | kept    | `it writes no event below the threshold`                                                                                                          |

## Contracts

### Health

```ts
// The kernel declares these, because core packages and adapters give checks and import no feature.
interface HealthCheck {
  part: string;
  weight: 'required' | 'dependency' | 'advice';
  everyMs?: number; // 30 seconds
  check: (signal: AbortSignal) => Promise<PartReport>;
}

// Each text is a sentence of the check's own. It never quotes an error, a page or a person.
type PartReport = { isReady: true; note?: string } | { isReady: false; reason: string };

interface HealthPort {
  readStatus: () => 'ready' | 'degraded' | 'unready'; // from memory, never a promise
}

// The health module's own: a check that answers from what other work looked at.
interface PartCheck extends HealthCheck {
  hasLooked?: () => boolean; // false until that work has ended its first look
}
```

```ts
// The distribution. Each check comes from the package that knows the answer.
const health = createHealth({
  clock, // the host's own, which tells how old a check's answer is
  checks: [
    createStoreCheck(store), // required
    createDiskCheck({ paths: [dataPath, filesDir, backupDir], fullPercent: 90 }), // dependency
    createFilesCheck({ filesDir, listKept }), // dependency: files gone from the files folder
    boxes.healthCheck, // dependency: the host, its images and the sandboxes that nixie keeps
    backups.check, // dependency
    running.healthCheck, // advice: failed turns, from the agent
    models.check, // advice: a key file that is missing or empty
    createWorkCheck(ports.readStatus), // advice: the kernel's failing work and what it left out
  ],
});
// health.feature joins the features. health.status is the HealthPort that attach takes, and
// health.readReport gives the host socket the report, with its parts

await act('health.read', {});
// → { status: 'degraded', parts: [{ part: 'disk', isReady: false, reason: 'the data volume is 93% full' }] }
```

A service gives its check as `healthCheck`, because `check` on a service is the kernel's own look at
the features that use it. The store's adapter owns the checks of the store, the disk and the files
folder, because each does I/O. The health module owns `createWorkCheck`.

### Logs

```ts
context.log('mail.poll_failed', { account: 'acc_2k7d', status: 503 }, 'warn');
```

```text
{"time":"2027-03-02T10:15:00.000Z","event":"mail.poll_failed","level":"warn","feature":"mail","account":"acc_2k7d","status":503}
```

```ts
// libs/logger declares both, and the kernel hands them on, so a feature takes them from the kernel.
type Log = (event: string, fields?: LogFields, level?: 'debug' | 'info' | 'warn' | 'error') => void;
type LogFields = Readonly<Record<string, string | number | boolean | null>>;

// HostPlan, WorkerContext, AttemptContext and ServiceContext carry log. An adapter takes it as an option.

// libs/logger
const log = createLog({ write: writeStdout, clock, level: 'info' });
scrubLog(log, secretsService.scrubText); // scrubs known secrets from every field
toErrorFields(error); // → { error: 'TypeError', code: 'ECONNRESET' }, with no message
```

## Constraints

### Health

- `required` failing means `unready` and 503. `dependency` failing means `degraded` and 200.
  `advice` changes neither.
- A part that hasn't been checked, or whose last answer is older than three of its intervals, isn't
  ready. So a loop that died can't leave a green light on.
- A part counts as not checked while its `hasLooked` is false, unless its check already finds it not
  ready.
- The store's first check starts one read of the whole store with SQLite's `quick_check`, and waits
  for none of it. The read has a thread and a read-only connection of its own, so the store's reads
  and writes go on. What it finds stands until nixie restarts.
- A forget's scrub of the store waits until that read ends, because SQLite can't empty its log while
  a reader holds it.
- A stop of nixie scrubs and closes the store, so it waits for that read too, but for 10 seconds at
  most from the moment it aborts the work under way. After that, nixie logs `kernel.stop_failed` and
  exits 1. The store stays whole.
- A check that throws or takes over 2 seconds isn't ready, and the reason is its error's class or
  the time. The next round of that check waits until the slow one ends.
- The checks run with `runsWhileHeld: true`, so a pause hides nothing.

- With backups off, their part is ready, and its note says they are off.
- When the store's thread ends, nixie logs `store.ended` and exits 1. The deployment must start it
  again, because Compose restarts no container for being unhealthy.
- The two public addresses answer the status word. The parts and reasons need a session, or the
  host.
- `nixie health` asks over the host socket, which opens before the store. It prints the report as
  one JSON line, and exits 0 when ready and 1 otherwise. `--live` exits 0 whenever nixie answers.
- A deployment's restart check asks `nixie health --live`, so a long upgrade, a full disk or a late
  backup never restarts nixie.

### Logs

- No field holds words from you, a model, a tool, a page or another machine. IDs, counts, times,
  statuses, names of operations and error classes are fine.
- An adapter is made before the secrets service, so nothing scrubs its lines. It logs IDs, counts,
  statuses and error classes alone. `scrubLog` covers everything made after.
- The story that writes the saved stores puts a word of its own at both ends of each such text, so a
  text cut short is found too. The check fails when that word is in a log line.
- A start that refuses logs its reason with a sentence about it, because no other output tells you
  why. The sentence is nixie's own, or the system's when it is about a file or a port in your
  settings.
- Bun prints an error that a server or the process leaves uncaught, with its message and source. So
  each server that nixie opens catches its own failures, in a streamed body too, and turns off Bun's
  error page.
- nixie logs an error that nothing caught as `process.uncaught_error`, with its class, and goes on.
- Packages never call `console`. A lint rule refuses it outside an app's entry, a program that only
  CI or a person runs, and tests.
- The kernel adds `feature`, and logs each worker's first failure, each change of its error's class
  or code, and its recovery. It also logs each
  [send that broke](sends.md#when-nobody-knows-whether-it-went). It logs no recovery for such a
  send, and `kernel.status` doesn't hold the reason that it broke.
- The store's adapter takes `log` too, and logs `store.commit_hook_failed` with the error's class.
- nixie writes `error` only for something a person should look at, so a deployment can watch for it.
- A line is written before the call returns, so a crash loses none. A line that can't be written is
  lost, and the work goes on.

### What arrives in the middle

| Arrives                | A health check                                   |
| ---------------------- | ------------------------------------------------ |
| a forget               | not touched                                      |
| a pause                | goes on                                          |
| a crash or restart     | No part is ready until its first check           |
| a silent service       | cut off after 2 seconds                          |
| the same request twice | Both read the same report                        |
| an older store         | nixie isn't ready while it upgrades, and is live |

## Contracts shared with other pieces

| Contract                                         | Owner                                                                           | Who relies on it                                  |
| ------------------------------------------------ | ------------------------------------------------------------------------------- | ------------------------------------------------- |
| `HealthCheck`, `PartReport`, `HealthPort`, `Log` | the kernel                                                                      | every package that gives a check or writes a line |
| `ports.readStatus`                               | the [kernel's actions](../../architecture/actions.md)                           | `createWorkCheck`                                 |
| `healthCheck` of the sandboxes service           | [sandboxes](../../architecture/sandboxes.md#what-the-user-and-the-log-are-told) | the distribution                                  |
| `healthCheck` for failing turns                  | the [agent](agent.md)                                                           | the distribution                                  |
| `backups.check`                                  | [backup and restore](backup-and-health.md)                                      | the distribution                                  |
| Which address answers what                       | the [web server](web-server.md)                                                 | a deployment                                      |

## Designer's calls and assumptions

- **Health is a feature, and its checks run in its worker.** It gets the clock, the time limit and
  the back-off that every worker has. The answer is kept in memory, and its age shows a dead loop.
- **An error's message never reaches the log, except in a refused start.** It can quote a page or an
  address. The class and the code go in the line, and `kernel.status` keeps the reason for you. A
  refused start has no `kernel.status`, so its line may hold what the system said about a file or a
  port in your settings.

## Accepted risks

- **A store thread that hangs, and doesn't end, makes nixie unready and never restarts it.** Health
  names the store, and a person restarts it.
- **A line with a message left out takes longer to understand.** The class, the code and the ID in
  the line lead to the reason in `kernel.status`.

## Builder decides

- The wording of each reason, and the names of internal functions, files and tests.

## Not built yet

- No Compose or Kubernetes recipe for a deployment exists. The
  [deployment design](../features/deployment.md) covers them.

## Out of scope

- The health page, and alert rules outside nixie.
