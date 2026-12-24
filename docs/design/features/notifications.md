# Notifications

A notification tells you on your phone or in your browser that something in nixie waits for you, so
a card never sits unseen. It says how many things wait and never what they are, because a phone
shows it outside your signed-in session. Quiet hours hold alerts back at night.

This is an early sketch. It tests the core contracts, and the feature gets its full design before it
is built.

## Behaviours

| Behaviour in v1                                                                                                                                                 | In v2   | Why, when changed                                                                                                  |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------ |
| Turn notifications on per browser, with a tap that asks the browser's permission                                                                                | kept    |                                                                                                                    |
| The page says when this browser can't receive them, blocks them, or has them on, and when this nixie has no push keys                                           | changed | nixie makes its keys as it first starts, so it always has them                                                     |
| Hand the subscription to nixie again on each visit, to recover from a failed write, and store it only while the session is live                                 | kept    |                                                                                                                    |
| Your settings hold the push keys you made                                                                                                                       | changed | The feature makes its own keys, so you have nothing to set up                                                      |
| Signing out or revoking a session ends its notifications                                                                                                        | kept    | A session that lapses ends them too                                                                                |
| Text holds a count and a link, and no person, action, amount or time                                                                                            | kept    |                                                                                                                    |
| A browser with a lock gets "Open nixie for an update." in place of a count. "Nothing waits for you now." and a ring reach it unchanged                          | kept    |                                                                                                                    |
| Changes within 30 seconds make one notification. That wait, and the 2 minutes below, are settings                                                               | kept    |                                                                                                                    |
| A new card, a card that comes back and a request to take over the computer alert. A memory change, a routine card and an unfinished vault entry arrive silently | kept    |                                                                                                                    |
| When something is answered, silently replace the one on screen with the new count                                                                               | kept    |                                                                                                                    |
| Hold a new one back while a page showed nixie in the last 2 minutes, then send it                                                                               | kept    |                                                                                                                    |
| Hold alerts through quiet hours and send one when they end. Silent ones still go out                                                                            | kept    |                                                                                                                    |
| A send whose outcome is unknown alerts through quiet hours, and ends the wait of any alert they hold                                                            | kept    |                                                                                                                    |
| A card put off until later comes back in the app at that time                                                                                                   | changed | Quiet hours also delayed the card. The owner decided that the card returns on time, and only the phone stays quiet |
| Hold everything back during a live call                                                                                                                         | kept    |                                                                                                                    |
| Count again just before each send and each retry, drop an alert when nothing waits, and skip a browser that signed out                                          | kept    |                                                                                                                    |
| Try 3 times when the push service is busy or failing, after the wait it names, up to 5 minutes. Any other failure drops the notification and asks you nothing   | changed | The third try waits at least 2 minutes, by the waits that every send shares                                        |
| The push service drops a notification it could not deliver for an hour                                                                                          | kept    |                                                                                                                    |
| A tap closes the notification and goes to the open nixie window, or opens one                                                                                   | kept    |                                                                                                                    |
| Notifications go out while you pause nixie                                                                                                                      | kept    |                                                                                                                    |
| Remove a subscription its push service calls gone, unless the browser registered again since                                                                    | kept    |                                                                                                                    |
| Ring for a call with its own text, tag and link, once, with no retry, and only while the ring lasts                                                             | kept    |                                                                                                                    |
| A pop-up in the app that you dismissed stays away after a reload, while its card stays open                                                                     | kept    |                                                                                                                    |
| An alert for a spending stop                                                                                                                                    | dropped | The owner dropped the overall spending meter, so nothing raises that stop                                          |
| A restart forgets what was about to be sent                                                                                                                     | changed | The feature reads what waits from the store, so a restart no longer loses an alert                                 |
| Quiet hours are in the settings file                                                                                                                            | changed | They are on the notifications page, because v2 keeps your settings in the app                                      |
| A browser keeps its notifications until it signs out or you block them there                                                                                    | changed | The page can also turn them off for that browser                                                                   |
| No notification for an ordinary message                                                                                                                         | kept    |                                                                                                                    |

