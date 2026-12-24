# Texts

The assistant has a phone number of its own. It texts people from that number, reads what comes in,
and can wait for a text, such as a sign-up code. nixie polls the phone provider, so it needs no
address that the internet can reach. A received text is outside content: the assistant reads it, and
never takes it as your words.

## Behaviours

| What v1 does                                                                                                                                    | v2      | Reason                                                                                                                           |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Sends one text of 1 to 640 characters to one E.164 number, and refuses bad input before asking                                                  | Kept    |                                                                                                                                  |
| Shows the number as the send's destination, so a rule can allow one number with any words                                                       | Kept    |                                                                                                                                  |
| Returns the sent text's ID when it finishes in a few seconds, and the action's ID otherwise                                                     | Kept    |                                                                                                                                  |
| After an unknown send, looks for one unclaimed match with the same number and words, sent since the attempt began, with no twin send still open | Kept    |                                                                                                                                  |
| Asks you when the lookup settles nothing, and never sends again alone                                                                           | Kept    |                                                                                                                                  |
| Sends an approved text however long a pause held it, and lets an unanswered card lapse after 3 days                                             | Changed | nixie drops a text that hasn't gone within 24 hours of your yes, because a late one misleads. The card still lapses after 3 days |
| Polls every 20 seconds and backs off from 1 minute to 1 hour while the provider fails                                                           | Kept    |                                                                                                                                  |
| Starts at the first poll with no old texts, then looks back up to a day for late ones                                                           | Kept    |                                                                                                                                  |
| Stores every text, and wakes nobody unless something waits for it                                                                               | Kept    |                                                                                                                                  |
| Offers only texts up to an hour old after an outage, and stores the rest                                                                        | Kept    |                                                                                                                                  |
| Wakes the conversation or a task on a sender, a phrase, or both, ignoring case                                                                  | Kept    |                                                                                                                                  |
| Matches a text sent in the same second as the wait was set, because the provider's clock is that coarse                                         | Kept    |                                                                                                                                  |
| Returns the last 10 minutes of matching texts when a wait is set                                                                                | Kept    |                                                                                                                                  |
| Lets the conversation set, list and cancel a wait for a task as well as its own                                                                 | Kept    |                                                                                                                                  |
| Wakes at once on the first match, then at most once in each window, 15 minutes by default                                                       | Changed | Each text arrives as its own message at once and can be read. The window holds only the wake                                     |
| Forgets a text with every wake and copy, and never reads it back in from the provider                                                           | Kept    |                                                                                                                                  |
| Keeps the sender out of clear storage                                                                                                           | Kept    |                                                                                                                                  |
| Reads the number and the account from deployment files                                                                                          | Changed | The user connects the number in the app, and the token goes to the secrets service                                               |
| Replaces a wait with the same match in place, and keeps when it started                                                                         | Kept    |                                                                                                                                  |
| Lists 1 to 50 texts, 20 by default, and pages back from a given text                                                                            | Kept    |                                                                                                                                  |
| Gives the provider's own reason when it refuses a text, and treats a rate limit as an unknown outcome                                           | Kept    |                                                                                                                                  |

## The feature in code

```ts
// What the assistant calls
await act('texts.send', { to: '+15550100001', body: 'Running 10 minutes late' });
// → { kind: 'done', value: { textID: 'txt_4k2p' } }
await act('texts.list', { from: '+15550100001', limit: 20 });
// → { number, texts: [{ textID, from, body, atMs }], next }
await act('texts.read', { textID });
await act('texts.forget', { textID });
await act('threads.wait', {
  when: { on: 'texts.arrived', match: { body: 'garden' } },
  until,
  windowMinutes: 1,
});
// → { triggerID, isNew: true, recent: [{ atMs, text }] }

// What you call
await act('texts.connect', { number: '+15550100002', account: 'AC…', keyID: 'SK…', keySecret });
await act('texts.disconnect', {});
```

`from` and `body` are `field.outsideText()`, so the model reads them as outside text. `content` on
`texts.send` is `['body']`. `texts.connect` lists `keySecret` under `secret.input`, names the
provider in `contacts` and widens access. An API key can be revoked alone, where the account's main
token opens everything.

