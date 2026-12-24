# Notifications

nixie tells your phone and your browsers that something waits for you, so a card never sits unseen.
The notification says how many things wait and never what they are, because a lock screen shows it
to anyone. It stays quiet while you look at nixie, while you are on a call and through your quiet
hours. Once nothing waits, it says so without a sound. The assistant has no part in any of this.

## The feature in code

```ts
// NEW: modules/notifications. It knows no other feature. The app passes it what can wait for you.
const notifications = createNotifications({
  sources: [
    { label: 'Approvals', page: '/approvals', wakesOn: ['kernel.question'], read: readWaitingCards },
    { label: 'Models', page: '/models', ...modelChoice.readWaiting }, // built
    { label: 'Backups', page: '/backups', ...backups.waiting }, // built. NEW: its page, from backups
    // later ports add the computer's open ask to take over, and unfinished vault entries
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

await you.act('notifications.read', {});
// → { publicKey: 'BPx…', isOn: false, quietHours: null,
//     waiting: [{ label: 'Approvals', page: '/approvals', count: 2 }] }
await you.act('notifications.turn-on', { endpoint, keys: { p256dh, auth } }); // this browser
await you.act('notifications.turn-off', {}); // this browser
await you.act('notifications.set-quiet-hours', { quietHours: { from: '22:00', until: '07:00' } });

// The capabilities table. No model gets any of them.
'notifications.read': ['you'],
'notifications.turn-on': ['you'],
'notifications.turn-off': ['you'],
'notifications.set-quiet-hours': ['you'],
'notifications.push': [], // only the feature's own worker, as with rules.suggest

// buildNixieBaseRules, which a nixie moved from v1 gets too. Without it, each push would ask you.
{
  name: 'allow-notifications',
  ruling: 'allow',
  effects: ['notifications.push'],
  note: 'Telling your own browsers that something waits never asks.',
}
```

A source is any value of this shape. The feature that exports one imports nothing from here:

