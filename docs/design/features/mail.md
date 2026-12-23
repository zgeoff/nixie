# Mail

The assistant has a mailbox and an address of its own. nixie keeps a copy of each mail that arrives,
wakes the conversation or a task only for mail that something waits for, and sends mail under your
rules. Your own mail accounts belong to [Google](google.md).

## Behaviours

| v1                                                                                                                                                        | v2      | Why it differs                                                                                                             |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------- |
| One mailbox, for one address, read from Fastmail or from a local host in a test build                                                                     | Kept    |                                                                                                                            |
| The deployment names the address and the token                                                                                                            | Changed | You connect the mailbox in the app. Only the secrets service holds a token, so a setting can't                             |
| Without a mailbox, nixie offers no mail tools                                                                                                             | Kept    |                                                                                                                            |
| The first poll starts at the host's position now, a lost position scans the inbox again, and nothing is stored twice                                      | Kept    |                                                                                                                            |
| The poll goes on while nixie is paused, so asking for new mail finds it                                                                                   | Kept    |                                                                                                                            |
| After a failed read the poll waits a minute, doubles that up to an hour, honours the host's own retry time, and reports itself unhealthy after 3 failures | Kept    |                                                                                                                            |
| The deployment can set how often it polls, the least time between wakes (15 minutes) and how long a sent mail waits for replies (7 days)                  | Kept    | They are options                                                                                                           |
| Only mail delivered to the configured address counts: blind copies, list mail, and mail moved out of junk                                                 | Kept    |                                                                                                                            |
| A mail past the size limit arrives with its sender and subject only. nixie keeps the first 25 MiB of a mail's attachments                                 | Kept    |                                                                                                                            |
| A mail joins the thread of the newest mail that its reply headers name                                                                                    | Kept    |                                                                                                                            |
| Arriving mail is silent until something waits for it                                                                                                      | Kept    |                                                                                                                            |
| A wait matches a sender, a domain, your own addresses (`@owner`), subject text or a thread                                                                | Kept    |                                                                                                                            |
| In a rule, `@assistant` means the mailbox address, and `@owner` your own addresses                                                                        | Kept    |                                                                                                                            |
| Setting a wake rule also returns up to 20 matching mails from the last 10 minutes                                                                         | Kept    |                                                                                                                            |
| `mail.wake_set`, `wake_list` and `wake_cancel` set, list and cancel wake rules. A caller can wake another task, and cancel any rule                       | Changed | Every trigger is waited for in one way, so mail has no tools for waiting, and each waiter sets and ends its own            |
| The first match wakes at once. Later ones stay unseen until the window ends, then arrive together                                                         | Changed | Each mail is its own message, delivered at once, so forgetting one removes only that one. One wake still covers the window |
| `mail.list` searches the stored mail, and `mail.read` opens one in parts and marks it read. It shows 50 addresses and 50 attachments, with totals         | Kept    |                                                                                                                            |
| HTML is turned into text in a sandbox that reaches nothing, with the plain part as a fallback. A mail with neither gives an error and stays unread        | Kept    |                                                                                                                            |
| Links read as link IDs, and attachments are saved by number                                                                                               | Kept    |                                                                                                                            |
| A send goes to up to 20 addresses with up to 10 files of 25 MiB in all, each from the caller's own thread. The rules see every address                    | Kept    |                                                                                                                            |
| A reply goes to the sender, in the same thread. A reply to a mail the assistant sent goes to its first recipient                                          | Kept    |                                                                                                                            |
| Forgetting the original, or an attached file, stops a reply that has not gone. One that did go is still recorded                                          | Kept    |                                                                                                                            |
| Mail from this mailbox can't be edited on its card. Only a Gmail card can                                                                                 | Changed | You can edit any card's marked fields, and the assistant hears what changed                                                |
| Any mail in the thread of a sent mail wakes whoever sent it, for 7 days from the first attempt, unless the call says otherwise or turns it off            | Kept    |                                                                                                                            |
| After an unknown outcome, nixie looks for the mail by its Message-ID, and asks you when it finds none                                                     | Kept    | The probe answers `unknown`, never `missing`, which would send it again                                                    |
| With the mailbox gone from the settings, queued sends and held matches stay, and go on once it returns                                                    | Kept    | `mail.disconnect` keeps both                                                                                               |
| An action can have a deadline, after which it never starts. Mail sets none                                                                                | Changed | An approved mail that waited out a long fault must not leave days late                                                     |

