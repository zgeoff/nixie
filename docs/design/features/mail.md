# Mail

The assistant has a mailbox and an address of its own. nixie keeps a copy of each mail that arrives,
wakes the conversation or a task only for mail that something waits for, and sends mail under your
rules. Your own mail accounts belong to [Google](google.md).

## Behaviours

| v1                                                                                                                                                        | v2      | Why it differs                                                                                                                             |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| One mailbox, for one address, read from Fastmail or from a local host in a test build                                                                     | Kept    |                                                                                                                                            |
| The token goes to Fastmail's three fixed origins, and to any host under `.api.fastmail.com` that Fastmail reports                                         | Changed | The rules judge a reported origin before nixie contacts it                                                                                 |
| The deployment names the address and the token                                                                                                            | Changed | You connect the mailbox in the app. Only the secrets service holds a token, so a setting can't                                             |
| Without a mailbox, nixie offers no mail tools                                                                                                             | Kept    |                                                                                                                                            |
| The first poll starts at the host's position now, a lost position scans the inbox again, and nothing is stored twice                                      | Kept    |                                                                                                                                            |
| The poll goes on while nixie is paused, so asking for new mail finds it                                                                                   | Kept    |                                                                                                                                            |
| After a failed read the poll waits a minute, doubles that up to an hour, honours the host's own retry time, and reports itself unhealthy after 3 failures | Kept    |                                                                                                                                            |
| The deployment can set how often it polls, the least time between wakes (15 minutes) and how long a sent mail waits for replies (7 days)                  | Kept    | They are options                                                                                                                           |
| Only mail delivered to the configured address counts: blind copies, list mail, and mail moved out of junk                                                 | Kept    |                                                                                                                                            |
| A mail past the size limit arrives with its sender and subject only. nixie keeps the first 25 MiB of a mail's attachments                                 | Kept    |                                                                                                                                            |
| A mail joins the thread of the newest mail that its reply headers name                                                                                    | Kept    |                                                                                                                                            |
| Arriving mail is silent until something waits for it                                                                                                      | Kept    |                                                                                                                                            |
| A wait matches a sender, a domain, your own addresses (`@owner`), subject text or a thread                                                                | Kept    |                                                                                                                                            |
| In a rule, `@assistant` means the mailbox address, and `@owner` your own addresses                                                                        | Kept    |                                                                                                                                            |
| Setting a wake rule also returns up to 20 matching mails from the last 10 minutes                                                                         | Kept    |                                                                                                                                            |
| `mail.wake_set`, `wake_list` and `wake_cancel` set, list and cancel wake rules. A caller can wake another task, and cancel any rule                       | Kept    | The same three tools serve every trigger, so mail has none of its own                                                                      |
| The first match wakes at once. Later ones stay unseen until the window ends, then arrive together                                                         | Changed | Each mail is its own message, delivered at once, so forgetting one removes only that one. One wake still covers the window                 |
| `mail.list` searches the stored mail, and `mail.read` opens one in parts and marks it read. It shows 50 addresses and 50 attachments, with totals         | Kept    |                                                                                                                                            |
| HTML is turned into text in a sandbox that reaches nothing, with the plain part as a fallback. A mail with neither gives an error and stays unread        | Kept    |                                                                                                                                            |
| Links read as link IDs, and attachments are saved by number                                                                                               | Kept    |                                                                                                                                            |
| A send goes to up to 20 addresses with up to 10 files of 25 MiB in all, each from the caller's own thread. The rules see every address                    | Kept    |                                                                                                                                            |
| A reply goes to the sender, in the same thread. A reply to a mail the assistant sent goes to its first recipient                                          | Kept    |                                                                                                                                            |
| Forgetting the original, or an attached file, stops a reply that has not gone. One that did go is still recorded                                          | Changed | A reply that is out when you forget is still recorded. nixie never looks for one whose answer was lost, because its card has no words left |
| Mail from this mailbox can't be edited on its card. Only a Gmail card can                                                                                 | Changed | You can edit any card's marked fields, and the assistant hears what changed                                                                |
| Any mail in the thread of a sent mail wakes whoever sent it, for 7 days from the first attempt, unless the call says otherwise or turns it off            | Changed | The days count from when nixie knows what became of the mail, so the wait outlasts a question to you about it                              |
| After an unknown outcome, nixie looks for the mail by its Message-ID, and asks you when it finds none                                                     | Kept    | The probe answers `unknown`, never `missing`, which would send it again                                                                    |
| With the mailbox gone from the settings, queued sends and held matches stay, and go on once it returns                                                    | Kept    | `mail.disconnect` holds the mailbox. A queued mail still has its end time                                                                  |
| An action can have a deadline, after which it never starts. Mail sets none                                                                                | Changed | An approved mail that waited out a long fault must not leave days late                                                                     |

## In code

