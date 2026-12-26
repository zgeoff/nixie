# Texts

The assistant has a phone number of its own. It texts people from that number, reads what comes in,
and can wait for a text, such as a sign-up code. Your rules decide whom it may text, and a text to
anyone else asks you first. Every text that arrives is kept, and wakes nobody unless something waits
for it. A received text is outside content, so the assistant never takes it as your words. Texts
means SMS here, and calls belong to [calls](calls.md).

## The whole feature in code

```ts
// The app
const texts = createTexts({ provider: createTwilioTexts({ origin }), … });

// The assistant, in the conversation
await act('texts.send', { to: '+15550100001', body: 'Running 10 minutes late' }); // → { textID }
await act('texts.list', { from: '+15550100001' });
// → { number, texts: [{ textID, from, body, atMs }], next }
await act('texts.read', { textID }); // → { from, body, atMs }
await act('texts.forget', { textID });
await act('threads.wait', {
  when: { on: 'texts.arrived', match: { body: 'garden' } },
  windowMinutes: 1,
}); // → { triggerID, isNew: true, recent: [the matching texts of the last 10 minutes] }

// You, on the page
await you.act('texts.connect', {
  number: '+15550100002',
  accountID: 'AC…',
  keyID: 'SK…',
  keySecret,
});
await you.act('texts.read-number', {}); // → { number }, or null while none is connected
await you.act('texts.disconnect', {});
```

## What changes from v1, and why

- **An approved text that hasn't gone 24 hours after your yes is dropped**, and whoever asked hears
  so. A late text misleads. This was asked for, and v1 had no such limit. The time counts from the
  request when no card was needed.
- **Each text arrives as a message of its own**, at once, and the window holds back only the wake.
  Forgetting one then removes only that one, which was asked for. v1 joined the later ones into one
  text.
- **The three wake tools are the ones that every trigger shares.**
- **The message that wakes the assistant shows the text, and not which wait matched.** v1 names each
  one, with what it matches and when it ends. In v2 a trigger fires with one message for every wait
  that hears it, so the message can't name one. The assistant finds the wait with `triggers_list`.
- **A task given only some tools names `texts.arrived` among them to hear texts.** [Tasks](tasks.md)
  takes a trigger's name there, as it takes a tool's.
