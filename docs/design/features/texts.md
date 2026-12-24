# Texts

The assistant has a phone number of its own. It texts people from that number, reads what comes in,
and can wait for a text, such as a sign-up code. Your rules decide whom it may text, and a text to
anyone else asks you first. Every text that arrives is kept, and wakes nobody unless something waits
for it. A received text is outside content, so the assistant never takes it as your words. Texts
means SMS here, and calls belong to [calls](calls.md).

## The feature at a glance

```ts
// The assistant, in the conversation
await act('texts.send', { to: '+15550100001', body: 'Running 10 minutes late' }); // → { textID }
await act('texts.list', { from: '+15550100001' });
// → { number, texts: [{ textID, from, body, atMs }], next }
await act('texts.read', { textID }); // → { from, body, atMs }
await act('texts.forget', { textID });
await act('threads.wait', {
  when: { on: 'texts.arrived', match: { body: 'garden' } },
  windowMinutes: 1,
}); // → { waitID, isNew: true, recent: [the matching texts of the last 10 minutes] }

// You, on the page
await you.act('texts.connect', {
  number: '+15550100002',
  accountID: 'AC…',
  keyID: 'SK…',
  keySecret,
});
await you.act('texts.disconnect', {});
```

```ts
// modules/texts. Everything on this page is NEW unless a comment names its owner.
export function createTexts(options: { provider: TextProvider; sendWithinMs: number }) {
  const kit = defineFeature<TextsTables>()({
    name: 'texts',
    subjects: {
      text: { shortIDPrefix: 'txt' },
      number: { shortIDPrefix: 'num', neverForgotten: true }, // texts.disconnect ends it
    },
    migrations: TEXTS_MIGRATIONS,
    uses: {
      messages: threads.messages.use({ arrived: textArrived }),
      triggers: threads.triggers.offer({
        offers: { arrived: arrivedTrigger },
        checkWait,
        readRecent, // the last 10 minutes, up to 20
      }),
      keys: secrets.use({ type: 'provider-key' }),
    },
  });

  const feature = kit.feature({ about, operations, projections, workers: [poll] });

  return { feature, readOwnPlaces, check };
}

// The port. Its one adapter is adapters/texts-twilio, and tests bring one that lives in memory.
interface TextProvider {
  origin: string; // 'https://api.twilio.com'
  placeKey: (keyID: string) => Placement; // HTTP Basic, with the key's ID as the user
  sendText: (out: Outside, text: OutgoingText) => Promise<{ providerID: string }>;
  findSentTexts: (out: Outside, text: OutgoingText, sinceMs: number) => Promise<SentText[]>;
  listArrived: (out: Outside, sinceMs: number) => Promise<ArrivedText[]>; // every page
}

type Outside = Pick<AttemptContext, 'network' | 'signal'> & {
  secret: SealedSecret;
  accountID: string;
};
```

```ts
// apps/nixie, the capabilities table. threads is the conversation and tasks.
'texts.connect': ['you'],
'texts.disconnect': ['you'],
'texts.send': threads,
'texts.list': ['you', ...threads],
'texts.read': ['you', ...threads],
'texts.forget': ['you', ...threads],
'texts.arrived': threads, // the trigger, which NIXIE_TRIGGERS lists too

// The starter rules. The existing allow-reads covers list and read.
{
  name: 'allow-text-forget',
  ruling: 'allow',
  effects: ['texts.forget'],
  impact: { destinations: 'none' },
  note: 'Forgetting a text that came in, such as a used code, never asks.',
},
// A send goes unasked only to a number you know. That one rule also covers mail and Google, and
// arrives with the lists of the places feature. Any other number asks.

// apps/nixie, build-nixie-features.ts
const texts = createTexts({ provider: createTwilioTexts(), sendWithinMs: 24 * HOUR_MS });
createPlaces({ own: [texts.readOwnPlaces, …] }); // the assistant's number counts as yours
createHealth({ checks: [texts.check, …] });
```