```ts
interface WaitingSource {
  readonly label: string; // for the notifications page
  readonly page: string; // where you deal with it
  readonly wakesOn: readonly string[]; // the subject types whose events can change the answer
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

## What changes from v1, and why

- **nixie makes its own push keys.** In v1 you made a key pair and put it in two files.
- **A restart loses no alert.** v1 kept what it was about to send in memory. Here each round
  compares what waits with what the last notification covered, and both are in the store.
- **Quiet hours are on the notifications page,** because v2 has no settings file.
- **An alert that quiet hours held goes only if its card still waits.** v1 buzzed in the morning for
  older cards, though you had answered the new one.
- **A browser hears "Nothing waits for you now." only if it got a count first.** v1 sent it to every
  browser as soon as one had got a count.
- **A notification opens the page of what waits.** v1 always opened the approvals. When things wait
  on more than one page, it opens the notifications page, which links each.
- **The third try waits at least 2 minutes,** because it uses the waits that every send shares.

Everything else stays as in v1. These are easy to overlook:

- Turning notifications on needs a tap, because the browser asks for its permission only then.
- Changes within 30 seconds make one notification.
- A new alert waits until 2 minutes after a page was last on screen. A silent change to a count that
  a browser already shows goes out at once.
- A card you put off isn't counted until it comes back, and then it alerts again.
- A send whose outcome is unknown alerts through quiet hours. It still waits for a call to end, and
  for you to look away.
- A browser with a lock reads "Open nixie for an update." and no count.
- Notifications go out while nixie is paused.
- A message from the assistant sends no notification.

### What shouldn't come along

- **The settings for the 30 seconds and the 2 minutes.** They become constants, because nothing you
  do calls for another value.
- **Quiet hours that also move a card.** In v1 a card you put off until 23:00 stayed out of the app
  until morning. The card should be there at the time you chose, and only the phone should stay
  quiet.
- **The text for a spending stop.** nixie has no overall spending stop any more, so nothing raises
  it. The first choice below covers what took its place: a cap at the provider.

## Choices only you can make

- **Should your phone alert when the conversation stops at your model provider's cap?** In v1 the
  spending stop did. Today a provider counts as waiting for you only when its sign-in ended, its key
  was refused or its key is about to run out. At a cap, the assistant would go silent and your phone
  would say nothing. The pick is yes: the models feature adds the provider to what waits, from a
  request refused for no credit or a used-up plan until one succeeds.
- **Should the page also turn notifications off?** v1 can't: you sign out, or block nixie in the
  browser's settings. The pick is yes, with one button, because anything you can turn on should turn
  off in the same place.

## The detail

### Operations

Each acts for the browser whose session asks. All but `push` run from the page.

| Operation         | Does                                                                                       | Refuses                                                    |
| ----------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| `read`            | gives what the page shows. `publicKey` is null until the worker's first round              |                                                            |
| `turn-on`         | keeps the browser's registration, in place of an older one of the same session or endpoint | an endpoint that isn't https, and a session that has ended |
| `turn-off`        | forgets the browser's registration                                                         |                                                            |
| `set-quiet-hours` | keeps both times, as `HH:MM` in your zone, or none for `null`                              | a start that equals the end                                |
| `push`            | sends one notification to one browser                                                      | a browser that is no longer on                             |

- `read` changes nothing. The next three change only what nixie keeps, can be undone and widen no
  access, so the starter rules let them run.
- A `turn-on` that brings the same endpoint and keys for the same session appends nothing.
- When `turn-on` adds the first browser, it records what already waits as covered. Your phone then
  doesn't buzz for old cards.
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

`postWebPush` encrypts the payload with the `encrypt` function of the `web-push` package, which v1
uses too. It builds the signed token itself, because the package wants the private key and secrets
never gives one out.

| The push service answers  | The attempt                                                                                                          |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| 2xx                       | is `sent`                                                                                                            |
| 404 or 410                | is `gone`, and `record` forgets the browser                                                                          |
| 429, or 500 and up        | throws `SendRefusedError` with `canClear` and the wait the service names, 30 seconds when none and 5 minutes at most |
| anything else             | throws `SendRefusedError`, and nothing tries again                                                                   |
| nothing within 15 seconds | ends as failed                                                                                                       |

### Deciding when to send

One worker, `notify`, has `runsWhileHeld: true`. It wakes on every source's `wakesOn` and on the
feature's own events. Each round does this, in order:

1. Make the push keys if there are none, with
   `kit.uses.pushKeys.put(tx, { make: 'key-pair', label: 'web push' })`.
2. Act each push that has no outcome yet, with `once` set to the notice and the browser. This is
   what sends a ring at once, and what goes on after a crash.
3. Stop here when no browser is on.
4. Read every source. An item is new when the last notice didn't cover its subject and `sinceMs`.
5. Work out what is due:

   | What is new                 | Due                                                                                                            |
   | --------------------------- | -------------------------------------------------------------------------------------------------------------- |
   | an `alert` or `urgent` item | an alert to every browser                                                                                      |
   | only `silent` items         | a silent notification to every browser that shows another count or none                                        |
   | nothing                     | when the count changed, a silent one to each browser that shows a count. At zero: "Nothing waits for you now." |

6. Hold it, when one of these is true, and look again at the time given:

   | True now                                            | Holds                                                   | Looks again                                    |
   | --------------------------------------------------- | ------------------------------------------------------- | ---------------------------------------------- |
   | a call is live                                      | everything                                              | in 30 seconds                                  |
   | a page was on screen within 2 minutes               | an alert, and a silent one to a browser that shows none | 2 minutes after the page was last on screen    |
   | it is within quiet hours, and no new item is urgent | an alert                                                | when they end, or as soon as something changes |

7. Go on only once 30 seconds have passed since the first round that found something due, held or
   not, so others can join. Then append the notice, with the items it covers and its browsers, and
   go back to step 2.
8. Return the earliest of the times above and every source's `nextAtMs`.

- A held round appends nothing, so the next one starts from what waits then.
- When a call goes live between the notice and its pushes, each push ends as `held`. A notice whose
  pushes were all held covers nothing, so its items are new again once the call ends.
- An alert ends as `nothing` when its attempt counts zero.
- Quiet hours hold while the next `until` comes before the next `from`. `pickNextFire` of the timers
  package gives both, clock changes included.

### The sources

`readWaitingCards` is a small function in the app, over `ports.readWaitingQuestions`. The app writes
it because the kernel doesn't know which cards are routine.

- It leaves out a question about `notifications.push`, so asking about a push never causes another.
- It leaves out a card you put off, and gives `laterUntilMs` as `nextAtMs`. Once back, the card's
  `sinceMs` is that time.
- `why: 'unknown-send'` is `urgent`. A ruling whose `detail.answerTakes` is `'none'`, which the
  approvals page shows as routine, is `silent`. Any other card is an `alert`.

The ports of the computer and the vault add two more. As in v1, an open ask to take over the
computer is an `alert`, and an unfinished vault entry is `silent`. Until the backups page exists,
the backups source names `/notifications` as its page.

### What is stored

| Event                      | In clear                                                                   | Sealed                              |
| -------------------------- | -------------------------------------------------------------------------- | ----------------------------------- |
| `notifications.keys-made`  | the secret's ref and the public key                                        |                                     |
| `notifications.turned-on`  | the session                                                                | the endpoint and the browser's keys |
| `notifications.turned-off` | why: `you`, `replaced`, `session-ended` or `gone`                          |                                     |
| `notifications.decided`    | alert or silent, each item's subject and time, and the browsers it goes to |                                     |
| `notifications.ring-asked` | the link, when the ring ends, its cause and the browsers it goes to        |                                     |
| `notifications.pushed`     | the browser, what came of it, and the count it now shows                   |                                     |

- The subjects are `notifications.keys`, `notifications.browser` and `notifications.notice`, which
  is one decision or one ring. Quiet hours are kept with the settings package, as the models feature
  keeps its choices.
- Four tables come from these events: `notifications_keys`, `notifications_browsers` with the count
  each one shows, `notifications_notices`, and `notifications_pushes` with one row for each notice
  and browser.
- Every `turn-on` that keeps something makes a new browser subject. A late "gone" about an old
  registration then can't remove the new one.
- Whatever turns a browser off calls `tx.forget` on it, which erases the endpoint and the keys, in
  the action that brought them too.

### In your browser

The page is **Notifications**, at `/notifications`. It shows one of these:

| The browser            | The page                                                                                 |
| ---------------------- | ---------------------------------------------------------------------------------------- |
| can't receive web push | "This browser can't receive notifications. Install nixie as an app, or use another one." |
| blocks them            | "This browser blocks notifications from nixie. Allow them in its site settings."         |
| has them on            | "Notifications are on for this browser.", and **Turn off**                               |
| has them off           | **Turn on**, which asks the browser's permission, then registers it with nixie           |

- Below that, it shows your quiet hours as two times, with **Save** and **Clear**, and what waits:
  each source's label and count, linked to its page.
- On each visit, the page sends nixie the registration that the browser holds. It says "on" only
  once nixie has taken it, so a write that failed never leaves you without notifications.
- **Turn off** ends the browser's own registration first, then nixie's.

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
notifications.ring; // WiredPort<[{ link, endsAtMs, cause }], void>. In the commit that starts the call
notifications.readQuietEndMs; // WiredReadPort<[], number | null>

calls: {
  isLive: calls.isCallLive, // holds every count back
  isRinging: calls.isRinging, // read by the attempt. A ring that ended sends nothing
  onRung: calls.noteRung, // once, when every push of the ring has ended: how many browsers it reached
}
```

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

1. **The page says that it is on screen.** The [web client design](../core/web-client.md) has each
   page on screen call `live.show` on each change of thread and every 60 seconds. The client never
   does, so `readLastShownAtMs` is always null and your phone would buzz while you read. The
   client's `live` needs `show` beside `follow`, and the feed needs to call it. The activity page
   needs the same. A wall screen's page never calls it, because a screen on a wall doesn't mean that
   you look. Prove it in a real browser: with the conversation open, `readLastShownAtMs()` gives a
   time.
2. **The feature**, with its worker, its operations and `postWebPush`.
3. **The wiring**: the sources, the rule, the capabilities, `onSessionEnd` and `readLastShownAtMs`.
4. **The page and the service worker**, and the path in the local server.
5. **The ring's ports**, with the calls port.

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
- A backup that nixie finds late after a long stop still alerts, though its time is older than the
  last notice.

In `bun verify`, with a push service of its own in the test build: turn notifications on, close the
page, have the assistant ask for something, and read the push. Answer the card, and read the silent
one. Set quiet hours, turn notifications off, and sign out, each with a check of what no longer
arrives.
