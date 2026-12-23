# Mail

The assistant has a mailbox and an address of its own. nixie keeps a copy of each mail that arrives,
wakes the conversation or a task only for mail that something waits for, and sends mail under your
rules. Your own mail accounts belong to [Google](google.md).

## Behaviours

| v1                                                                                                                   | v2      | Why it differs                                                                                          |
| -------------------------------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------- |
| One mailbox, for one address, read from Fastmail or from a local host in a test build                                | Kept    |                                                                                                         |
| The deployment names the address and the token                                                                       | Changed | You connect the mailbox in the app, and the secrets service keeps the token                             |
| Without a mailbox, nixie offers no mail tools                                                                        | Kept    |                                                                                                         |
| The first poll starts at the host's position now, a lost position scans the inbox again, and nothing is stored twice | Kept    |                                                                                                         |
| Only mail delivered to the configured address counts: blind copies, list mail, and mail moved out of junk            | Kept    |                                                                                                         |
| A mail past the size limit arrives with its sender and subject only                                                  | Kept    |                                                                                                         |
| A mail joins the thread of the newest mail that its reply headers name                                               | Kept    |                                                                                                         |
| Arriving mail is silent until something waits for it                                                                 | Kept    |                                                                                                         |
| A wait matches a sender, a domain, your own addresses (`@owner`), subject text or a thread                           | Kept    |                                                                                                         |
| Setting a wake rule also returns up to 20 matching mails from the last 10 minutes                                    | Kept    |                                                                                                         |
| `mail.wake_set`, `wake_list` and `wake_cancel` set, list and cancel wake rules                                       | Changed | Every trigger is waited for in one way, so mail offers a trigger and has no tools for waiting           |
| Several mails that match in one window arrive together                                                               | Changed | Each mail is its own message, so forgetting one removes only that one. One wake still covers the window |
| `mail.list` searches the stored mail, and `mail.read` opens one in parts and marks it read                           | Kept    |                                                                                                         |
| HTML is turned into text in a sandbox that reaches nothing, with the plain part as a fallback                        | Kept    |                                                                                                         |
| Links read as link IDs, and attachments are saved by number                                                          | Kept    |                                                                                                         |
| A send goes to up to 20 addresses with up to 10 files. The rules see every address                                   | Kept    |                                                                                                         |
| A reply goes to the sender, in the same thread                                                                       | Kept    |                                                                                                         |
| You can edit the subject and the text on the card, and the assistant hears what changed                              | Kept    |                                                                                                         |
| A reply to a sent mail wakes whoever sent it, for 7 days unless the call says otherwise                              | Kept    |                                                                                                         |
| After an unknown outcome, nixie looks for the mail by its Message-ID, and asks you when it finds none                | Kept    |                                                                                                         |
| An action can have a deadline, after which it never starts. Mail sets none                                           | Changed | An approved mail that waited out a long fault must not leave days late                                  |

## In code

```ts
// Asked by the assistant in the conversation
await nixie.mail.send({ to: ['sam@example.org'], subject: 'Saturday', text: 'Is 10 still fine?' });
// → { mail: 'mai_4k2p', thread: 'mth_8s1d', repliesWakeUntil: '2026-03-09T10:15:00Z' }

// A task that starts when a mail comes
await nixie.tasks.create({
  name: 'Garden order',
  when: { on: 'mail.arrived', match: { from: ['@seeds.example'] } },
  // …
});
```

```ts
// The port, whose adapters are Fastmail and a local host for tests
interface MailHost {
  readonly begin: (out: Outside) => Promise<HostCursor>;
  readonly readChanges: (out: Outside, cursor: HostCursor) => Promise<HostChanges>;
  readonly send: (out: Outside, mail: OutgoingMail) => Promise<{ readonly hostID: string }>;
  readonly findSent: (
    out: Outside,
    messageID: string,
  ) => Promise<{ readonly hostID: string } | null>;
  readonly watch?: (out: Outside) => AsyncIterable<void>; // the host's hint that mail came
}

// The only way out a feature gets: a fetch that takes a sealed secret, held to the places the rules saw
type Outside = Pick<AttemptContext, 'network' | 'signal'>; // NEW network

interface MailOptions {
  readonly host: MailHost;
  readonly readUserAddresses: WiredReadPort<[], readonly string[]>; // what @owner means
  readonly tagLinks: WiredPort<[text: string], string>; // link IDs that web fetch opens
  readonly staleAfterMs: number; // 24 hours in the standard distribution
}

const OFFERS = {
  arrived: {
    description: "A mail comes to your own mailbox. The From address doesn't prove who sent it.",
    match: z.strictObject({
      from: z.array(z.string()).optional(), // an address, a domain such as @shop.example, or @owner
      subject: z.string().optional(),
      thread: field.id('mail.thread').optional(),
      answers: field.id('mail.mail').optional(), // replies to this sent mail
    }),
    whileRunning: 'count',
    message: arrived, // sender and subject as outside text, and the mail's ID
  },
} as const;

const kit = defineFeature<MailTables>()({
  name: 'mail',
  subjects: {
    mail: { shortIDPrefix: 'mai' },
    thread: { shortIDPrefix: 'mth' },
    mailbox: { shortIDPrefix: 'mbx' },
  },
  migrations: MAIL_MIGRATIONS,
  uses: {
    account: secrets.use({ type: 'account', sites: HOST_SITES }),
    messages: threads.messages.use({ arrived }),
    triggers: threads.triggers.offer<MailScope, typeof OFFERS>({
      offers: OFFERS,
      readRecent: (tx, asked) => readRecentMatches(tx, asked), // NEW
    }),
    files: files.use(),
    html: sandboxes.use({ name: 'html', image: HTML_IMAGE, limits: HTML_LIMITS }),
  },
});
```

