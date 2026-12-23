# Texts

The assistant has a phone number of its own. It texts people from that number, reads what comes in,
and can wait for a text, such as a sign-up code. nixie polls the phone provider, so it needs no
address that the internet can reach. A received text is outside content: the assistant reads it, and
never takes it as the user's words.

## Behaviours

| What v1 does                                                                                                                                    | v2      | Reason                                                                                                               |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------- |
| Sends one text of 1 to 640 characters to one E.164 number, and refuses bad input before asking                                                  | Kept    |                                                                                                                      |
| Shows the number as the send's destination, so a rule can allow one number with any words                                                       | Kept    |                                                                                                                      |
| Returns the sent text's ID when it finishes in a few seconds, and the action's ID otherwise                                                     | Kept    |                                                                                                                      |
| After an unknown send, looks for one unclaimed match with the same number and words, sent since the attempt began, with no twin send still open | Kept    |                                                                                                                      |
| Asks the user when the lookup settles nothing, and never sends again alone                                                                      | Kept    |                                                                                                                      |
| Sends an approved text however long a pause held it, and lets an unanswered card lapse after 14 days                                            | Kept    |                                                                                                                      |
| Polls every 20 seconds and backs off from 1 minute to 1 hour while the provider fails                                                           | Kept    |                                                                                                                      |
| Starts at the first poll with no old texts, then looks back up to a day for late ones                                                           | Kept    |                                                                                                                      |
| Stores every text, and wakes nobody unless something waits for it                                                                               | Kept    |                                                                                                                      |
| Offers only texts up to an hour old after an outage, and stores the rest                                                                        | Kept    |                                                                                                                      |
| Wakes the conversation or a task on a sender, a phrase, or both, ignoring case                                                                  | Kept    |                                                                                                                      |
| Matches a text sent in the same second as the wait was set, because the provider's clock is that coarse                                         | Kept    |                                                                                                                      |
| Returns the last 10 minutes of matching texts when a wait is set                                                                                | Kept    |                                                                                                                      |
| Lets the conversation set, list and cancel a wait for a task as well as its own                                                                 | Changed | Each waiter sets, lists and stops its own waits, whatever the trigger, so the conversation messages the task instead |
| Wakes at once on the first match, then at most once in each window, 15 minutes by default                                                       | Changed | Each text comes as its own message, and one inside the window can be read before it wakes anyone                     |
| Forgets a text with every wake and copy, and never reads it back in from the provider                                                           | Kept    |                                                                                                                      |
| Keeps the sender out of clear storage                                                                                                           | Kept    |                                                                                                                      |
| Reads the number and the account from deployment files                                                                                          | Changed | The user connects the number in the app, and the token goes to the secrets service                                   |
| Replaces a wait with the same match in place, and keeps when it started                                                                         | Kept    |                                                                                                                      |
| Lists 1 to 50 texts, 20 by default, and pages back from a given text                                                                            | Kept    |                                                                                                                      |
| Gives the provider's own reason when it refuses a text, and treats a rate limit as an unknown outcome                                           | Kept    |                                                                                                                      |

## The feature in code

```ts
// What the assistant calls
await act('texts.send', { to: '+61400000000', body: 'Running 10 minutes late' });
// → { kind: 'done', value: { textID: 'txt_4k2p' } }
await act('texts.list', { from: '+61400000000', limit: 20 });
// → { number, texts: [{ textID, from, body, atMs }], next }
await act('texts.read', { textID });
await act('texts.forget', { textID });

// What the user calls
await act('texts.connect', { number: '+61411111111', account: 'AC…', keyID: 'SK…', keySecret });
await act('texts.disconnect', {});
```

`from` and `body` are `field.outsideText()`, so the model reads them as outside text. `content` on
`texts.send` is `['body']`. `texts.connect` lists `keySecret` under `secret.input` and widens
access. An API key can be revoked alone, where the account's main token opens everything.

