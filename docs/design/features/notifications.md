# Notifications

nixie tells your phone and your browsers that something waits for you, so a card never sits unseen.
The notification says how many things wait and never what they are, because a lock screen shows it
to anyone. It stays quiet while you look at nixie, while you are on a call and through your quiet
hours. Once nothing waits, it says so without a sound. The assistant can't send one.

## The whole feature in code

```ts
// NEW: modules/notifications. It knows no other feature. The app passes it what can wait for you.
const notifications = createNotifications({
  sources: [
    { label: 'Approvals', page: '/approvals', ...rules.waiting }, // NEW, from rules
    { label: 'Models', page: '/models', ...models.readWaiting }, // built
  ],
  // …what it needs to know of your browsers, under "The wiring" below
});

await you.act('notifications.read', {});
// → { publicKey: 'BPx…', isOn: false,
//     settings: { quietHours: null, batchSeconds: 30, presenceSeconds: 120 },
//     waiting: [{ label: 'Approvals', page: '/approvals', count: 2 }] }
await you.act('notifications.turn-on', { endpoint, keys: { p256dh, auth } }); // this browser
await you.act('notifications.turn-off', {}); // this browser
await you.act('notifications.change-settings', { quietHours: { from: '22:00', until: '07:00' } });
```

The feature's own worker sends each push with `notifications.push`. No model gets any of these.

## What changes from v1, and why

- **nixie makes its own push keys.** In v1 you made a key pair and put it in two files.
- **An alert that waits outlasts a restart.** Each round compares what waits with what the last
  notification covered, and both are in the store.
- **Quiet hours and both waits are on the notifications page,** because the settings file describes
  only the machine.
- **A cap at your model provider alerts you,** through quiet hours too. In v1 nixie's own spending
  stop did this. v2 has no such stop, and the assistant falls silent at the provider's cap.
- **The page is called Notifications,** at `/notifications`. In v1 it was Notices, at `/notices`.
- **A card that you put off returns at the time you chose, in quiet hours too.** In v1 it returned
  when they ended. Your phone stays quiet until then either way. [Rules](rules.md) has the rest.
- **An alert that quiet hours held goes only if its card still waits,** so your phone never tells
  you of a card you have answered.
- **A browser hears "Nothing waits for you now." only if it got a count first.** In v1 each browser
  that is on hears it.
- **An addition: a tap opens the page of what waits.** In v1 it opens the approvals, and a backup or
  a model provider that needs you doesn't show there. When things wait on more than one page, the
  tap opens the notifications page, which lists what waits and links each page.
- **Each push is a row in activity,** silent ones too, because v2 sends nothing outside nixie except
  through an action. The assistant can read those rows there. A row names the push service, and
  never what waits.
- **The third try waits at least 2 minutes,** because it uses the waits that every send shares.

Everything else stays as in v1. These are easy to overlook:

- Turning notifications on needs a tap, because the browser asks for its permission only then.
- Changes within 30 seconds make one notification, and you can change that wait.
- A new alert waits until 2 minutes after a page was last on screen, and you can change that wait
  too. A silent change to a count that a browser already shows goes out after the 30 seconds, even
  while you look at nixie.
- A card you put off isn't counted until it comes back, and then it alerts again.
- A send whose outcome is unknown alerts through quiet hours. It still waits for a call to end, and
  for you to look away.
- A browser with a lock reads "Open nixie for an update." and no count.
- Notifications go out while nixie is paused.
- A message from the assistant sends no notification.

### What shouldn't come along

- **The text for a spending stop.** It says that model spending stopped and every task is paused.
  nixie has no overall spending stop any more, so nothing can make it true. At a provider's cap you
  get the usual count.

## Choices only you can make

- **May the page turn notifications off?** The pick is yes, with one button, where you turned them
  on. In v1 you sign out, or block nixie in the browser's settings.

## The detail

### The wiring

