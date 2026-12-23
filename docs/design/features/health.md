# Health and logs

nixie says whether it is well in three places: an address that a deployment probes, a short section
on a page, and one line in the log for each change. The person who runs nixie learns that the disk
is filling or a backup is late before it costs them anything. You can ask the assistant what is
wrong and get the same answer.

## Behaviours

| What v1 does                                                                                              | v2      | Reason for a change                                                                                                                       |
| --------------------------------------------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `/health/live` answers whether the process can query its database                                         | kept    | v2 answers ready whatever happens today                                                                                                   |
| `/health/ready` answers 503 when the database can't be used                                               | kept    |                                                                                                                                           |
| Answers 200 and `degraded` when something it depends on is down, so nixie stays reachable                 | kept    |                                                                                                                                           |
| Watches the disk, and warns at 90% full                                                                   | kept    |                                                                                                                                           |
| Watches backups, and warns when none was published in two intervals                                       | kept    |                                                                                                                                           |
| Watches the sandbox host and its images                                                                   | kept    |                                                                                                                                           |
| Watches the conversation's own sandbox, and whether its work has started                                  | kept    |                                                                                                                                           |
| Counts a check that has not run yet as not ready                                                          | kept    |                                                                                                                                           |
| Reports failed conversation turns as advice, which never changes the status                               | kept    |                                                                                                                                           |
| Answers from the last disk and sandbox reports in memory, so a slow check never holds a probe up          | kept    |                                                                                                                                           |
| `nixie health` prints the report and exits 0 only when it is ready. `--live` asks about the process alone | kept    |                                                                                                                                           |
| Answers anyone who can reach the address with every part and its reason                                   | changed | Browsers now open the same address, so the two public addresses answer the status word alone. The host command and the page give the rest |
| Shows the last good backup and each plan's sign-in on a page                                              | kept    | A plan's sign-in is on the [Models page](models.md), beside the button that fixes it                                                      |
| Reports the model gateway and the definitions sync                                                        | dropped | v2 has neither                                                                                                                            |
| Logs one JSON line per event, with a level when it isn't info                                             | kept    |                                                                                                                                           |
| Leaves out of a line any field that holds an object or a list                                             | kept    | Text still passes, so v2 also needs its own check that no words get in                                                                    |
| Logs a part when it breaks, again when its reason changes, and once when it recovers                      | kept    |                                                                                                                                           |

## In code

```ts
// Each check belongs to the package that knows the answer. The distribution lists them.
interface HealthCheck {
  readonly part: string; // disk, backups, sandbox-host
  readonly weight: 'required' | 'dependency' | 'advice';
  readonly everyMs: number;
  readonly check: (signal: AbortSignal) => Promise<PartReport>;
}

type PartReport =
  | { readonly isReady: true }
  | { readonly isReady: false; readonly reason: string }; // holds none of your words

const watching = createHealth({
  checks: [storeCheck, createDiskCheck({ path, fullPercent: 90 }), keeping.check, sandboxCheck],
  log,
});

createHTTPTransport({ …, health: watching.readReport }); // NEW: takes the report in place of readHeadSeq
```

```ts
await act('health.read', {});
// → { status: 'degraded', parts: [{ part: 'disk', isReady: false, reason: 'the data volume is 93% full' }] }
```

```text
{"time":"2027-03-02T10:15:00.000Z","event":"health.part_unready","level":"warn","probe":"ready","part":"disk","reason":"the data volume is 93% full"}
```

- `required` failing means `unready` and 503. `dependency` failing means `degraded` and 200.
  `advice` changes neither.
- A check that throws or runs past its time counts as failing, and names no detail of the error to a
  caller who isn't signed in. The two public addresses answer the status word alone.
- The assistant reads the same report. Its prompt line says: "Use it with `kernel_status` when the
  user asks why something has not happened."
- Every package logs through one function that the distribution passes in. A line holds an event
  name and plain values, never text from you, a model or a tool.
- A deployment watches the log for lines at `error`. nixie writes that level only for something a
  person should look at.

## Needs from the core

- **Web server:** both health addresses read a report that the distribution passes in.
- **Store:** a cheap query that fails when the database worker has gone, for liveness.
- **Sandboxes:** the last answer of the sandbox host, readable without calling it.
- **Agent:** a turn's failure, as threads report it to their feature today.
- **Kernel and services:** one log function with an event name and plain fields. Today each reports
  a failure through a callback of its own, and the app prints words.
- **Kernel:** the failing work that `kernel.status` already lists, outside an action too. The host
  exposes none today.