## What changes from v1, and why

- **An approved text that hasn't gone 24 hours after your yes is dropped**, and whoever asked hears
  so. A late text misleads. v1 sent it however long a pause held it. The time counts from the
  request when no card was needed.
- **Each text arrives as a message of its own**, at once, and the window holds back only the wake.
  Forgetting one then removes only that one. v1 joined the later ones into one text.
- **You connect the number on a page.** v1 read it from the deployment's files, and in v2 only the
  secrets service holds a key.
- **The tools are named `texts_…`**, by the area they work in. v1 called them `phone_…`, which reads
  like calls.

Everything else stays as in v1. These are easy to miss:

- The first poll reads no old texts. Each later one looks back a day, because a provider can list a
  text late.
- After an outage, a text that is over an hour old is kept and wakes nobody.
- The assistant may forget a text without asking. The provider keeps its own copy, and the next poll
  doesn't bring the text back.

### What shouldn't come along

- **Three wake tools of its own.** Every trigger shares one set.
- **The setting for how often to poll.** Nothing gains from another time than 20 seconds.
- **The setting for the provider's address.** It served the tests, which bring a provider of their
  own.

## The detail a builder needs

| Operation          | Input                                                                                                              | Refused when                                                                             |
| ------------------ | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| `texts.send`       | `to`: one number such as `+15550100001` (`^\+[1-9]\d{6,14}$`). `body`: 1 to 640 characters as a reader counts them | no number is connected, a bad number, or too long, all before a card                     |
| `texts.list`       | `from`: a whole number or sender name, in any case. `limit`: 1 to 50 (20). `before`: a `textID`                    | the text that `before` names is unknown                                                  |
| `texts.read`       | `textID`                                                                                                           | the text is unknown or forgotten                                                         |
| `texts.forget`     | `textID`                                                                                                           | the text is unknown or forgotten                                                         |
| `texts.connect`    | the number, the account's ID, and an API key's ID and secret                                                       | a malformed one, or another number is connected. The same number again takes the new key |
| `texts.disconnect` | none                                                                                                               | no number is connected                                                                   |

- **Sending** has the number as its one destination, of the kind `phone-number`, and the provider as
  its contact. The card shows the number and the words, and you can edit the words. `content` is
  `['body']`.
- **Connecting** widens access, takes `keySecret` as a secret input and names the provider in
  `contacts`. It asks for an API key, which you can revoke alone, where the account's main token
  opens everything.
- **Forgetting** says `undoable: false` and erases the text's words, the messages that woke for it
  and the results that opened it. The provider's ID stays, so the poll knows the text.
- `isOffered` hides the assistant's four tools until a number is connected. After a disconnect,
  `texts.list` and `texts.read` stay for the texts that are kept.

### Sending once

```ts
send: {
  intent: sendIntent,
  retry: { kind: 'never' },
  startBeforeMs: (_intent, times) =>
    (times.approvedAtMs ?? times.queuedAtMs) + options.sendWithinMs,
  waitMs: 5000,
  attempt, // provider.sendText
  probe, // one match is landed, and anything else is unknown, which asks you
  foundID: (sent) => sent.providerID, // so two sends never claim one text
  record, // appends texts.sent
},
```

- The provider can't mark a text with nixie's own key. So the probe looks for a text to the same
  number with the same words, sent since the attempt began. It answers `unknown` for none or
  several, while another open send has the same number and words, and always in a restored store. It
  never answers `missing`, because nixie would then send the text again.
- The provider's own refusal ends the send with its words. A rate limit, a server error or silence
  is an unknown outcome.

### Hearing a text