```ts
const provider = { kind: 'site', id: 'https://api.twilio.com' };

export function createTexts(options: { readonly provider: TextProvider }) {
  const kit = defineFeature<TextsTables>()({
    name: 'texts',
    subjects: { text: { shortIDPrefix: 'txt' }, number: { shortIDPrefix: 'num' } },
    migrations: TEXT_MIGRATIONS,
    uses: {
      messages: threads.messages.use({ arrived: textArrived }),
      arrivals: threads.triggers.offer<TextsScope, typeof TEXT_TRIGGERS>({
        offers: TEXT_TRIGGERS,
        readRecent,
      }), // NEW readRecent
      token: secrets.use({ type: 'provider-token' }),
    },
  });

  const send = kit.operation({
    // …description, input, output, describe
    impact: (input) => ({
      changesData: true,
      undoable: false,
      destinations: [{ kind: 'phone-number', id: input.to }],
      contacts: [provider], // NEW where the request goes, beside who it reaches
      widensAccess: false,
    }),
    apply: (tx, input) => tx.send(input),
    send: {
      intent: sendIntent,
      retry: { kind: 'never' },
      waitMs: 5000,
      attempt: (intent, context) =>
        options.provider.sendText(intent, context.network, context.signal), // NEW reaches only contacts
      probe: (intent, context) => findSentText(intent, context),
      record: writeSentText,
    },
  });

  const poll = kit.worker({
    name: 'poll',
    everyMs: 20_000,
    backOffMs: 60_000,
    reaches: () => [provider], // NEW a worker names the places it reads
    work: async (context) => {
      const page = await options.provider.listTexts(context.network); // NEW
      await context.write((tx) => writeArrivals(tx, kit.uses.arrivals, page));
    },
  });
}
```

The probe answers `landed` for one unclaimed match. It answers `unknown`, and never `missing`, for
anything else, because `missing` makes the kernel send again without asking. It reads the feature's
other open sends after the lookup returns, so a twin that began meanwhile can't lend it a match.

```ts
export const TEXT_TRIGGERS = {
  arrived: {
    description:
      'A text arrives on your own number. Anyone can use any sender name, so it proves nothing.',
    match: z.strictObject({
      from: z.array(z.string().min(1)).min(1).optional(),
      body: z.string().min(1).optional(),
    }),
    whileRunning: 'count',
    message: textArrived,
  },
};

await kit.uses.arrivals.fire(tx.wired, 'arrived', {
  atMs: text.receivedAtMs + text.precisionMs, // the latest moment it can have come
  isMatch: (match) => isTextMatch(match, text),
  message: {
    key: text.providerID,
    value: { textID },
    copies: [{ type: 'texts.text', id: textID }],
  },
});
```

Setting a wait also shows what it would have matched just before, so an early code is not lost:

```ts
// up to 20 texts from the last 10 minutes, in the answer to whoever set the wait
const readRecent = (tx, asked) => readRecentTexts(tx, asked.match);
```

The feature keeps these events, and its tables come from them:

| Event             | Clear                                            | Sealed                     |
| ----------------- | ------------------------------------------------ | -------------------------- |
| `texts.connected` | the place the poll starts                        | the number and the account |
| `texts.arrived`   | provider ID, time                                | sender, words              |
| `texts.polled`    | the poll's new place, written only when it moves |                            |
| `texts.sent`      | provider ID, time                                | number, words              |

A forget erases the sealed half and keeps the provider ID, so the next poll skips the text.

- The poll goes on through a pause. A text that arrives in one wakes its waiter at the resume.
- A text that arrived before a wait ended reaches it, even when a slow poll reads it afterwards.
- A disconnect removes the token, stops the poll and keeps the texts.
- When a poll fails, its place stays where it was, so the next one reads what was missed.

The assistant's tool descriptions carry v1's advice for a sign-up: give the site this number, set
the wait first with a short window, type the code that arrives, then forget it. When a site refuses
the number, ask the user to take over.

## What it needs from the core

- **Kernel, sends:** a contact list apart from `destinations`. The user approves a phone number, and
  the request goes to the provider's site.
- **Kernel, sends:** a fetch on the attempt and the probe that reaches only the named contacts.
- **Kernel, workers:** a back-off that doubles from a first wait to a longest one.
- **Threads, triggers:** a firing found late still reaches a wait that was open when it happened.
- **Kernel, sends:** a probe claims the text it found as its answer is recorded, so two alike sends
  never both take it.
- **Kernel, workers:** a poll that names its contacts and leaves no action for each round, because
  this one runs 4,320 times a day.
- **Threads, triggers:** the texts that a new wait just missed, returned to whoever set it.
- **Conversation:** a wait of its own, as a task has, so a text can wake the conversation.

## Open choices

- Should a text that a pause held for hours still go out? The sketch sends it, as v1 does.
