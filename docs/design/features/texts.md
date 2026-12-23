# Texts

The assistant has a phone number of its own. It texts people from that number, reads what comes in,
and can wait for a text, such as a sign-up code. nixie polls the phone provider, so it needs no
address that the internet can reach. A received text is outside content: the assistant reads it, and
never takes it as the user's words.

## Behaviours

| What v1 does                                                                                                                                    | v2      | Reason                                                                             |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------- |
| Sends one text of 1 to 640 characters to one E.164 number, and refuses bad input before asking                                                  | Kept    |                                                                                    |
| Shows the number as the send's destination, so a rule can allow one number with any words                                                       | Kept    |                                                                                    |
| Returns the sent text's ID when it finishes in a few seconds, and the action's ID otherwise                                                     | Kept    |                                                                                    |
| After an unknown send, looks for one unclaimed match with the same number and words, sent since the attempt began, with no twin send still open | Kept    |                                                                                    |
| Asks the user when the lookup settles nothing, and never sends again alone                                                                      | Kept    |                                                                                    |
| Fails a send that starts after its deadline                                                                                                     | Kept    |                                                                                    |
| Polls every 20 seconds and backs off from 1 minute to 1 hour while the provider fails                                                           | Kept    |                                                                                    |
| Starts at the first poll with no old texts, then looks back up to a day for late ones                                                           | Kept    |                                                                                    |
| Stores every text, and wakes nobody unless something waits for it                                                                               | Kept    |                                                                                    |
| Offers only texts up to an hour old after an outage, and stores the rest                                                                        | Kept    |                                                                                    |
| Wakes the conversation or a task on a sender, a phrase, or both, ignoring case                                                                  | Kept    |                                                                                    |
| Matches a text set in the same second as the wait, because the provider's clock is that coarse                                                  | Kept    |                                                                                    |
| Returns the last 10 minutes of matching texts when a wait is set                                                                                | Kept    |                                                                                    |
| Lists and cancels wake rules with phone tools                                                                                                   | Changed | Each waiter lists and stops its own waits, whatever the trigger                    |
| Holds matched texts in a window, then wakes once                                                                                                | Kept    |                                                                                    |
| Forgets a text with every wake and copy, and never reads it back in from the provider                                                           | Kept    |                                                                                    |
| Keeps the sender out of clear storage                                                                                                           | Kept    |                                                                                    |
| Reads the number and the account from deployment files                                                                                          | Changed | The user connects the number in the app, and the token goes to the secrets service |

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
await act('texts.connect', { number: '+61411111111', account: 'AC…', token });
await act('texts.disconnect', {});
```

`from` and `body` are `field.outsideText()`, so the model reads them as outside text. `content` on
`texts.send` is `['body']`. `texts.connect` lists `token` under `secret.input` and widens access.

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
      staleAfterMs: 60 * 60 * 1000, // NEW a late text is worse than none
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

- A send that waits for approval through a pause ends as failed once `staleAfterMs` has passed.
- A disconnect removes the token, stops the poll and keeps the texts.
- When a poll fails, its place stays where it was, so the next one reads what was missed.

The assistant's tool descriptions carry v1's advice for a sign-up: give the site this number, set
the wait first, then type the code that arrives.

## What it needs from the core

- **Kernel, sends:** a contact list apart from `destinations`. The user approves a phone number, and
  the request goes to the provider's site.
- **Kernel, sends:** a fetch on the attempt and the probe that reaches only the named contacts.
- **Kernel, sends:** a time after which a send no longer starts.
- **Kernel, workers:** a poll that names its contacts and leaves no action for each round, because
  this one runs 4,320 times a day.
- **Threads, triggers:** the texts that a new wait just missed, returned to whoever set it.
- **Conversation:** a wait of its own, as a task has, so a text can wake the conversation.

## Open choices

- How late may a text go out? The sketch uses 1 hour after it was asked for or approved.