## In code

The feature owns the list of what needs you, and knows no other feature. The distribution passes it
the sources:

```ts
const notifications = createNotifications({
  sources: [
    { wakesOn: ['kernel.question'], read: readWaitingCards }, // over ports.readWaitingQuestions
    models.readWaiting, // a feature or service exports the shape, and imports nothing
    backups.waiting,
    // …the computer's hand-overs and unfinished vault entries, in the same shape
  ],
  readZone,
  origin: parts.origin, // each notification links to it
  pickSessionID: (cause) => findSessionID(cause),
  isSessionLive: signedIn.isSessionLive,
  hasLock: signedIn.hasLock, // locked now, or locks by itself
  readLastShownAtMs: live.readLastShownAtMs, // of any session
  isBusy: calls.isCallLive,
  isRinging: calls.isRinging,
  onRung: calls.noteRung,
});
// createDevices gets notifications.handleSessionEnd under onSessionEnd

interface WaitingSource {
  readonly wakesOn: readonly string[]; // the subject types whose changes can change the answer
  readonly read: WiredReadPort<
    [],
    { readonly items: readonly WaitingItem[]; readonly nextAtMs: number | null }
  >;
}

interface WaitingItem {
  readonly subject: SubjectRef;
  readonly sinceMs: number;
  readonly level: 'silent' | 'alert' | 'urgent'; // urgent passes quiet hours
}
```

`readWaitingCards` leaves out a card that is put off, gives its return as `nextAtMs`, and leaves out
a question about `notifications.push` itself, so a rule that asks about pushes can't start a loop. A
card's level comes from `detail.answerTakes`: `'none'` is silent, and anything else alerts. A send
whose outcome is unknown is urgent.

```ts
await you.act('notifications.turn-on', { endpoint, keys }); // for the session that asks
await you.act('notifications.turn-off', {});
await you.act('notifications.read', {}); // { publicKey, isOn, quietHours, waiting }
await you.act('notifications.change', { quietHours: { from: '22:00', until: '07:00' } });

// Held only by the feature's own worker. One send for each browser.
const push = kit.operation({
  description: 'Sends one browser a notification.',
  input: z.strictObject({ subscriptionID, notice }),
  impact: async (input, tx) => {
    const { host, origin } = await readPushService(tx, input.subscriptionID);
    const destinations = [{ kind: 'host', id: host }];

    return { ...SENDS_NOTICE, destinations, contacts: [origin], uses: [toSubscription(input)] };
  },
  send: {
    intent: z.object({ subscriptionID: z.string(), host: z.string(), notice }),
    retry: { kind: 'repeatable' }, // one tag, so a repeat replaces the one on screen
    tries: (intent) => (intent.notice.kind === 'ring' ? 1 : 3),
    whenUnknown: 'fail',
    runsWhileHeld: true,
    timeLimitMs: 15_000,
    startBeforeMs: (intent) => intent.notice.endsAtMs, // null for a count
    lane: (intent) => ({ name: `${intent.notice.kind} ${intent.host}`, atOnce: 4 }),
    attempt: async (intent, context) => {
      const target = await context.read((tx) => readTarget(tx, intent)); // counts again
      if (target.kind !== 'send') return target; // nothing to say, signed out, or a call is live

      return sendWebPush(target, {
        fetch: context.network.fetch,
        sign: (bytes) => kit.uses.vapid.sign(target.keyRef, bytes),
      }); // 'sent' or 'gone'. A busy service throws SendRefusedError with its wait
    },
    record: (tx, intent, outcome) => writePushed(tx, intent, outcome),
  },
  // …output, describe, apply
});
```

A small worker of its own sends each ring at once. Another does the rest. Both have
`runsWhileHeld: true`. The second one:

1. As nixie first starts, makes the signing keys with
   `kit.uses.vapid.put(tx, { make: 'key-pair', label: 'web push' })`. A browser needs the public key
   before it can turn notifications on.
2. Wakes on each source's subject types and its own events, and gives others 30 seconds to join.
3. Compares what waits with what it last sent, and records the notice it decided on.
4. Calls `context.act('notifications.push', input, { cause, once })` for each browser. `once` is the
   notice and the browser, so a round that a crash cut sends no second one.
5. Returns the earliest of each source's `nextAtMs`, the end of quiet hours, and its next look at a
   page or a call.

Whatever rings for a call uses these ports, which the distribution wires:

```ts
readonly countRingable: WiredReadPort<[], number>; // asked before a ring is promised
readonly ring: WiredPort<
  [ring: { link: string; endsAtMs: number; cause: readonly SubjectRef[] }],
  void
>;
readonly readQuietEndMs: WiredReadPort<[], number | null>;

// Options of the feature
readonly isRinging: WiredReadPort<[cause: readonly SubjectRef[]], boolean>; // read before the send
readonly onRung: WiredPort<[cause: readonly SubjectRef[], reached: number], void>; // 0: nobody
```

| Event                      | Holds in clear                                    | Holds sealed                        |
| -------------------------- | ------------------------------------------------- | ----------------------------------- |
| `notifications.turned-on`  | the session and a generation                      | the endpoint and the browser's keys |
| `notifications.turned-off` | why: you, the session or the push service         | nothing                             |
| `notifications.decided`    | the count, the level and the newest item's time   | nothing                             |
| `notifications.pushed`     | the browser, the kind of text and what came of it | nothing                             |
| `notifications.ring-asked` | the link and when the ring ends                   | nothing                             |

- The endpoint comes from the browser, so it must be https, and the network checks its address.
- Signing out, a revoke, a lapse, turning them off and a "gone" from the push service each call
  `tx.forget` on the subscription, so its endpoint and keys are erased.
- "Gone" counts only when the generation is still the one that the attempt read, so an answer about
  an old registration never removes the browser's newer one.
- The starter rules allow `notifications.push` by name, and no model gets these operations.
- The browser keeps which pop-ups you dismissed, by the item's subject and time.

The texts are fixed: "nixie has 2 things for you.", "Nothing waits for you now.", "Open nixie for an
update.", and "nixie is calling".

## When something arrives in the middle

| Arrives                | An alert that waits or is on its way                                      | A ring                                                   |
| ---------------------- | ------------------------------------------------------------------------- | -------------------------------------------------------- |
| a forget of what waits | The next count leaves it out. The one on screen is replaced silently      | The caller ends the call, and `isRinging` stops the send |
| a pause                | It goes out                                                               | It goes out                                              |
| a crash                | The next round decides again, or sends the rest of a recorded notice      | One attempt at most. A cut one ends as failed            |
| a silent push service  | Ends at 15 seconds, then tries again. Other services have their own lanes | Counts as not reached, and the other browsers ring       |
| the same change twice  | One notice, because the count is the same                                 | One push for each browser                                |
| the session ends       | The subscription goes, and a queued push with it                          | The same                                                 |

## Core designs it uses

- [Sends](../core/sends.md) and [outside access](../core/outside-access.md): the push itself.
- [Secrets](../core/secrets.md): the key pair, and a signature made with it.
- [Cards and answers](../../architecture/cards-and-answers.md): the cards that wait.
- [Actions](../../architecture/actions.md): the worker's `act`, with a cause and a key.
- [Devices and taps](../core/devices-and-taps.md): the session and its end.
- [The web server](../core/web-server.md): when a page last said that it was on screen.
- [The browser lock](../core/browser-lock.md): what a locked browser may show.
- [Times and the user's zone](../../architecture/times.md): the zone of quiet hours.
- [Events and forgetting](../core/events-and-forgetting.md): erasing a subscription.

## Open choices

- **Where quiet hours start.** None are set until you pick them.