## In code

```ts
// Asked by the assistant in the conversation
await nixie.act('mail.send', {
  to: ['sam@example.org'],
  subject: 'Saturday',
  text: 'Is 10 still fine?',
});
// → { mail: 'mai_4k2p', thread: 'mth_8s1d', repliesWakeUntil: '2026-03-09T10:15:00Z' }

// A task that starts when a mail comes
await nixie.act('tasks.create', {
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
  readonly pollEveryMs: number; // 30 seconds in the standard distribution
  readonly wakeWindowMs: number; // 15 minutes
  readonly replyWakeMs: number; // 7 days
  readonly staleAfterMs: number; // 24 hours
}

const OFFERS = {
  arrived: {
    description: "A mail comes to your own mailbox. The From address doesn't prove who sent it.",
    match: z.strictObject({
      from: z.array(z.string()).optional(), // an address, a domain such as @shop.example, or @owner
      subject: z.string().optional(),
      thread: field.id('mail.thread').optional(),
      answers: field.id('mail.mail').optional(), // any later mail in this sent mail's thread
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
    html: sandboxes.disposable({ name: 'html', image: HTML_IMAGE, limits: HTML_LIMITS }),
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
    replyWake: waitTime.or(z.literal('off')).optional(), // the feature's own schema: 30m, 7d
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

    const wait =
      input.replyWake === 'off'
        ? null
        : await kit.uses.triggers.setForAsker(tx.wired, { // NEW
            key: `reply/${sent.id}`,
            name: 'arrived',
            match: { answers: sent.id },
            cause: tx.action.cause,
            copies: [sent], // the first attempt sets its end, so a send that waited loses no days
          });

    return tx.send({ mailID: sent.id, repliesWake: wait?.kind === 'set' });
  },
  send: {
    intent: sendIntent,
    retry: { kind: 'never' },
    staleAfterMs: options.staleAfterMs, // NEW
    attempt: (intent, context) => sendMail(host, intent, context),
    probe: (intent, context) => findMail(host, intent, context), // finding none is `unknown`
    settlesWithinMs: 60_000,
    record: (tx, intent, outcome) => writeOutcome(tx, intent, outcome), // a failed mail stops its wait
  },
}),
```

Polling is a worker, because nobody asks for it:

```ts
kit.worker({
  name: 'poll',
  everyMs: options.pollEveryMs,
  backOffMs: { first: 60_000, longest: 3_600_000 }, // NEW doubling, or the host's own retry time
  runsWhileHeld: true, // it brings in mail and wakes nobody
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
- **Port for the distribution:** `readMailboxAddress`, which the rules take for `@assistant`.
- **Prompt words:** the `mail.arrived` message says who wrote, the subject and the mail's ID, inside
  the fence for outside text. The body comes only from `mail.read`.

## Needs from the core

- **Kernel, sends:** an end time for a send, and a way out that only an attempt gets.
- **Kernel, workers:** a poll that the rules know about and that writes nothing to the log when it
  finds nothing. It goes on during a pause, and backs off by doubling.
- **Kernel, questions:** the asker is told each field that you changed on a card. The feature does
  nothing for it.
- **Kernel, operations:** an operation that isn't offered until the mailbox is connected.
- **Threads:** a wait set for whoever asked, by a feature that runs no threads and doesn't know who
  asked.
- **Threads:** a wait whose end can be set later, when the first attempt starts.
- **Threads:** a new wait that also gives the matches from just before it.
- **Conversation:** it waits for triggers as a task does, so a mail can wake it.
- **Secrets:** a token that you paste, placed only at the mail host.
- **Search:** nothing new. Its declarations cover subject, sender and text.

## Open choices

- **How long does an approved mail stay worth sending?** 24 hours after it was approved. Then nixie
  drops it and tells whoever asked.