```ts
// Asked by the assistant in the conversation
await act('mail.send', {
  to: ['sam@example.org'],
  subject: 'Saturday',
  text: 'Is 10 still fine?',
});
// → { mail: 'mai_4k2p', thread: 'mth_8s1d', replyWakes: true }

await act('threads.wait', {
  when: { on: 'mail.arrived', match: { from: ['@seeds.example'] } },
  until,
});
// → { triggerID, isNew: true, recent: [{ atMs, text: 'Mail from orders@seeds.example: …' }] }
```

```ts
// The port, whose adapters are Fastmail and a local host for tests
interface MailHost {
  origins: readonly string[]; // 'https://api.mail.example', 'https://files.mail.example'
  hostSuffixes: readonly string[]; // '.api.mail.example', for a regional origin that it reports later
  begin: (out: Outside) => Promise<HostCursor>;
  readChanges: (out: Outside, cursor: HostCursor) => Promise<HostChanges>;
  send: (out: Outside, mail: OutgoingMail) => Promise<SentMail>; // { hostID }
  findSent: (out: Outside, messageID: string) => Promise<SentMail | null>;
}

type Outside = Pick<AttemptContext, 'network' | 'signal'> & { secret: SealedSecret };

interface MailOptions {
  host: MailHost;
  tagLinks: WiredPort<[action: ActionOrigin, text: string], string>; // link IDs that web fetch opens
  pollEveryMs: number; // 30 seconds in the standard distribution
  wakeWindowMs: number; // 15 minutes
  replyWakeMs: number; // 7 days
  sendWithinMs: number; // 24 hours
}

const kit = defineFeature<MailTables>()({
  name: 'mail',
  subjects: {
    mail: { shortIDPrefix: 'mai' },
    thread: { shortIDPrefix: 'mth' },
    mailbox: { shortIDPrefix: 'mbx' },
  },
  migrations: MAIL_MIGRATIONS,
  uses: {
    account: secrets.use({ type: 'account' }), // mail.connect binds it to the host's origins and suffixes
    messages: threads.messages.use({ arrived }), // sender and subject as outside text, and the ID
    triggers: threads.triggers.offer<MailScope, typeof OFFERS>({
      offers: OFFERS, // arrived, matched by from, subject, thread or answers (a sent mail)
      readRecent: readRecentMatches, // → [{ atMs, name: 'arrived', value, copies }]
      readCopies: readMatchedThread, // forgetting the mail thread ends the wait
    }),
    files: files.use(),
    html: sandboxes.disposable({ name: 'html', image, limits, network: 'none' }),
  },
});
```

Sending, which a reply shares:

```ts
'mail.send': kit.operation({
  description: 'Sends a new mail from your own address. To answer a mail, use mail_reply. …',
  input: sendInput, // to (1 to 20), subject, text, files (up to 10), replyWake: '7d' or 'off'
  content: ['subject', 'text', 'files'],
  isOffered: (tx) => readIsConnected(tx), // hides the tool
  check: refuseWithNoMailbox, // refuses the call
  impact: async (input, tx) => ({
    changesData: true,
    undoable: false,
    widensAccess: false,
    destinations: input.to.map((id) => ({ kind: 'address', id })),
    contacts: await readOrigins(tx), // the host's own, and each reported one that was saved
    uses: [await readMailbox(tx)], // so a hold on the mailbox keeps the mail waiting
    effects: ['mail.send'],
  }),
  describe: describeSend, // the subject and the text can be edited on the card
  apply: async (tx, input) => {
    const sent = tx.newSubject('mail.mail'); // the Message-ID comes from it

    await tx.append({ kind: 'mail.queued', subject: sent, payload: input });

    if (input.replyWake !== 'off') {
      await kit.uses.triggers.setForAsker(tx.wired, tx.action, {
        key: `reply/${sent.id}`,
        name: 'arrived',
        match: { answers: sent.id },
        windowMs: options.wakeWindowMs,
        copies: [sent],
      });
    }

    return tx.send(toIntent(sent, input));
  },
  send: {
    intent: sendIntent,
    retry: { kind: 'never' },
    startBeforeMs: (_intent, times) =>
      (times.approvedAtMs ?? times.queuedAtMs) + options.sendWithinMs,
    attempt: async (intent, context) => {
      refuseOtherPeople(intent.to, context.destinations); // throws SendRefusedError

      const mail = await toMail(intent, context);

      // Saves a new origin that the host reports, then throws a refusal that can clear
      return saveReportedOrigin(context, () => options.host.send(toOutside(context, intent), mail));
    },
    probe: async (intent, context) => {
      const sent = await options.host.findSent(toOutside(context, intent), intent.messageID);

      return sent === null ? { kind: 'unknown' } : { kind: 'landed', sent };
    },
    foundID: (sent) => sent.hostID,
    record: async (tx, intent, outcome) => {
      const key = `reply/${intent.mailID}`;

      // A mail that may have gone can still be answered
      await (outcome.kind === 'done' || outcome.mayHaveGone
        ? kit.uses.triggers.endForAsker(tx.wired, key, tx.nowMs + intent.replyWakeMs)
        : kit.uses.triggers.stopForAsker(tx.wired, key));

      return writeOutcome(tx, intent, outcome);
    },
  },
}),
```

