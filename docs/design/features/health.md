# Health

nixie says whether it is well in three places. A page lists each part and what is wrong with it. Two
addresses answer one word to whatever runs nixie, so a deployment can restart it or wait for it. The
log gets one line when a part breaks and one when it recovers. You hear nothing while all is well.

## The whole feature in code

```ts
// The app. Built. Each check comes from the package that knows the answer
const health = createHealth({
  clock,
  checks: [
    createStoreCheck(store),
    createDiskCheck({ paths, fullPercent: 90 }),
    createFilesCheck(keptFolder), // files that are gone from their folder
    boxes.healthCheck, // the sandbox host, its images and the sandboxes nixie keeps
    backups.check,
    assistant.agent.healthCheck, // turns that keep failing
    modelChoice.check, // a key file that is missing or empty
    createWorkCheck(ports.readStatus), // background work that keeps failing
  ],
});
```

```ts
'health.read': ['you'], // who may call it, in the app's table

await act('health.read', {});
// → { status: 'degraded', parts: [
//     { part: 'disk', isReady: false, reason: 'the volume that holds nixie.db is 93% full' },
//     { part: 'backups', isReady: true, note: 'backups are off' }, …] }
```

```ts
// NEW: the web module, and the only part that is left
export const healthModule: WebModule = {
  name: 'health',
  nav: [{ label: 'Health', to: '/health' }],
  needs: ['health.read'],
  routes,
};
```

```text
GET /health/live    200 ready       nixie answers, even in the middle of a long upgrade
GET /health/ready   200 ready       every part that counts is well
                    200 degraded    something nixie depends on is down, and the page still opens
                    503 unready     the store can't be used, or nixie is still starting
nixie health        the whole report on the host, with exit 0 only when it is ready
```

## What changes from v1, and why

- **The page shows every part with its reason.** v1's page showed only the model gateway, the plan
  sign-ins and the last good backup, so a full disk showed nowhere in the app.
- **The two addresses answer one word.** A deployment needs no more, and the reasons are for you.
- **`/health/live` passes whenever nixie answers.** v1 asked the database, so a slow one could get
  nixie restarted. In v2, nixie exits when the thread of its store ends, and the deployment starts
  it again.
- **The checks of the model gateway and the definitions sync go**, because v2 has neither.

Everything else stays as in v1. A builder could overlook these five:

- A part that hasn't been checked yet counts as not ready, and so does an answer older than three of
  its intervals. A check that died can't leave a green light on.
- Failing turns and failing background work are advice. They show on the page and never change the
  word.
- The page shows the last good backup and each plan's sign-in, as v1's does.
- The checks go on during a pause.
- Health sends no notification. A late backup sends its own, and so does a sign-in that ended.

## A choice only you can make

**Should the assistant be able to read this report?** Today it can say what is paused and which work
keeps failing, from `kernel.status`. It can't say that the disk is full. My pick is to leave that
out, because v1 had no such tool, and the page and the log already tell you. Adding it later takes a
tool name and one word in the table.

## The detail

### The operation

`health.read` takes `{}` and never refuses. It answers from the last checks in memory, so a slow
part never holds it up. It changes nothing, so it has no card. The feature has no events and no
tables, and a restart checks every part again.

### The page

- The first line says how nixie is as a whole: that all is well, that something it needs is down, or
  that it can't work.
- Parts that aren't ready come first, each with its reason. The others follow, each with its note
  when it has one, such as that backups are off.
- Each part has a plain name, such as "Disk" or "Sandbox host". A part with no name of its own shows
  the name the check gave it, so a new check needs no change here.
- The part for background work links to the page "What keeps failing", which the web shell already
  has. That page gives the reasons and the places your rules refuse.
- No event says that a part changed, so the page reads again each minute while its tab is visible,
  as "What keeps failing" does.
- Under the parts, the page says when the last good backup was, from `backups.read`. It also says
  how each plan's sign-in stands, from `models.read`. Each line links to its own page,
  [Backups](backups.md) or [Models](models.md), and goes when a distribution leaves that feature
  out.
- When nixie doesn't answer, the page says that, and never shows the last report as if it were now.

### What arrives in the middle

- **The sandbox host goes silent at night, while nixie is paused.** Its check ends after two
  seconds. The log gets one line, the address answers `degraded` with a 200, and the page names the
  host. No second line follows while the reason stays the same. One line says when it is back.
- **nixie restarts.** Each part shows as not checked yet, and the page fills in within a minute.
- **The store's thread ends.** nixie logs `store.ended` and exits, and the deployment starts it
  again.

## How it's built

The checks, the operation, both addresses, the host command and the log lines are built, with their
tests. One step is left: the web module, with its page.

Port `apps/web/src/admin/format-health.test.ts` from v1, for the parts that still exist.

These `bun verify` journeys prove it:

- You open Health, and every part is ready. `bun verify` turns the sandbox host off. Within two
  minutes the page names the host and its reason, and `/health/ready` answers `degraded` and nothing
  more. It turns the host on, and the page is well again.
- You pause nixie and turn the host off. The page still notices.
- You follow the link to "What keeps failing" and come back.