```ts
const notifications = createNotifications({
  sources: [
    { label: 'Approvals', page: '/approvals', ...rules.waiting }, // NEW, from rules
    { label: 'Models', page: '/models', ...models.readWaiting },
    { label: 'Backups', page: '/backups', ...backups.waiting }, // built. Joins with the backups page
    // The ports of the computer and the vault add theirs.
  ],
  origin, // what each notification links to, and what signs in to the push service
  readZone, // for quiet hours
  pickSessionID: (cause) => cause.find((one) => one.type === SESSION_SUBJECT_TYPE)?.id ?? null,
  isSessionLive: signedIn.isSessionLive,
  hasLock: signedIn.hasLock, // locked now, or locks by itself
  readLastShownAtMs: parts.readLastShownAtMs, // NEW on NixieParts, from the web server's live feeds
  // calls: { isLive, isRinging, onRung }, which the calls port adds
});

// createDevices({ onSessionEnd: [notifications.handleSessionEnd] })
// features: [ …, notifications.feature ]

// The capabilities table
'notifications.read': ['you'],
'notifications.turn-on': ['you'],
'notifications.turn-off': ['you'],
'notifications.change-settings': ['you'],
'notifications.push': [], // only the feature's own worker, as with rules.suggest

// buildNixieBaseRules, which a nixie moved from v1 gets too. Without it, each push would ask you.
{
  name: 'allow-notifications',
  ruling: 'allow',
  effects: ['notifications.push'],
  note: 'Telling your own browsers that something waits never asks.',
}
```

### Operations

Each acts for the browser whose session asks. All but `push` run from the page.

| Operation         | Does                                                                                       | Refuses                                                                                                    |
| ----------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| `read`            | gives what the page shows. `publicKey` is null until the worker's first round              |                                                                                                            |
| `turn-on`         | keeps the browser's registration, in place of an older one of the same session or endpoint | an endpoint that isn't https, and a session that has ended                                                 |
| `turn-off`        | forgets the browser's registration                                                         |                                                                                                            |
| `change-settings` | keeps your quiet hours, as two `HH:MM` times in your zone or `null`, and the two waits     | a start that equals the end, a `batchSeconds` under 1, a `presenceSeconds` under 90, and a wait over a day |
| `push`            | sends one notification to one browser                                                      | a browser that is no longer on                                                                             |

- `read` changes nothing. The next three change only what nixie keeps, can be undone and widen no
  access, so the starter rules let them run.
- A `turn-on` that brings the same endpoint and keys for the same session keeps the browser as it
  is, with the count it shows, and records that it registered again.
- When `turn-on` adds the first browser, it records what already waits as covered. Your phone then
  doesn't buzz for old cards.
- A page on screen says so once a minute, and nixie counts each report for 90 seconds. So a shorter
  `presenceSeconds` could alert you while you look at nixie.
- If you delete the rule for `push`, a push raises a card: "Send one of your browsers a
  notification", with the push service's host.

```ts
const push = kit.operation({
  description: 'Sends one browser a notification.',
  input: z.strictObject({
    noticeID: field.id('notifications.notice'),
    browserID: field.id('notifications.browser'),
  }),
  output: z.null(),
  check: refuseBrowserOff,
  impact: async (input, tx) => ({
    changesData: true,
    undoable: false,
    widensAccess: false,
    destinations: [], // the kernel takes the contact's host
    contacts: [await readPushOrigin(tx, input.browserID)],
  }),
  describe: describePush,
  apply: async (tx, input) => tx.send(await readPushIntent(tx, input)),
  send: {
    intent: pushIntent, // the two IDs, the kind, and when a ring ends
    retry: { kind: 'never' }, // a push that may have arrived never buzzes twice
    tries: (intent) => (intent.kind === 'ring' ? 1 : 3), // after a push service that is busy
    whenUnknown: 'fail', // never a card about a notification
    runsWhileHeld: true,
    timeLimitMs: 15_000,
    startBeforeMs: (intent) => intent.endsAtMs, // null for a count
    attempt: async (intent, context) => {
      const next = await context.read((tx) => readNextText(tx, intent)); // counts again
      if (next.kind !== 'text') return next; // 'off', 'nothing' or 'held'

      return postWebPush(next, {
        fetch: context.network.fetch,
        sign: (bytes) => kit.uses.pushKeys.sign(next.keyRef, bytes),
        signal: context.signal,
      });
    },
    record: writePushed,
  },
});
```

`postWebPush` encrypts the payload with `node:crypto`, as RFC 8291 says, with a new key pair and a
new salt for each push. A test holds it to the RFC's own example. It pads each payload to 1 KiB,
because the length of a push would tell the push service which page the notice links to. The push
service can still tell a ring from a count, and a silent push from a loud one. It has to know how
long to keep a push and how urgent it is, or a ring could arrive after the call has ended. v1 uses
the `web-push` package, which also wants the private key to sign the token with, and secrets never
gives one out. nixie would take one function from it, so v2 doesn't add the package. It builds the
signed token itself.