Polling is a worker, because nobody asks for it:

```ts
kit.worker({
  name: 'poll',
  everyMs: options.pollEveryMs,
  backOffMs: { first: 60_000, longest: 3_600_000 },
  runsWhileHeld: true, // it brings in mail, and wakes nobody until you resume
  reaches: (tx) => readHostPlaces(tx), // → { origin, coveredBy: connectedBy } for each, or [] with no mailbox
  work: async (context) => {
    const box = await context.read(readPolledBox);
    if (box === null) return;

    const found = await saveReportedOrigin(context, () =>
      options.host.readChanges(toOutside(context, box), box.cursor),
    );

    // Stores each new mail, fires for it and moves the cursor, in one commit. Writes nothing when
    // the mailbox was disconnected meanwhile
    await context.write((tx) => writeArrivals(tx, box, found));
  },
});

// In writeArrivals, for each new mail
await kit.uses.triggers.fire(tx.wired, 'arrived', {
  atMs: mail.receivedAtMs, // by the host's clock, so a late poll still wakes for it
  uses: [mailbox],
  isMatch: (match) => isMailMatch(match, mail),
  message: { key: mail.id, value: { mail: mail.id }, copies: [mail.subject] },
});
```

- **A slow host:** a round throws an error that carries the host's `retryAfterMs`, and nixie waits
  at least that long.
- **A release without the feature:** its queued sends wait at the step they are at.
- **Connecting:** `mail.connect` takes the address and a pasted token, which only you can give, from
  the app. It names each origin from `readOrigins` in `contacts`, widens access and sends nothing.
  The poll then cites it as `coveredBy`. `mail.disconnect` removes the token and holds the mailbox.
  Connecting the same address again releases it.
- **An origin that the host reports later:** the network refuses it, and the adapter lets the
  `PlaceRefusedError` through. `saveReportedOrigin`, which wraps `begin` too, saves the origin when
  it fits a suffix. Any other stays refused, because the token isn't bound to it.
  - A send names the saved origin in `contacts` at its next try. A mail that you approved asks you
    again, and the rules judge any other. Once the adapter has submitted a mail, it throws another
    error instead, so the outcome is unknown.
  - A poll names the saved origin in its next round, as a read. When your rules ask about it, it
    shows in `refusedPlaces` until you connect the mailbox again.
- **Reading:** `mail.list` and `mail.read` are reads inside nixie. `mail.read` turns HTML into text
  in `prepare`, and lists the event `mail.read` in `recordsUse`. A part that doesn't exist is
  refused, and the mail stays unread.
- **Other operations:** `mail.reply`, `mail.save-attachment` and `mail.forget`. A reply reads the
  original in `apply`, so forgetting the original ends a reply that waits.
- **Events:** `mail.connected`, `mail.disconnected`, `mail.received`, `mail.queued`, `mail.sent`,
  `mail.failed`, `mail.read` and `mail.cursor-moved`. The words of a mail are in the sealed payload.
  Attachment bytes are files that copy the mail, so forgetting it erases them.
- **Tables:** `mail_mails` (direction, thread, host ID, digest of the Message-ID, time, whether it
  was read) and `mail_cursor`. A forgotten mail keeps its host ID, so no poll brings it back.
- **Port for the distribution:** `isOwnAddress`, which the rules take as the list `@assistant`. The
  standard starter rules let a mail go to `@known`, `@owner` and `@assistant`.

## The core designs it uses

- [Sends](../core/sends.md): the end time, the probe and `foundID`.
- [Outside access](../core/outside-access.md) and
  [the network of background work](../core/background-network.md): `contacts`, and the poll.
- [Threads and triggers](../core/threads-and-triggers.md): `threads.wait`, and the wait for a reply.
- [Kernel actions](../../architecture/actions.md): `isOffered` and `recordsUse`.
- [Cards and answers](../../architecture/cards-and-answers.md): the asker reads what you changed on
  a card.
- [Rules](../core/rules.md): `placeLists`, which the [places feature](places.md) also fills.
- [Secrets](../core/secrets.md): the token, bound to the host's origins and suffixes.
- [Search](../../architecture/search.md), [sandboxes](../../architecture/sandboxes.md) and
  [files](../core/files.md): search, the sandbox for HTML, and attachments.
- [Events and forgetting](../core/events-and-forgetting.md): what a forgotten mail takes with it.
