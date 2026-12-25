# Health and logs

nixie says whether it is well in three places: an address that a deployment probes, a short section
on a page, and one line in the log for each change. The person who runs nixie learns that the disk
is filling or a backup is late before it costs them anything. You can ask the assistant what is
wrong and get the same answer.

## Behaviours

| What v1 does                                                                                              | v2      | Reason for a change                                                                                                                              |
| --------------------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/health/live` answers whether the process can query its database                                         | changed | It passes whenever nixie answers. nixie exits when the thread of its store ends, and the deployment starts it again                              |
| `/health/ready` answers 503 when the database can't be used                                               | kept    |                                                                                                                                                  |
| Answers 200 and `degraded` when something it depends on is down, so nixie stays reachable                 | kept    |                                                                                                                                                  |
| Watches the disk, and warns at 90% full                                                                   | kept    |                                                                                                                                                  |
| Watches backups, and warns when none was published in two intervals                                       | kept    |                                                                                                                                                  |
| Watches the sandbox host and its images                                                                   | kept    |                                                                                                                                                  |
| Watches the conversation's own sandbox, and whether its work has started                                  | kept    | The sandboxes service gives this check, with the host and the images. The agent's check is about failing turns                                   |
| Counts a check that has not run yet as not ready                                                          | kept    | So does an answer older than three of its intervals                                                                                              |
| Reports failed conversation turns as advice, which never changes the status                               | kept    |                                                                                                                                                  |
| Answers from the last disk and sandbox reports in memory, so a slow check never holds a probe up          | kept    |                                                                                                                                                  |
| `nixie health` prints the report and exits 0 only when it is ready. `--live` asks about the process alone | kept    |                                                                                                                                                  |
| (new)                                                                                                     | built   | The two public addresses answer with only the status word. The host command gives each part and its reason. The page that shows them isn't built |
| Shows the last good backup and each plan's sign-in on a page                                              | kept    | A plan's sign-in is on the [Models page](models.md), beside the button that fixes it                                                             |
| Reports the model gateway and the definitions sync                                                        | dropped | v2 has neither                                                                                                                                   |
| Logs one JSON line per event, with a level when it isn't info                                             | kept    |                                                                                                                                                  |
| Leaves out of a line any field that holds an object or a list                                             | kept    | An error gives its class and code, and never its message                                                                                         |
| Logs a part when it breaks, again when its reason changes, and once when it recovers                      | kept    |                                                                                                                                                  |
| Gives the assistant no tool that says what is wrong                                                       | changed | You can ask the assistant what is held and what keeps failing. A task can't look                                                                 |

## In code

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
    running.healthCheck, // advice: failed turns
    models.check, // advice: a key file that is missing or empty
    createWorkCheck(ports.readStatus), // advice: failing work, refused places, features left out
  ],
});
```

```ts
// Your page, the assistant and nixie health all read this one report.
await act('health.read', {});
// → { status: 'degraded', parts: [{ part: 'disk', isReady: false, reason: 'the data volume is 93% full' }] }
```

```text
GET /health/ready → 200 degraded

{"time":"2027-03-02T10:15:00.000Z","event":"health.part_unready","level":"warn","part":"disk","reason":"the data volume is 93% full"}
```

- The assistant's prompt says: "Use it with `nixie_status` when the user asks why something has not
  happened."
- The page shows each part with its reason, a part that is off with its note, and a place that your
  rules refuse on a line of its own. A refused place is your choice, and no fault.
- The last good backup links to [backups](backups.md), and a sign-in that ended to the
  [Models page](models.md).
- Nobody gets a notice from health. A late backup and an ended sign-in each send their own.
- A deployment watches the log for lines at `error`. nixie writes that level only for something a
  person should look at.

**The sandbox host goes silent in the night, while nixie is paused.** The checks go on in a pause.
The host's part fails after its time limit, the log gets one line, and `/health/ready` answers 200
and `degraded`, so you can still open the page. The reason stays the same, so no second line
follows. nixie restarts, and each part counts as not ready until its first check ends. The host
answers again, and one line says so.

## Core designs it uses

- [Health and logs](../core/health-and-logs.md): the report, the two addresses, the log and its
  rules. This feature adds a page.
- [Sandboxes](../../architecture/sandboxes.md): the check of the sandbox host, its images and the
  sandboxes that nixie keeps.
- [Agent](../core/agent.md): the check of failed turns.
- [Backup and restore](../core/backup-and-health.md): the check of late and failed backups.
- [Kernel actions](../../architecture/actions.md): `readStatus`, with the failing work.
- [Web server](../core/web-server.md): the two addresses, with no session.