| The push service answers  | The attempt                                                                                                          |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| 2xx                       | is `sent`                                                                                                            |
| 404 or 410                | is `gone`, and `record` forgets the browser, unless it registered again since the attempt began                      |
| 429, or 500 and up        | throws `SendRefusedError` with `canClear` and the wait the service names, 30 seconds when none and 5 minutes at most |
| anything else             | throws `SendRefusedError`, and nothing tries again                                                                   |
| nothing within 15 seconds | ends as failed                                                                                                       |

### Deciding when to send

One worker, `notify`, has `runsWhileHeld: true`. It wakes on every source's `wakesOn` and on the
feature's own events. Each round does this, in order:

1. Make the push keys if there are none, with
   `kit.uses.pushKeys.put(tx, { make: 'key-pair', label: 'web push' })`.
2. Act each push that has no outcome yet, with `once` set to the notice and the browser. This is
   what sends a ring at once, and what goes on after a crash. When the action ends with no send,
   because the browser is off by now or a rule denies it, the worker records the push as `refused`.
   That can be what completes a ring.
3. Stop here when no browser is on.
4. Read every source. An item is new when the last notice didn't cover its subject and `sinceMs`.
5. Work out what is due:

   | What is new                 | Due                                                                                                             |
   | --------------------------- | --------------------------------------------------------------------------------------------------------------- |
   | an `alert` or `urgent` item | an alert to every browser                                                                                       |
   | only `silent` items         | a silent notification to every browser that wasn't told this count                                              |
   | nothing                     | a silent one to each browser that shows a count and wasn't told this one. At zero: "Nothing waits for you now." |

6. Hold it, when one of these is true, and look again at the time given:

   | True now                                            | Holds                                                   | Looks again                                         |
   | --------------------------------------------------- | ------------------------------------------------------- | --------------------------------------------------- |
   | a call is live                                      | everything                                              | in 30 seconds                                       |
   | a page was on screen within `presenceSeconds`       | an alert, and a silent one to a browser that shows none | `presenceSeconds` after the page was last on screen |
   | it is within quiet hours, and no new item is urgent | an alert                                                | when they end, or as soon as something changes      |

7. Go on only once `batchSeconds` have passed since the first round that found something due, held
   or not, so others can join. The worker keeps that time in memory, so a restart counts again. Then
   append the notice, with the items it covers and its browsers, and go back to step 2.
8. Return the earliest of the times above and every source's `nextAtMs`.

- A held round appends nothing, so the next one starts from what waits then.
- When only some browsers are held, the others get their silent notification. That notice leaves the
  new items out of what it covers, so a held browser still hears of them.
- A browser was told a count once a notice went to it, even when the push then failed. It hears from
  nixie again at the next change, and until then it can show the old count. A push that was held, or
  that had nothing to say, told it nothing.
- For a count, the attempt asks the questions of step 6 again, because it can come long after the
  notice: a push can wait for a busy service, or for the next start after a crash. When one of them
  holds it, the push ends as `held`. A notice that reached no browser, and had a push held, no
  longer covers the items it brought, so they are new again.
- An alert ends as `nothing` when its attempt counts zero, and so does a push when there is a later
  count for the same browser.
- When something else changes while an alert still waits for a busy push service, and no browser has
  got it, the next notice is an alert again and brings the same items. A silent count would take the
  alert's place, and your phone would never sound.
- A push that nixie's stop cut short before it went records no outcome, so the next start sends it.
- Quiet hours hold while the next `until` comes before the next `from`. `pickNextFire` of the timers
  package gives both, clock changes included.

### The sources

A source is any value of this shape. The feature that exports one imports nothing from here:

```ts
interface WaitingSource {
  readonly label: string; // for the notifications page
  readonly page: string; // where you deal with it
  // The subject types whose events can change the answer. An event kind stops nixie from starting.
  readonly wakesOn: readonly string[];
  readonly read: WiredReadPort<
    [],
    // nextAtMs: when the answer changes with no event
    { readonly items: readonly WaitingItem[]; readonly nextAtMs: number | null }
  >;
}

interface WaitingItem {
  readonly subject: SubjectRef;
  readonly sinceMs: number; // the same subject with a later time counts as new
  readonly level: 'silent' | 'alert' | 'urgent'; // urgent passes quiet hours
}
```