- **A task texts a stranger unasked only at a number in its `places`.** Your one yes to
  [the task](tasks.md#your-one-yes) covers them. In v1 a task's definition can list numbers.
- **You connect the number on a page.** v1 read it from the deployment's files. In v2 only the
  secrets service holds a key, and the poll stands on the action that connected the number.

Everything else stays as in v1. These are easy to miss:

- The first poll reads no old texts. Each later one looks back a day, because a provider can list a
  text late.
- After an outage, a text that is over an hour old is kept and wakes nobody.
- The assistant may forget a text without asking. The provider keeps its own copy, and the next poll
  doesn't bring the text back.

## The detail a builder needs

### The feature and its wiring

```ts
// modules/texts. Everything on this page is NEW unless a comment names its owner.
export function createTexts(options: TextsOptions) {
  const kit = defineFeature<TextsTables>()({
    name: 'texts',
    subjects: {
      text: { shortIDPrefix: 'txt', forget: 'plain' },
      number: { shortIDPrefix: 'num', forget: 'never' }, // texts.disconnect ends it
      send: { shortIDPrefix: 'tsn', forget: 'never' }, // one open send, for the probe. It ends with its attempt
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

  return { feature, readOwnPlaces };
}

interface TextsOptions {
  provider: TextProvider;
  pollIntervalMs: number; // from the settings file
}

// The port. Its one adapter is adapters/texts-twilio, and tests bring one that lives in memory.
interface TextProvider {
  origin: string; // as the app gave it

  // What an account's ID and a key's ID look like, and the words for one that doesn't. nixie checks
  // both, so a secret pasted in the wrong box never reaches the log.
  forms: { accountID: IDForm; keyID: IDForm };

  // The one place the key may go: the account's own paths, over HTTP Basic with the key's ID as user
  placeKey: (account: { accountID: string; keyID: string }) => Sites;
  sendText: (out: Outside, text: OutgoingText) => Promise<{ providerID: string }>;
  readSentTexts: (out: Outside, text: OutgoingText, sinceMs: number) => Promise<SentText[]>;

  // every page of the texts that came to this number
  // Each has receivedAtMs, the start of the time it was stamped with, and precisionMs, 1000 for a second
  listArrived: (out: Outside, query: { number: string; sinceMs: number }) => Promise<ArrivedText[]>;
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
'texts.read-number': ['you'], // what the page shows
'texts.send': threads,
'texts.list': threads,
'texts.read': threads,
'texts.forget': threads,
'texts.arrived': threads, // the trigger, which NIXIE_TRIGGERS lists too

// The starter rules. The existing allow-reads covers list and read.
{
  name: 'allow-text-forget',
  ruling: 'allow',
  effects: ['texts.forget'],
  impact: { destinations: 'none' },
  note: 'Forgetting a text that came in, such as a used code, never asks.',
},
// A text to a number you know goes at once by allow-sends-to-known, on the places page. Texts adds
// its effect texts.send to it

// apps/nixie, build-nixie-features.ts
const texts = createTexts({
  provider: createTwilioTexts({ origin: settings.textsProviderURL }),
  pollIntervalMs: settings.textsPollIntervalMs,
});
createPlaces({ own: [texts.readOwnPlaces, …] }); // so @owner covers the assistant's number
```

As in v1, two settings are yours, in the settings file that [deployment](deployment.md) describes.
The wait before a text wakes somebody again is `wake_rules_window`, which [mail](mail.md) shows.

```yaml
texts_poll_interval: 20s # how often nixie asks the provider for new texts
texts_provider_url: https://api.twilio.com
```

### Operations

| Operation           | Input                                                                                                              | Refused when                                                                                                         |
| ------------------- | ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `texts.send`        | `to`: one number such as `+15550100001` (`^\+[1-9]\d{6,14}$`). `body`: 1 to 640 characters as a reader counts them | no number is connected, a bad number, an empty body, or too long, all before a card. Spaces alone go to the provider |
| `texts.list`        | `from`: a whole number or sender name, in any case. `limit`: 1 to 50 (20). `before`: the last `next`               | no number is connected, or the text that `before` names is unknown                                                   |
| `texts.read`        | `textID`                                                                                                           | no number is connected, or the text is unknown or forgotten                                                          |
| `texts.forget`      | `textID`                                                                                                           | no number is connected, or the text is unknown or forgotten                                                          |
| `texts.connect`     | the number, the account's ID, and an API key's ID and secret                                                       | a malformed one, or another number is connected. The same number again takes the new key                             |
| `texts.disconnect`  | none                                                                                                               | no number is connected                                                                                               |
| `texts.read-number` | none                                                                                                               | never. It returns null while no number is connected                                                                  |

- **Sending** has the number as its one destination, of the kind `phone-number`, and the provider as
  its contact. Its `uses` names the connected number, and its price is null, because nixie doesn't
  know what the provider charges. The card shows the number and the words, and you can edit the
  words. `content` is `['body']`.
- **Connecting** widens access, takes `keySecret` as a secret input and names the provider in
  `contacts`. It asks for an API key because you can revoke that key alone, while the account's main
  token opens everything.
- **Forgetting** says `undoable: false` and erases the text's words, the messages that woke for it
  and the results that opened it. The provider's ID stays, so the poll knows the text.
- `isOffered` hides the assistant's four tools while no number is connected, also after a
  disconnect. Each also refuses then, because a conversation can still call a tool that it loaded.
  The texts are kept, and the tools come back with a number. The page is there for whoever may use
  `texts.connect`.

### Sending once

```ts
send: {
  intent: sendIntent,
  retry: { kind: 'never' },
  startBeforeMs: (_intent, times) =>
    (times.approvedAtMs ?? times.queuedAtMs) + 24 * HOUR_MS,
  waitMs: 10_000, // as in v1. What takes longer reaches the assistant later, as a late result
  attempt, // provider.sendText, for 15 seconds at most
  settlesWithinMs: 10_000,
  probe, // one match is landed, and anything else is unknown, which asks you
  foundID: (sent) => sent.providerID, // so two sends never claim one text
  record, // appends texts.sent
},
```

- A send holds the ID of the number that was connected when you or the assistant asked. When that
  number is gone, the text ends unsent, also when you connected another.
- The provider can't mark a text with nixie's own key. So the probe looks for a text to the same
  number with the same words, stamped with the second that the attempt began in or a later one,
  because the provider counts whole seconds. An earlier text of that second has a send of its own,
  and `foundID` lets no other send claim it. The probe answers `unknown` for none or several, while
  another open send has the same number and words, and always in a restored store. To know the open
  sends, the attempt writes `texts.send-began` before its request, and `record` writes
  `texts.send-ended`. The note holds only a keyed digest, so a forget of the send's action leaves it
  until the attempt has ended. The probe never answers `missing`, because nixie would then send the
  text again.
- A definite refusal by the provider ends the send with its words, as a `SendRefusedError` with
  `changed: 'nothing'`. A rate limit, a server error or silence is an unknown outcome, as in v1.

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

threads.triggers.offer({
  offers: { arrived: arrivedTrigger },
  readMatchWords, // "a text with 'garden' in it", for the lists and the cards
});

await kit.uses.triggers.fire(tx.wired, 'arrived', {
  fromMs: text.receivedAtMs, // a wait that ended before the text came doesn't hear it
  // The provider counts whole seconds, so a wait set within that second hears it, as in v1
  atMs: text.receivedAtMs + text.precisionMs - 1,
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

- `recent` holds the texts of the connected number alone, and none from a number that you
  disconnected.
- nixie compares a sender whole, in any capitals and in one Unicode form (NFC). `+15550100001` and
  `+1 555-010-0001` are therefore two senders.
- A task needs no tool to read the text that woke it, because the message holds the words.
- **The poll** is a worker that asks every `options.pollIntervalMs`. After a failure it waits a
  minute, then twice as long each time, up to an hour. The poll keeps that wait itself and hands the
  kernel its `failures`, so nixie tries a new key as soon as you connect it. A worker's `backOffMs`
  would hold the poll asleep even then. The poll uses `runsWhileHeld: 'only-a-pause'`, so it goes on
  in a pause and waits in a restored store. Its `reaches` is the provider, `coveredBy` the action
  that connected the number. New texts, their firings and the poll's place are one commit. The
  health page shows a poll that keeps failing, as it shows each worker that does, so texts has no
  check of its own.
- **For a sign-up code**, the tools' own words tell the assistant to set the wait first with a short
  window, type the code, then forget the text. When a site refuses the number, it asks you to take
  over.

### Events and tables

| Event                                   | Subject | Clear                                                                           | Sealed                  |
| --------------------------------------- | ------- | ------------------------------------------------------------------------------- | ----------------------- |
| `texts.connected`, `texts.disconnected` | number  | secret ref, action, and where the poll starts                                   | the number, the account |
| `texts.send-began`, `texts.send-ended`  | send    | the action, and a keyed digest of the number and the words                      |                         |
| `texts.arrived`                         | text    | provider's ID, time, the ID of the connected number. Empty for an imported text | sender, words           |
| `texts.sent`                            | text    | provider's ID, time                                                             | number, words           |
| `texts.polled`                          | number  | the poll's place, when it moves                                                 |                         |

The tables are `texts_number` (one row, with the poll's place), `texts_texts` (provider's ID,
direction, time, the number's ID) and `texts_open_sends` (the action and the digest). A sender is
sealed, so a list from one sender opens the texts to filter them.

The page is `/texts`, a `WebModule` that needs `texts.connect`. It has the form to connect a number,
or the connected number with buttons to replace its key and to disconnect it.

### The import from v1

- Each text that v1 kept comes in with its ID, its short ID, its sender, its words and the time that
  the provider gave it. It wakes nobody. A text you forgot stays out.
- v1's record of a text, and v1's records of who it woke, name the text they copied. So forgetting a
  text erases them too.
- v1's list of the sends it matched to a text at the provider stays out, because nixie looks for a
  sent text only while the send is open. What was sent stays in the imported history.
- The number and its key stay out, because v1 read them from the deployment's files. You connect
  them on the page, and the poll starts there, so no old text arrives twice. A text that comes after
  the move and before you connect the number never reaches nixie, so connect it soon after the move.
- [Your rules](import-from-v1.md#your-rules) are translated before the move, and the import changes
  none. For whoever translates them, `phone.send`, `phone.list`, `phone.read` and `phone.forget`
  become `texts.send`, `texts.list`, `texts.read` and `texts.forget`. Leave out an allow on a wake
  tool, because `threads.wait` waits for more than texts.

### What arrives in the middle

| Arrives                           | What happens                                                                             |
| --------------------------------- | ---------------------------------------------------------------------------------------- |
| a pause                           | A text waits, and its 24 hours go on counting. Arrivals are kept, and wake at the resume |
| a crash during a poll             | The place didn't move, so the next poll reads the same texts, and keeps each once        |
| you disconnect while a text waits | It ends unsent, and whoever asked hears why. The texts and the waits stay                |
| a wait ends while a poll is slow  | A text sent before the end still reaches it                                              |

## How it's built

The feature, the adapter for Twilio, the page, the wiring and the import of v1's texts are built.
One step is left: you try one real text each way on a number you bought.

These v1 tests are ported with their cases:

- `modules/phone/src/source`, for the poll's place, late listings and the hour;
- `modules/phone/src/store` and `modules/phone/src/tool/build-phone-tools`;
- the settlement and erasure tests in `modules/phone/src`;
- `adapters/phone-twilio/src/build-twilio-phone.test.ts`, with its mocked replies.

New tests cover the 24 hours, a second text with the same words while the first is unsettled, and a
wait with no number connected.

These journeys in `bun verify` prove it. A stand-in for the provider answers over HTTP on the same
machine, as Twilio's documentation says that Twilio does, so the adapter and the key are tried too.
The action `deliver-text` is NEW in v2:

- wait for a number, deliver a text from it, and see the wake with the code;
- deliver a text from another number, and see that it is kept and wakes nobody;
- send a text, find the number on the card, and approve it.
