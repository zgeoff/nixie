# Notifications

A notification tells you on your phone or in your browser that something in nixie waits for you, so
a card never sits unseen. It says how many things wait and never what they are, because a phone
shows it outside your signed-in session. Quiet hours hold it back at night.

This is an early sketch. It tests the core contracts, and the feature gets its full design before it
is built.

## Behaviours

| Behaviour in v1                                                                              | In v2   | Why, when changed                                                                                                  |
| -------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------ |
| Turn notifications on per browser, with a tap that asks the browser's permission             | kept    |                                                                                                                    |
| The page says when this browser can't receive them, blocks them, or has them on              | kept    |                                                                                                                    |
| Hand the subscription to nixie again on each visit, to recover from a failed write           | kept    |                                                                                                                    |
| Signing out or revoking a session ends its notifications                                     | kept    |                                                                                                                    |
| Text holds a count and a link, and no person, action, amount or time                         | kept    |                                                                                                                    |
| A browser with a lock gets "Open nixie for an update.", with no count                        | kept    |                                                                                                                    |
| Changes within 30 seconds make one notification                                              | kept    |                                                                                                                    |
| A new card alerts; a memory change or a routine card arrives silently                        | kept    |                                                                                                                    |
| When something is answered, silently replace the one on screen with the new count            | kept    |                                                                                                                    |
| Hold a new one back while a page showed nixie in the last 2 minutes, then send it            | kept    |                                                                                                                    |
| Hold alerts through quiet hours and send one when they end                                   | kept    |                                                                                                                    |
| A send whose outcome is unknown alerts through quiet hours                                   | kept    |                                                                                                                    |
| A card put off until later comes back in the app at that time                                | changed | Quiet hours also delayed the card. The owner decided that the card returns on time, and only the phone stays quiet |
| Hold everything back during a live call                                                      | kept    |                                                                                                                    |
| Count again just before each send and each retry, and drop an alert when nothing waits       | kept    |                                                                                                                    |
| Try 3 times, after the wait the push service names                                           | kept    |                                                                                                                    |
| Remove a subscription its push service calls gone, unless the browser registered again since | kept    |                                                                                                                    |
| Ring for a call with its own text, tag and link, once, and only while the ring lasts         | kept    |                                                                                                                    |
| An alert for a spending stop                                                                 | dropped | The owner dropped the overall spending meter, so nothing raises that stop                                          |
| A restart forgets what was about to be sent                                                  | changed | The feature reads what waits from the store, so a restart no longer loses an alert                                 |
| Quiet hours are in the settings file                                                         | changed | They are on the notifications page, because v2 keeps your settings in the app                                      |
| No notification for an ordinary message                                                      | changed | A setting, off by default, as the owner decided                                                                    |

## In code

The feature knows no other feature. The distribution passes it a list of what can wait:

```ts
const notifications = createNotifications({
  sources: [
    { wakesOn: ['kernel.question'], read: readWaitingQuestions }, // NEW readWaitingQuestions
    { wakesOn: ['computer.handover'], read: computer.readWaiting },
  ],
  readZone,
  pickSession: (cause) => findSession(cause), // the action names its session as its cause today
  isSessionLive: devices.isSessionLive,
  isLocked: browserLock.isSet, // NEW
  readLastShownAtMs: web.readLastShownAtMs, // NEW
  isBusy: calls.isCallLive,
});

interface WaitingSource {
  // The subjects whose changes can change the answer.
  readonly wakesOn: readonly SubjectType[];
  readonly read: WiredReadPort<[], readonly WaitingItem[]>;
}

interface WaitingItem {
  readonly subject: SubjectRef;
  readonly sinceMs: number;
  readonly level: 'silent' | 'alert' | 'urgent'; // urgent passes quiet hours
}
```