The app adds the label and the page, and each feature exports the rest.

**Cards** come from rules, because rules knows which cards are routine:

```ts
// NEW, from rules
createRules({
  // …existing options
  waiting: { readQuestions: ports.readWaitingQuestions, leavesOut: ['notifications.push'] },
});
rules.waiting; // { wakesOn: ['kernel.question'], read }
```

- `leavesOut` names the operations whose cards never count, so asking about a push never causes
  another.
- A card you put off isn't an item, and its `laterUntilMs` is the `nextAtMs`. Once back, that time
  is its `sinceMs`, and it is an `alert`, a routine one too.
- A send whose outcome is unknown is `urgent`, a routine card is `silent`, and any other card is an
  `alert`.

**A provider at its cap** is an `urgent` item, from a request that it refused for no credit or a
used-up plan until that model answers again. [Models](models.md) adds it, and says what else ends
it.

**The computer and the vault** add one source each. As in v1, an open ask to take over the computer
is an `alert`, and an unfinished vault entry is `silent`.

### What is stored

| Event                            | In clear                                                                   | Sealed                              |
| -------------------------------- | -------------------------------------------------------------------------- | ----------------------------------- |
| `notifications.keys-made`        | the secret's ref and the public key                                        |                                     |
| `notifications.turned-on`        | the session                                                                | the endpoint and the browser's keys |
| `notifications.registered-again` | the browser                                                                |                                     |
| `notifications.turned-off`       | why: `you`, `replaced`, `session-ended` or `gone`                          |                                     |
| `notifications.decided`          | alert or silent, each item's subject and time, and the browsers it goes to |                                     |
| `notifications.ring-asked`       | the link, when the ring ends, its cause and the browsers it goes to        |                                     |
| `notifications.pushed`           | the browser, what came of it, and the count it now shows                   |                                     |

- The subjects are `notifications.keys`, `notifications.browser` and `notifications.notice`, which
  is one decision or one ring. The settings are kept with the settings package, as the models
  feature keeps its choices.
- Four tables come from these events: `notifications_keys`, `notifications_browsers` with the count
  each one shows, `notifications_notices`, and `notifications_pushes` with one row for each notice
  and browser.
- Every `turn-on` that keeps something makes a new browser subject. A late "gone" about an old
  registration then can't remove the new one.
- Whatever turns a browser off calls `tx.forget` on it, which erases the endpoint and the keys, in
  the action that brought them too. An export of the log leaves both out while the browser is on.

### In your browser

The page is **Notifications**, at `/notifications`. It shows one of these:

| The browser            | The page                                                                                 |
| ---------------------- | ---------------------------------------------------------------------------------------- |
| can't receive web push | "This browser can't receive notifications. Install nixie as an app, or use another one." |
| blocks them            | "This browser blocks notifications from nixie. Allow them in its site settings."         |
| has them on            | "Notifications are on for this browser.", and **Turn off**                               |
| has them off           | **Turn on**, which asks the browser's permission, then registers it with nixie           |

- Above that, it says when nixie sends a notification, that automatic locking hides the count, and
  what a tap opens. When turning on fails, it says "Notifications did not turn on. Try again."
- Below, it shows your quiet hours as two times, with **Save** and **Clear**, the two waits in
  seconds, and what waits: each source's label and count, linked to its page. When nothing waits, it
  says "Nothing waits for you now."
- When the browser fails to answer, it says "This browser did not say whether notifications are on.
  Load the page again."
- On each visit, the page sends nixie the registration that the browser holds. It says "on" only
  once nixie has taken it, so a write that failed never leaves you without notifications.
- A registration works only with the key it was made with. When its `applicationServerKey` differs
  from `publicKey`, as in a browser that used v1 at the same address, the page ends it and shows
  **Turn on**.
- **Turn off** ends the browser's own registration first, then nixie's. When nixie doesn't answer,
  the page says that nixie doesn't know yet that this browser is off. The next push to it finds no
  registration, and nixie forgets the browser.

The service worker is v1's file, in `apps/web/public`. It shows each push under one tag, so a new
count replaces the last. A ring has a tag of its own. A tap closes the notification, then brings the
open nixie window to the link or opens one. The local server has to serve `/service-worker.js` as a
file, with `no-cache`. Today that path gives the page.

A push holds `{ text, link, isLoud }` and nothing else. The push service drops a count after an
hour, and a ring when it ends. An alert asks it for high urgency, and a silent one for low. The
texts are:

- "nixie has 2 things for you." and "nixie has 1 thing for you."
- "Nothing waits for you now."
- "Open nixie for an update.", in place of a count, for a browser with a lock
- "nixie is calling"

### A ring

The calls feature gets three ports, and the app wires three back. Until the calls port, nothing
rings.

```ts
notifications.countRingable; // WiredReadPort<[], number>. How many browsers are on
// link is a path of nixie, such as /call?ring=cq4t7w. cause names the call
notifications.ring; // WiredPort<[{ link, endsAtMs, cause }], void>. In the commit that starts the call
notifications.readQuietEndMs; // WiredReadPort<[], number | null>. null outside quiet hours

calls: {
  isLive: calls.isCallLive, // WiredReadPort<[], boolean>. Holds every count back
  isRinging: calls.isRinging, // WiredReadPort<[cause], boolean>. A ring that ended sends nothing
  onRung: calls.noteRung, // WiredPort<[{ cause, reached }], void>. Once, when every push has ended
}
```

A link that leads outside nixie fails the commit that starts the call, because a tap opens it.

A ring goes out through quiet hours and while you look at nixie. The calls feature decides whether
to ring at all.

### When something goes wrong

| Arrives                    | What happens                                                                                               |
| -------------------------- | ---------------------------------------------------------------------------------------------------------- |
| a forget of what waits     | The next round counts without it, and replaces the count silently                                          |
| the session ends           | Its browser is forgotten in the same commit. A push that was queued finds it off and sends nothing         |
| a crash before a push went | The next start sends it                                                                                    |
| a crash during a push      | That push ends as failed, because it may have arrived. The next change sends a new count                   |
| a silent push service      | It holds up only its own pushes, because each service has a lane of its own                                |
| a source that throws       | The round fails and is tried again. Nothing new goes out meanwhile, and the failures page names the worker |
| a restore                  | Every session has ended, so no browser is on. Each one turns notifications on again after you sign in      |

## How it's built

These are built: `readWaiting` of models, `waiting` of backups, `ports.readWaitingQuestions`, the
key pair and `sign` in secrets, `onSessionEnd`, `hasLock`, everything the send uses, and the
server's half of `live.show`.

1. **Wait for [activity](activity.md)**, whose first step has each page tell nixie that it is on
   screen. Until then `readLastShownAtMs` is always null, and your phone would buzz while you read.
   A wall screen's page never tells it, because a screen on a wall doesn't mean that you look.
2. **The feature**, with its worker, its operations and `postWebPush`.
3. **The wiring**, with `rules.waiting`.
4. **The page and the service worker**, and the path in the local server.
5. **What joins later:** a provider's cap with the models page, the backups source with the backups
   page, the computer and the vault with their ports, and the ring with the calls port.

Bring these v1 tests across:

- `modules/channels/src/notifier/`: `pick-plan.test.ts`, `pick-trigger.test.ts` (as levels) and
  `start-notifier.test.ts`, all but the spending stop
- `modules/channels/src/notice/`, `ring/` and `subscription/`
- `adapters/push-webpush/src/build-web-push-sender.test.ts`
- `apps/server/src/channels/`: `start-push-notices.heavy.test.ts`, `read-notice-state.heavy.test.ts`
  and `read-quiet-end-ms.test.ts`
- `modules/api/src/push/create-push-procedures.heavy.test.ts`
- `apps/web/src/routes/notices.browser.test.ts`, and `apps/web/src/push/`

Add these:

- A card raised in quiet hours still alerts at their end after a restart in between.
- A card answered in quiet hours sends nothing at their end.
- A card raised while a page is on screen alerts 2 minutes after the page goes away.
- A browser that never got a count hears nothing when the count reaches zero.
- A routine card that you put off alerts when it is back.
- A card put off to a time in quiet hours is back at that time, and your phone hears of it when they
  end.
- A browser that holds a registration made with another key shows **Turn on**, in a real browser.
- A browser turned off between the notice and its push ends that push, and a ring still completes.
- A provider that reaches its cap in quiet hours alerts at once, and once only.
- A backup that nixie finds late after a long stop still alerts, though its time is older than the
  last notice.

In `bun verify`, with a push service of its own in the test build: turn notifications on, close the
page, have the assistant ask for something, and read the push. Answer the card, and read the silent
one. Set quiet hours, turn notifications off, and sign out, each with a check of what no longer
arrives.