Sending, which a reply shares:

```ts
'mail.send': kit.operation({
  description: 'Sends a new mail from your own address. To answer a mail, use mail.reply. A reply wakes you.',
  input: z.strictObject({
    to: z.array(address).min(1).max(20),
    subject: z.string().min(1).max(998),
    text: z.string().min(1).max(100_000),
    files: z.array(field.file()).max(10).optional(),
    replyWake: duration.or(z.literal('off')).optional(),
  }),
  content: ['subject', 'text', 'files'],
  isOffered: (tx) => readIsConnected(tx), // NEW
  impact: (input, tx) => ({
    changesData: true,
    undoable: false,
    widensAccess: false,
    destinations: input.to.map((id) => ({ kind: 'address', id })),
    effects: ['mail.send'],
  }),
  describe: (input) => ({
    sentence: `Send mail to ${input.to.join(', ')}`,
    fields: [
      { label: 'Subject', value: input.subject, edit: { kind: 'text', path: ['subject'] } },
      { label: 'Text', value: input.text, edit: { kind: 'text', path: ['text'] } },
      ...toFileFields(input.files),
    ],
    approveLabel: 'Send',
  }),
  apply: async (tx, input) => {
    const sent = tx.newSubject('mail.mail'); // the Message-ID comes from it, so a fast reply always matches

    await tx.append({ kind: 'mail.queued', subject: sent, payload: input });

    const wait = await kit.uses.triggers.setForAsker(tx.wired, { // NEW
      key: `reply/${sent.id}`,
      name: 'arrived',
      match: { answers: sent.id },
      cause: tx.action.cause,
      untilMs: tx.nowMs + readReplyWakeMs(input),
      copies: [sent],
    });

    return tx.send({ mailID: sent.id, repliesWake: wait.kind === 'set' });
  },
  send: {
    intent: sendIntent,
    retry: { kind: 'never' },
    staleAfterMs: options.staleAfterMs, // NEW
    attempt: (intent, context) => sendMail(host, intent, context),
    probe: (intent, context) => findMail(host, intent, context),
    settlesWithinMs: 60_000,
    record: (tx, intent, outcome) => writeOutcome(tx, intent, outcome), // a failed mail stops its wait
  },
}),
```

Polling is a worker, because nobody asks for it:

```ts
kit.worker({
  name: 'poll',
  everyMs: 30_000,
  reaches: (tx) => readHostPlace(tx), // NEW
  work: async (context) => {
    const found = await host.readChanges(context, await context.read(readCursor)); // NEW context.network

    // Stores each new mail, fires mail.arrived for it and moves the cursor, in one commit
    await context.write((tx) => writeArrivals(tx, found));
  },
});
```

- **Other operations:** `mail.connect` and `mail.disconnect`, which only you can call; `mail.reply`;
  `mail.list`; `mail.read`; `mail.save-attachment`; and `mail.forget`.
- **Events:** `mail.connected`, `mail.received`, `mail.queued`, `mail.sent`, `mail.failed`,
  `mail.read` and `mail.cursor-moved`. The words of a mail are in the sealed payload. Attachment
  bytes are files that copy the mail, so forgetting it erases them.
- **Tables:** `mail_mails` (direction, thread, host ID, digest of the Message-ID, time, whether it
  was read) and `mail_cursor`.
- **Prompt words:** the `mail.arrived` message says who wrote, the subject and the mail's ID, inside
  the fence for outside text. The body comes only from `mail.read`.

## Needs from the core

- **Kernel, sends:** an end time for a send, and a way out that only an attempt gets.
- **Kernel, workers:** a poll that the rules know about and that writes nothing to the log when it
  finds nothing.
- **Kernel, questions:** the asker is told each field that you changed on a card. The feature does
  nothing for it.
- **Kernel, operations:** an operation that isn't offered until the mailbox is connected.
- **Threads:** a wait set for whoever asked, by a feature that runs no threads and doesn't know who
  asked.
- **Threads:** a new wait that also gives the matches from just before it.
- **Conversation:** it waits for triggers as a task does, so a mail can wake it.
- **Secrets:** a token that you paste, placed only at the mail host.
- **Search:** nothing new. Its declarations cover subject, sender and text.

## Open choices

- **How long does an approved mail stay worth sending?** 24 hours after it was approved. Then nixie
  drops it and tells whoever asked.