```ts
const PROVIDER = 'https://api.twilio.com';

interface TextsOptions {
  provider: TextProvider;
  sendWithinMs: number; // 24 hours
}

export function createTexts(options: TextsOptions) {
  const kit = defineFeature<TextsTables>()({
    name: 'texts',
    subjects: { text: { shortIDPrefix: 'txt' }, number: { shortIDPrefix: 'num' } },
    migrations: TEXT_MIGRATIONS,
    uses: {
      messages: threads.messages.use({ arrived: textArrived }),
      arrivals: threads.triggers.offer<TextsScope, typeof TEXT_TRIGGERS>({
        offers: TEXT_TRIGGERS,
        checkWait: refuseWithNoNumber,
        readRecent: readRecentTexts, // → [{ atMs, name: 'arrived', value: { textID }, copies }]
      }),
      token: secrets.use({ type: 'provider-token' }),
    },
  });

  const send = kit.operation({
    // …description, input, output, describe
    impact: (input) => ({
      changesData: true,
      undoable: false,
      destinations: [{ kind: 'phone-number', id: input.to }], // who the card and the rules name
      contacts: [PROVIDER], // where the request goes
      widensAccess: false,
    }),
    apply: (tx, input) => tx.send(input),
    send: {
      intent: sendIntent,
      retry: { kind: 'never' },
      startBeforeMs: (_intent, times) =>
        (times.approvedAtMs ?? times.queuedAtMs) + options.sendWithinMs,
      waitMs: 5000,
      attempt: (intent, context) => options.provider.sendText(intent, context),
      probe: (intent, context) => findSentText(intent, context),
      foundID: (sent) => sent.providerID,
      record: writeSentText,
    },
  });

  const poll = kit.worker({
    name: 'poll',
    everyMs: 20_000,
    backOffMs: { first: 60_000, longest: 3_600_000 },
    runsWhileHeld: true,
    reaches: (tx) => readNumberPlace(tx), // → [{ origin: PROVIDER, coveredBy: connectedBy }]
    work: async (context) => {
      const page = await options.provider.listTexts(context, await context.read(readPlace));
      await context.write((tx) => writeArrivals(tx, kit.uses.arrivals, page));
    },
  });
}
```

The probe answers `landed` for one match and `unknown` for anything else. It never answers
`missing`, because a text that isn't listed may still have gone, and `missing` sends again. It
answers `unknown` while another open send could match. `foundID` stops two sends from taking one
text. After a restore it always answers `unknown`, because the copy doesn't know which texts later
sends took.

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
  fromMs: text.sentAtMs, // the provider's time is whole seconds
  atMs: text.sentAtMs + 999,
  isMatch: (match) => isTextMatch(match, text),
  message: {
    key: text.providerID,
    value: { textID },
    copies: [{ type: 'texts.text', id: textID }],
  },
});
```

The feature keeps these events, and its tables come from them:

| Event             | Clear                                            | Sealed                     |
| ----------------- | ------------------------------------------------ | -------------------------- |
| `texts.connected` | the place the poll starts                        | the number and the account |
| `texts.arrived`   | provider ID, time                                | sender, words              |
| `texts.polled`    | the poll's new place, written only when it moves |                            |
| `texts.sent`      | provider ID, time                                | number, words              |

- A forget erases the sealed half and keeps the provider ID, so the next poll skips the text. The
  message it woke and the results that listed it go too.
- The poll goes on through a pause. A text that arrives in one wakes its waiter at the resume.
- When the provider names a time to wait, the round throws an error that carries it as
  `retryAfterMs`, and nixie waits at least that long.
- While the feature is left out of a release, its queued sends wait at the step they are at.
- `texts.readOwnPlaces` gives nixie's number to the [places feature](places.md).
- A text sent before a wait ended reaches it, even when a slow poll reads it afterwards. A text over
  an hour old when it is read is stored and fires nothing.
- The arrivals and the poll's place are one commit. A crash or a failed poll leaves the place where
  it was, so the next poll reads what was missed and nothing twice.
- A silent provider ends a send's attempt at a minute. The probe looks a minute later, and nixie
  asks you when it settles nothing.
- When `sendWithinMs` has passed since your yes, during a pause too, nixie starts no attempt. It
  drops the text and tells whoever asked.
- A disconnect removes the token, stops the poll and keeps the texts and the waits.

The assistant's tool descriptions carry the advice for a sign-up: give the site this number, set the
wait first with a short window, type the code that arrives, then forget it. When a site refuses the
number, ask the user to take over.

## Core designs it uses

- [Sends](../core/sends.md): the end time, the attempt, the probe and `foundID`.
- [Outside access](../core/outside-access.md): `contacts` apart from the phone number.
- [Background network](../core/background-network.md): the poll, its back-off and `coveredBy`.
- [Threads and triggers](../core/threads-and-triggers.md): `threads.wait`, late news and
  `readRecent`.
- [Rules](../core/rules.md): the time a card waits, and a rule on one number.
- [Secrets](../core/secrets.md): the provider's key.