```ts
await you.act('notifications.turn-on', { endpoint, keys }); // for the session that asks
await you.act('notifications.turn-off', {});
await you.act('notifications.read', {}); // { publicKey, isOn, quietHours, onMessages }
await you.act('notifications.change', { quietHours: { from: '22:00', until: '07:00' } });

// Held only by the feature's own worker. One send for each browser.
const push = kit.operation({
  description: 'Sends one browser a notification.',
  input: z.strictObject({ subscriptionID, notice }),
  impact: (_input, tx) => ({ ...SENDS_NOTICE, destinations: [{ kind: 'site', id: host }] }),
  send: {
    intent: z.object({ subscriptionID: z.string(), notice }),
    retry: { kind: 'repeatable' }, // one tag, so a repeat replaces the one on screen
    startBeforeMs: (intent) => intent.notice.endsAtMs, // NEW
    attempt: async (intent, context) => {
      const target = await context.read((tx) => readTarget(tx, intent)); // counts again
      if (target === null) return { kind: 'nothing-to-say' };

      return sendWebPush(target, {
        fetch: context.fetch, // NEW
        sign: (bytes) => vapid.sign(ref, bytes), // NEW
        signal: AbortSignal.any([context.signal, AbortSignal.timeout(15_000)]),
      });
    },
    // 'gone' removes the subscription, when its generation is still the one the attempt read
    record: (tx, intent, outcome) => writePushed(tx, intent, outcome),
  },
  // …output, describe, apply
});
```

A worker wakes on each source's subjects, waits 30 seconds for more, and compares what waits with
what each browser last showed. It returns the end of quiet hours, or its next look at a page or a
call, as its next wake.

Calls ring through a port that the distribution wires:

```ts
readonly ring: WiredPort<[ring: { link: string; endsAtMs: number; cause: readonly SubjectRef[] }], void>;
readonly readQuietEndMs: WiredReadPort<[], number | null>;
readonly onRung: (tx, ring, reached: number) => Promise<void>; // 0: nobody could hear it
```

| Event                      | Holds in clear                            | Holds sealed                        |
| -------------------------- | ----------------------------------------- | ----------------------------------- |
| `notifications.turned-on`  | the session and a generation              | the endpoint and the browser's keys |
| `notifications.turned-off` | why: you, the session or the push service | nothing                             |
| `notifications.pushed`     | the count, the level and the kind of text | nothing                             |
| `notifications.ring-asked` | the link and when the ring ends           | nothing                             |

- The endpoint comes from the browser, so it must be https, and each attempt checks its address.
- An answer about an old registration never removes the browser's newer one.
- The starter rules allow `notifications.push` by name. A question about a push itself never counts
  as waiting, so a rule that asks about pushes can't start a loop.
- While you pause nixie, no notification goes out.
- The feature makes its signing keys the first time a browser turns notifications on, and only the
  public key reaches the browser.
- No model gets these operations.

The texts are fixed: "nixie has 2 things for you.", "Nothing waits for you now.", "Open nixie for an
update.", "nixie is calling" and, when messages are on, "nixie sent you a message."

## What it needs from the core

- **The kernel:** a read port for what waits for an answer, with each question's reason, impact and
  time to come back. `readOpenQuestions` reads only the questions of a cause the feature owns.
- **The kernel's sends:** a time after which a send is no longer worth starting. A ring that is over
  must never go out.
- **The kernel's sends:** room for urgent sends. A silent push service must not hold up a mail, and
  a stuck mail must not hold up a ring.
- **The kernel's workers:** a cause on a worker's own action, so a ring stops with its call and
  activity shows why it went.
- **Secrets and the network:** the network through the attempt alone, for a host that isn't known
  ahead, with the address checked on each connection.
- **Secrets:** a signature made with a kept key. Web push signs each request, and today a feature
  can only place a secret in one.
- **The web server:** when a visible page last held a live connection.
- **The browser lock:** whether a session's browser has a lock.

## Open choices

- **Where quiet hours start.** None are set until you pick them.
- **What a message notification says.** It says that a message came, and shows none of its words.
