# Health

nixie says whether it is well in three places. Two addresses answer one word to whatever runs nixie,
so a deployment can restart it or wait for it. A page shows how your plan sign-ins and the backups
stand, and names each part that isn't ready. The log gets one line when a part breaks and one when
it recovers. You hear nothing while all is well.

## The whole feature in code

```ts
await act('health.read', {});
// → { status: 'degraded', parts: [
//     { part: 'disk', isReady: false, reason: 'the volume that holds nixie.db is 93% full' },
//     { part: 'backups', isReady: true, note: 'Off: this nixie keeps no backups.' }, …] }
```

```text
GET /health/live    200 ready       nixie answers, even in the middle of a long upgrade
GET /health/ready   200 ready       every part that counts is well
                    200 degraded    something nixie depends on is down or not checked yet, and the
                                    page still opens
                    503 unready     the store can't be used, is damaged or is not checked yet, or
                                    nixie is still starting

nixie health        the whole report on the host, with exit 0 only when it is ready
```

## What changes from v1, and why

- **`/health/live` passes whenever nixie answers.** It doesn't ask the database, because the store
  has a thread of its own. nixie exits when that thread ends, and the deployment starts it again.
- **The two addresses answer the status word alone.** The page and `nixie health` have the reasons.
  The core already works that way.
- **An answer older than three of its intervals counts as not ready.** v1 keeps the last answer. The
  core already works that way.
- **nixie serves while it looks for damage in the whole store after a start.** `/health/ready`
  answers 503 until that check ends. v1 checks before it listens.
- **Health watches every sandbox that nixie keeps.** v1 watches the conversation's. The core already
  works that way.
- **The checks of the model gateway and the definitions sync go**, because v2 has neither.
- **Two checks are new, for files that are gone and for a model's key file.** Files can live in a
  folder, and nixie reads the keys itself.
- **Work that keeps failing shows as advice,** and on the page "What keeps failing". You asked for
  it.

Everything else stays as in v1. A builder could overlook these:

- A part that hasn't been checked yet counts as not ready.
- Failing turns and failing background work are advice. They show in the report and never change the
  word.
- The page shows how each plan sign-in stands, and the last good backup.
- The checks go on during a pause.

- The assistant can't read this report. It can say what is paused and which work keeps failing, from
  `kernel.status`.
- Health sends no notification.

## The detail

### How it's wired

```ts
// The app. Built. Each check comes from the package that knows the answer
const health = createHealth({
  clock,
  checks: [
    createStoreCheck(store, dataPath), // it also looks for damage in the whole store at each start
    createDiskCheck({ paths, fullPercent: 90 }),
    createFilesCheck(keptFolder), // files that are gone from their folder
    boxes.healthCheck, // the sandbox host, its images and the sandboxes nixie keeps
    backups.check, // its note says when the last good backup was
    assistant.agent.healthCheck, // turns that keep failing
    modelChoice.check, // a key file that is missing or empty; its note says how each plan stands
    createWorkCheck(ports.readStatus), // background work that keeps failing
  ],
});
```

```ts
'health.read': ['you'], // who may call it, in the app's table
```

```ts
// The web module
export const healthModule: WebModule<'health'> = {
  name: 'health',
  nav: [{ label: 'Health', to: '/health' }],
  needs: ['health.read'],
  routes,
};
```

### The operation

`health.read` takes `{}` and never refuses. It answers from the last checks in memory, so a slow
part never holds it up. It changes nothing, so it has no card. The feature has no events and no
tables, and a restart checks every part again.

### The page

The page reads `health.read` alone. It shows v1's two lines, and the parts that aren't ready:

- **Plan sign-ins.** Each plan that you connected, with "signed in" or "needs a new sign-in". With
  none, it says "No plan is signed in." The check of [models](models.md) writes the line.
- **Backup.** "Last good backup:" with its time, "No backup has reached storage yet.", or "Off: this
  nixie keeps no backups." The check of [backups](backups.md) writes the line, so an app without
  backups has none.
- **Not ready.** Each part that isn't ready, with its reason. With none, the page leaves this out.

Each line is the `note` of its part. A part that isn't ready has no note, so these two checks put
the same line after their reason. The page draws each note under the name of its part, and knows no
part by name.

It reads when you open it. When a read fails, it says "The health did not load. Reload to try
again."

### What arrives in the middle

- **The sandbox host goes silent at night, while nixie is paused.** Its check ends after two
  seconds. The log gets one line, the address answers `degraded` with a 200, and the page names the
  host. No second line follows while the reason stays the same. One line says when it is back.
- **nixie restarts.** Each part shows as not checked yet, until its first check ends. The store, the
  backups and the models each wait for work outside their check, such as the first count of the
  backups, so each stays not checked until that work ends too.
- **The store's thread ends.** nixie logs `store.ended` and exits, and the deployment starts it
  again.

## How it's built

The feature is built, with its tests. v1's `apps/web/src/admin/format-health.test.ts` is ported as
the tests of the plan line and the backup line, each beside the check that writes the line.

An action of `bun verify` makes nixie read its disk as 93% full, with no real disk filled. A test
build with backups on ships a backup only when `bun verify` asks for it. To make a backup late,
`bun verify` ships nothing and moves the clock.

These `bun verify` journeys prove it:

- `bun verify` fills the disk, and the page names the disk and how full it is.
- nixie keeps backups, and none is received for two intervals. The page says so.
- `bun verify` turns the sandbox host off. Within two minutes `/health/ready` answers `degraded`,
  and the page names the host and its reason. The host comes back, and every part is ready again.
- You pause nixie and turn the host off. The page still names the host.
- You open Health, and it shows the last good backup and each plan sign-in.
- `bun verify` makes the model's service refuse each request. The page names the turns from the
  third failed request, and stops once the model answers.
- nixie starts on a store with a damaged page. The page names the store, and `/health/ready` answers
  `unready`.
- You open Health right after a restart. Each part shows as not checked yet, then its line.