```ts
const arrivedTrigger = {
  match: z.strictObject({
    from: z.array(z.string().min(1)).min(1).optional(), // a whole number or name, in any case
    body: z.string().min(1).optional(), // part of the words, in any case
  }),
  whileRunning: 'count',
  message: textArrived, // { textID, from, body }, both texts as outside text
};

await kit.uses.triggers.fire(tx.wired, 'arrived', {
  fromMs: text.receivedAtMs, // the provider's clock counts whole seconds
  atMs: text.receivedAtMs + 999, // so a wait set in the same second still hears it
  uses: [number],
  isMatch: (match) => isTextMatch(match, text),
  message: {
    key: text.providerID,
    value: { textID, from, body },
    copies: [{ type: 'texts.text', id: textID }],
  },
});
```

- A sender chooses the name on a text, so a match on a name proves nothing. The trigger's words say
  so.
- `checkWait` refuses a wait while no number is connected. A wait names a sender and words, never a
  text, so forgetting a text ends none.
- A task's list of tools doesn't narrow what its wait hears. A task without `texts.read` still gets
  the text that woke it, because the message holds the words.
- **The poll** is a worker with `everyMs: 20_000` and
  `backOffMs: { first: 60_000, longest: 3_600_000 }`, or as long as the provider asks. It uses
  `runsWhileHeld: 'paused'`, so it goes on in a pause and waits in a restored store. Its `reaches`
  is the provider, `coveredBy` the action that connected the number. New texts, their firings and
  the poll's place are one commit.

### Events and tables

| Event                                   | Subject | Clear                                         | Sealed                  |
| --------------------------------------- | ------- | --------------------------------------------- | ----------------------- |
| `texts.connected`, `texts.disconnected` | number  | secret ref, action, and where the poll starts | the number, the account |
| `texts.arrived`                         | text    | provider's ID, time                           | sender, words           |
| `texts.sent`                            | text    | provider's ID, time                           | number, words           |
| `texts.polled`                          | number  | the poll's place, when it moves               |                         |

The tables are `texts_number` (one row, with the poll's place) and `texts_texts` (provider's ID,
direction, time). A sender is sealed, so a list from one sender opens the texts to filter them.

The page is `/texts`, a `WebModule` that needs `texts.list`. It has the form to connect a number, or
the connected number with the button to disconnect it, and the texts that came in, each with a
button to forget it.

### What arrives in the middle

| Arrives                           | What happens                                                                             |
| --------------------------------- | ---------------------------------------------------------------------------------------- |
| a pause                           | A text waits, and its 24 hours go on counting. Arrivals are kept, and wake at the resume |
| a crash during a poll             | The place didn't move, so the next poll reads the same texts, and keeps each once        |
| you disconnect while a text waits | It ends unsent, and whoever asked hears why. The texts and the waits stay                |
| a wait ends while a poll is slow  | A text sent before the end still reaches it                                              |

## Codes for a sign-up

The assistant gives a site its number, sets a wait with a short window, types the code that arrives
and forgets the text. When a site refuses the number, or no code comes, it asks you to take over.
Some providers filter codes before nixie sees them, and then the provider's own log is the only
place that says so.

## How it's built

Nothing is built yet, and the core has everything the feature needs. Build it in this order:

1. `modules/texts` with the in-memory provider: sending, the poll, the trigger and the reads.
2. `adapters/texts-twilio`, from v1's `adapters/phone-twilio`.
3. The page and the wiring.

These v1 tests move over with their cases:

- `modules/phone/src/source`, for the poll's place, late listings and the hour;
- `modules/phone/src/store` and `modules/phone/src/tool/build-phone-tools`;
- the settlement and erasure tests in `modules/phone/src`;
- `adapters/phone-twilio/src/build-twilio-phone.test.ts`, with its mocked replies.

New tests cover the 24 hours, a second text with the same words while the first is unsettled, and a
wait with no number connected.

These journeys in `bun verify` prove it, with the in-memory provider. The action `deliver-text` is
NEW in v2:

- wait for a number, deliver a text from it, and see the wake with the code;
- deliver a text from another number, and see that it is kept and wakes nobody;
- send a text, find the number on the card, and approve it.
