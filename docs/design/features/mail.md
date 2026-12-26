# Mail

## What you get

nixie has a mailbox and an email address of its own. You connect it once, in the app. After that,
the assistant can write to people, reply, read what comes in, and use the address to sign up for
things. A mail to somebody you know goes at once, and a mail to anybody else asks you first.

Mail that comes in is silent. It wakes the conversation or a task only when one of them is waiting
for it, such as for a sender or for the reply to a mail it sent. Your own accounts belong to
[Google](google.md), and mail never touches them.

## The whole feature in code

```ts
await assistant.act('mail.send', {
  to: ['sam@example.org'],
  subject: 'Saturday',
  text: 'Is 10 fine?',
});
// → { mailID: 'mai_4k2p', threadID: 'mth_8s1d', replyTriggerID, replyWakesUntilMs }

// triggers_set. Threads has it built as threads.wait
await assistant.act('threads.wait', {
  when: { on: 'mail.arrived', match: { from: ['@seeds.example'], subject: 'order' } },
});
```

```ts
// modules/mail. Everything here is new, unless a comment says who has built it.
export function createMail(options: MailOptions) {
  const kit = defineFeature<MailTables>()({
    name: 'mail',
    subjects: {
      mail: { shortIDPrefix: 'mai', forget: 'plain' },
      thread: { shortIDPrefix: 'mth', forget: 'never' }, // it holds no words
      mailbox: { shortIDPrefix: 'mbx', forget: 'never' }, // mail.disconnect ends it
    },
    migrations: MAIL_MIGRATIONS,
    uses: {
      token: secrets.use({ type: 'token' }),
      messages: threads.messages.use({ arrived: mailArrived }),
      triggers: threads.triggers.offer<MailScope, typeof OFFERS>({
        offers: OFFERS, // arrived
        checkWait: findWaitRefusal, // no mailbox
        readCopies: readNewestInThread, // forgetting that mail ends the wait
        readRecent: readRecentMatches,
      }),
      files: files.use(),
      // reaches nothing. The image and the limits come from options.reader. With no reader, it is left out
      html: sandboxes.disposable({ name: 'html', image, limits, slots: 1, whenFull: 'wait' }),
    },
  });

  const feature = kit.feature({
    about: "send and read mail from nixie's own address.",
    operations: {
      'mail.list': kit.operation(buildListMail()),
      'mail.read': kit.operation(buildReadMail(options)),
      'mail.save-attachment': kit.operation(buildSaveAttachment()),
      'mail.send': kit.operation(buildSendMail(options)),
      'mail.reply': kit.operation(buildReplyToMail(options)), // the same send, with the same effect
      'mail.forget': kit.operation(buildForgetMail()),
      'mail.connect': kit.operation(buildConnectMailbox(options)),
      'mail.disconnect': kit.operation(buildDisconnectMailbox()),
      'mail.read-mailbox': kit.operation(buildReadMailbox()),
    },
    projections: [kit.projection(mailsProjection), kit.projection(mailboxesProjection)],
    workers: [kit.worker(buildPollWorker(options))], // every 30 seconds
  });

  return { feature, isOwnAddress: buildOwnAddressKeeper(kit) }; // a ListKeeper, from @heynixie/rules
}
```

## What changes from v1, and why

- **You connect the mailbox in the app, and only there.** v1 reads the address and the token from
  the deployment's settings. In v2 only the secrets service holds a token, and the page that
  connects a model provider already works this way. The background poll also stands on the action
  that connected the mailbox.
- **An approved mail that can't go within 24 hours is dropped**, and whoever asked for it hears so.
  v1 has no such limit. This was asked for.
- **Each mail that wakes the assistant is a message of its own.** v1 puts several in one message.
  Here, forgetting one mail takes only that one with it, which was asked for. One wake still covers
  a burst.
- **A task with a list of tools names `mail.arrived` there before it can wait for mail.**
  [Tasks](tasks.md) takes a trigger's name in that list, as it takes a tool's. The answer to a mail
  that the task sent wakes it whatever its list.
- **Mail waits use the same three tools as every other wait**: `triggers_set`, `triggers_list` and
  `triggers_stop`. v1 has wake tools of mail's own. Setting a wait still returns the matching mail
  of the last 10 minutes.
- **The message that wakes the assistant shows the mail, and not which wait matched.** v1 names each
  wake rule that matched, with what it matches and when it ends. In v2 a trigger fires with one
  message for every wait that hears it, so the message can't name one. The assistant finds the wait
  with `triggers_list`, and can stop it from there.
- **A task mails a stranger unasked only at an address in its `places`.** Your one yes to
  [the task](tasks.md#your-one-yes) covers them. In v1 a task's definition can list addresses, and
  the send rule allows them by the name `@task`.

- **You can edit the subject and the text of a mail on its card before you approve it.** The
  assistant reads what you changed. In v1 only a Gmail card can be edited, and in v2 any card can
  take edits.
- **You forget a mail on the Mailbox page.** In v1 you forget it from its record in the log. In v2
  the activity page lists actions, and a mail that arrives is no action, so the Mailbox page lists
  the mail. It shows sent mail too, because you forget that in v1 as well. The assistant's own list
  holds received mail alone, as in v1.

Everything else stays as in v1. A builder could overlook these:

- A reply goes to the sender in the From line. The mail's own "reply to" line is ignored, because
  anyone can write one. A reply to a mail that nixie sent goes to its first recipient.
- Arriving mail counts when it was delivered to this address, blind copies and lists included.
- The From line proves nothing, so a wait on a sender is a filter and never a check of trust.
- Mail that arrives during a pause is stored, and wakes nobody until you resume.
- A mail's HTML is read in a sandbox. When that fails, the plain text is used. A mail that has
  neither stays unread, and the read fails.
- A sent mail's result names the wait for its reply, so the assistant can stop that wait.
- A reply's subject gets `Re:` only when it has none yet.

### What shouldn't come along

- **The hook that lets a mail service announce new mail.** Only the test host fills it. The Fastmail
  adapter doesn't, so real mail comes by the poll.

## The detail a builder needs

### Operations

```ts
'mail.list': {
  box?: 'received' | 'sent'; // received when left out. Only you may ask for sent, on the page
  from?: string; // 'sam@example.org' or '@example.org'
  text?: string; // in the subject, the text or the HTML, in any capitals
  isUnread?: true;
  limit?: number; // 1 to 50, 20 when left out
  before?: string; // the next of the page before
  mailID?: string; // one mail alone, for a page that names it. A sent one for you alone
} → { mails: { mailID; threadID; from; to?; subject; atMs; isUnread; state? }[]; next: string | null }
  // state, on sent mail alone: 'queued', 'sent', 'failed', or 'unsure' when nobody can tell

'mail.read': { mailID; part?: number }
  → { from; to; toTotal; cc; ccTotal; subject; threadID; text; part; parts;
      attachments: { number; name; bytes }[]; attachmentsTotal }

'mail.save-attachment': { mailID; number } → { fileID; name; bytes; mediaType }

'mail.send': {
  to: string[]; // 1 to 20
  subject: string; // 1 to 998 characters. Spaces alone are fine, and a line break goes out as a space
  text: string; // 1 to 100,000 characters. Spaces alone are fine
  files?: FileID[]; // up to 10, and 25 MiB together
  replyWake?: string; // '1m' to '3650d', in minutes, hours or days, or 'off'. 7 days when left out
} → { mailID; threadID; replyTriggerID: string | null; replyWakesUntilMs: number | null }

'mail.reply': { mailID; text; files?; replyWake? } → as mail.send

'mail.forget': { mailID } → null // for you alone, from the page

'mail.connect': { address; token } → { mailboxID } // secret: { input: ['token'] }, so no log keeps it
'mail.disconnect': {} → null
'mail.read-mailbox': {} → { mailboxID; address; connectedAtMs; tokenFingerprint } | null
```

| Operation                 | Impact                                    | Refuses                                                                           |
| ------------------------- | ----------------------------------------- | --------------------------------------------------------------------------------- |
| `mail.list`               | a read                                    | sent mail, for anyone but you                                                     |
| `mail.read`               | a read. `recordsUse` names `mail.opened`  | unknown, forgotten, no such part, unreadable HTML with no text                    |
| `mail.save-attachment`    | an undoable change inside nixie           | unknown, forgotten, no such number, one past the first 25 MiB                     |
| `mail.send`, `mail.reply` | can't be undone, and goes to each address | a bad address, a file the caller can't open, too many bytes, a forgotten original |
| `mail.forget`             | can't be undone                           | unknown, or already forgotten                                                     |
| `mail.connect`            | widens access, so it takes a tap          | a bad address, or another address while one is connected                          |
| `mail.disconnect`         | a change inside nixie                     | nothing is connected                                                              |

- With no mailbox connected, `isOffered` hides the tools, and a wait for `mail.arrived` is refused.
  `mail.list` and `mail.forget` stay while nixie keeps any mail, because the page needs them.
  `isOffered` hides a tool from your browser too, so it never hides `mail.connect`, and the page
  needs that one alone.
- Everything that came from a mail is `field.outsideText()`: names, addresses, the subject, the text
  and attachment names. A saved attachment is an untrusted file that the calling thread may open.
- `mail.list` refuses anyone but you, by `isOwner`, who asks for `sent` or names a sent mail in
  `mailID`.
- `mail.list` opens stored mail 50 at a time, newest first, until its page is full. No index holds
  the words.
- `mail.read` shows up to 50 addresses of each list and 50 attachments, each cut at 1,000
  characters. A part holds 20,000 bytes. When nixie could read only the start of a mail, the text
  ends with a line that says so. It turns HTML into text in `prepare`, and tags the links, picks the
  part and marks the mail read in `apply`. A failed read leaves the mail unread.
- `tagLinks` takes the text and `links`, the targets that the HTML reader's marks point at. A plain
  text passes `links: []`, and its plain URLs become link IDs too. When `tagLinks` gives null,
  because the caller has no transcript, the read fails.

### Sending

```ts
impact: async (input, tx) => ({
  changesData: true,
  undoable: false,
  widensAccess: false,
  destinations: input.to.map((id) => ({ kind: 'address', id: id.toLowerCase() })),
  contacts: await readOrigins(tx), // the service's own, and each it reported later
  uses: [await readMailboxToSendFrom(tx)], // if none is connected, the one you disconnected last, so its hold keeps the mail
  price: 0,
  effects: ['mail.send'], // for a reply too, so one rule covers both
}),
apply: async (tx, input) => {
  const mail = tx.newSubject('mail.mail'); // the Message-ID is built from it
  const threadID = await writeQueued(tx, mail, input); // the row that a reply finds

  const replyWakeMs = readReplyWakeMs(input, settings); // null for 'off'

  const wait = replyWakeMs === null ? null : await triggers.setWaitForAsker(tx.wired, tx.action, {
    key: mail.id, name: 'arrived', match: { threadID }, copies: [mail],
    windowMs: Math.min(settings.wakeWindowMs, replyWakeMs), // a window can't outlast its wait
  });

  // one Date for every attempt, and the wait's ID, which the result gives back as replyTriggerID
  return tx.send(toIntent(mail, input, { nowMs: tx.nowMs, replyWakeMs, wait }));
},
send: {
  retry: { kind: 'never' }, // a refusal that can clear gets up to 5 tries. An unknown outcome goes to the probe, then to you
  startBeforeMs: (_intent, times) => (times.approvedAtMs ?? times.queuedAtMs) + 24 * HOUR_MS,
  attempt: sendThroughHost, // returns the time that it began, as the probe does
  probe: findByMessageID, // landed or unknown, and never missing
  foundID: (sent) => sent.hostID,
  timeLimitMs: 60_000, // an attempt that hears nothing for this long is given up on
  settlesWithinMs: 10_000, // then the probe looks
  waitMs: 10_000, // as in v1. What takes longer reaches the assistant later, as a late result
  record: async (tx, intent, outcome) => {
    const fromMs = outcome.kind === 'done' ? (outcome.sent?.startedAtMs ?? tx.nowMs) : tx.nowMs;

    await (outcome.kind === 'done' || outcome.mayHaveGone
      ? triggers.limitWaitForAsker(tx.wired, intent.mailID, fromMs + intent.replyWakeMs)
      : triggers.stopWaitForAsker(tx.wired, intent.mailID)); // nothing went, so nobody answers

    return writeOutcome(tx, intent, outcome);
  },
},
```

- **The card** says "Send a mail to Sam" and shows the people, the subject, the text, each file with
  its size, such as `plan.pdf (1.2 MiB)`, and how long an answer wakes the assistant. That line adds
  "the default" when the assistant named no length. You can edit the subject and the text.
  `describe` gives each file by its ID, and the web client reads the size with `files.open`, as it
  does for a file in a message.
- **A reply** is refused when the original has no sender address that a mail can go to.
- **A fast reply** always finds its thread and its wait, because both are stored before the mail
  goes.
- **The time that a reply still wakes** counts from the attempt that sent the mail, as in v1. When
  only you can say that it went, the time counts from your answer, because `record` isn't told when
  that attempt began.
- **Before it sends**, an attempt compares `intent.to` with `context.destinations`, reads each file,
  and checks that the original of a reply still stands. If one fails, it throws `SendRefusedError`
  with `changed: 'nothing'`, and nothing goes.
- **When nobody can tell whether it went**, the probe looks for the Message-ID in the sent mail,
  then in the drafts that were submitted. If it finds none, nixie asks you once. "Send it again"
  reuses the draft and never submits a mail twice.
- **The adapter** imports a draft, submits it and files it as sent. A mail that was submitted counts
  as sent even when the filing fails. It never passes on the service's own words, only a status.

### Reading new mail

```ts
kit.worker({
  name: 'poll',
  everyMs: settings.hostPollIntervalMs,
  wakesOn: { kinds: ['mail.connected'] }, // so a new token is tried at once
  runsWhileHeld: 'only-a-pause', // mail comes in during a pause, and waits after a restore
  reaches: (tx) => readReaches(tx), // each origin, with coveredBy: the action that connected it
  work: readNewMail,
});

// for each new mail, in the commit that stores it and moves the cursor
const isYours = await options.isYours(tx.wired, { kind: 'address', id: mail.from });

await triggers.fire(tx.wired, 'arrived', {
  atMs: mail.receivedAtMs, // by the service's clock, so a late poll still wakes
  uses: [mailbox],
  isMatch: (match) => isMailMatch(match, mail, isYours !== null),
  message: {
    key: mail.id,
    value: { mailID, threadID, from, subject },
    copies: [{ type: 'mail.mail', id: mail.id }],
  },
});
```

- A match has `from` (addresses, `@domain` or `@owner`), `subject` (part of it) and `threadID`.
  Every field given has to match, in any capitals. `@shop.example` is that domain alone. An empty
  match hears every mail.
- The first round only takes the current position. Older mail is never read. When the service has
  lost the position, the round scans the inbox again, and the service's ID keeps a mail from being
  stored twice.
- A round takes up to 25 mails or 32 MiB. A mail over 30 MiB arrives with its sender and subject
  alone. nixie keeps attachments up to the first 25 MiB of a mail.
- A mail joins the thread of the newest stored mail that its reply headers name.
- An idle round writes nothing.
- `readMatchWords`, an option of `threads.triggers.offer`, says in words what a wait asks for, such
  as `mail from @seeds.example, subject "order"`, for the lists of waits and a task's card.
- After a failure, the poll waits a minute, then twice as long each time, up to an hour, and never
  less than the service asks. It keeps that wait itself and hands the kernel its `failures`, because
  a worker's `backOffMs` holds it asleep also when you connect the mailbox again. The health page
  shows the poll among the work that keeps failing.

**A wait for a task.** Threads narrows a wait by the tools that the task run was given, and
`mail.arrived` stands among those as a tool does. A task that has `mail.arrived` and lacks
`mail.read` learns the sender and the subject, and can report them. The wait for a reply hears by
the task kind's row alone, so it needs no entry. Either wait keeps a one-off task open, the wait for
a reply only until the first one comes.

### The port to a mail service

```ts
interface MailHost {
  origins: readonly string[]; // known ahead
  hostSuffixes: readonly string[]; // '.api.mail.example', for a regional host it names later
  begin: (out: Outside) => Promise<HostCursor>;
  readChanges: (out: Outside, cursor: HostCursor) => Promise<HostChanges>;
  send: (out: Outside, mail: OutgoingMail) => Promise<{ hostID: string }>;
  readSent: (out: Outside, messageID: string) => Promise<{ hostID: string } | null>;
}

type Outside = Pick<AttemptContext, 'network' | 'signal'> & {
  secret: SealedSecret;
  address: string; // the mailbox's own, which picks the sender and whose mail is read
};
```

The service can name a regional host only once nixie talks to it. The network refuses that host with
a `PlaceRefusedError`, because no rule has judged it.

1. The poll meets it first. When the host fits a suffix, the poll saves it as `mail.origin-found`
   and ends the round. The next round names it in `reaches`, and the rules judge it as a read.
2. A send never saves one. When nothing has left yet, it turns the refusal into a `SendRefusedError`
   with `changed: 'nothing'` and `canClear: true`, so the mail tries again and names the saved host
   in its `contacts`. If you approved the mail on a card, you are asked once more. After an earlier
   request of the attempt has left, it throws the network's own error again, and the probe looks.
3. Any other host stays refused, and the token is never sent to it.

### Connecting

`mail.connect` keeps the token with `secrets.put`, bound to the port's origins and suffixes. It
names the origins in `contacts` and sends nothing, so a wrong token shows at the first poll.

`mail.disconnect` removes the token and holds the mailbox with `tx.hold`. Queued mail and open cards
then wait. Connecting the same address again releases them, and the poll goes on from its cursor. A
mail that is past its 24 hours by then is dropped.

Another address is a new mailbox. Connecting it releases the old one too, and each mail that the old
one had queued is refused, because an attempt sends only from the mailbox its mail was written for.
nixie also withdraws each card that asks for your yes to a mail from the old one, even a card that
you approved while the old one was disconnected. Connecting the old one again brings back none of
those mails or cards. Only a mail that was already tried once can still go from it, such as when you
choose "Send it again".

### What is stored

| Event                                    | Subject        | In clear                                      | Sealed                                                                           |
| ---------------------------------------- | -------------- | --------------------------------------------- | -------------------------------------------------------------------------------- |
| `mail.connected`                         | `mail.mailbox` | the secret's ref, the action                  | the address                                                                      |
| `mail.disconnected`                      | `mail.mailbox` | nothing                                       | nothing                                                                          |
| `mail.origin-found`, `mail.cursor-moved` | `mail.mailbox` | the origin, or the cursor                     | nothing                                                                          |
| `mail.received`                          | `mail.mail`    | thread, service's ID, Message-ID digest, time | addresses, subject, text, HTML, attachment names, Message-ID, the IDs it answers |
| `mail.queued`                            | `mail.mail`    | thread, Message-ID digest, time               | addresses, subject, text, files, the IDs it answers                              |
| `mail.sent`, `mail.failed`               | `mail.mail`    | service's ID, or whether it may have gone     | nothing                                                                          |
| `mail.opened`                            | `mail.mail`    | nothing                                       | nothing                                                                          |

- `mail.thread-started` stands on each `mail.thread` and holds nothing, because the kernel gives a
  subject its short ID when an event is written on it.
- A reply sends the original's Message-ID and the IDs it answers in its `In-Reply-To` and
  `References` headers, so it joins the thread in the other person's mailbox too. A digest can't
  give an ID back, so both are kept sealed.
- Digests are `tx.fingerprint`. `mail_mails` and `mail_mailboxes` hold only the clear fields.
- Attachments are files that copy the mail, saved with `isListed: false`. `mail.save-attachment`
  gives the calling thread a file of its own, which copies the mail too.
- **Forgetting a mail** erases its words, its files, the messages that named it and the results that
  opened it. Its row stays, with the service's ID, so no poll brings it back, and with its digest,
  so a later reply still joins the thread. The copy at the mail service stays, and the page says so.
- **A wait for a thread** copies the thread's newest mail, so forgetting that mail ends the wait. A
  wait for a thread that is unknown or forgotten is accepted, as in v1, and hears nothing.

### The page

"Mailbox" is in the menu, at `/mailbox`.

- With none connected, it shows a form: the address and the token.
- With one connected, it shows the address, since when, the token's fingerprint, and Disconnect.
- Below, it lists received or sent mail, newest first: the person, the subject, the time and Forget.
  A sent mail that didn't go, or that nobody can tell about, says so.

The module also names a mail for other pages, such as the mail "Saturday" on the activity page.

### The import from v1

- Each mail that v1 received or sent comes in with its ID, its short ID, its thread, its words, its
  time and whether the assistant read it. It wakes nobody. A mail you forgot stays out.
- The attachments that v1 kept come in as files of their mail, so the assistant can still save one.
- v1's record of a mail, and v1's records of who it woke, name the mail they copied. So forgetting a
  mail erases them too.
- The address and its token stay out, because v1 read them from the deployment's settings. You
  connect the mailbox on the page, and the poll starts there, so no old mail arrives twice.
- v1's waits stay out, for a mail or a reply, because no wait can start before you connect the
  mailbox. The import's report says how many there were. An answer to an imported mail joins its
  thread, and wakes nobody by itself.
- The import converts no rule. When you [translate yours](import-from-v1.md#your-rules),
  `mail.save_attachment` becomes `mail.save-attachment`, and the other mail tools keep their names.
  An allow on a wake tool has no match, because `threads.wait` waits for more than mail.

### When something comes in the middle

- **You pause nixie.** New mail is stored. A queued mail waits. When you resume after its 24 hours
  are over, it is dropped.
- **You block somebody after you approved a mail to them.** The next attempt ends without sending.
- **You forget the original while a reply waits.** The reply ends, and so does its wait.
- **You forget a mail while it is on its way.** The attempt finishes. If its answer is lost, nixie
  doesn't look for the mail, because the card would have no words.
- **You drop a mail.** The wait for its reply goes too.
- **nixie stops between the service's answer and the record.** The probe finds the mail by its
  Message-ID.
- **A restore brings back an older store.** The poll waits for you, then reads on from the older
  cursor. A send that was open is checked, and never sent again without you.
- **Two mails in one thread from two callers.** Each caller has a wait of its own, and both hear a
  reply.

The assistant hears of a mail only through a wait, or when it lists the mailbox. After an uncertain
or late send, it gets the result as for every other send.

### How the app wires it

```ts
const mail = createMail({
  host: fastmailHost, // adapters/mailhost-fastmail, or a host in memory for tests
  // NEW, in the web feature: each link in a text becomes a link ID. Null in an app without the web
  // feature: each link's address then stands beside its words
  // WiredPort<[action: ActionOrigin, read: { text: string; links: readonly string[] }], string | null>
  tagLinks: web.tagLinks,
  // adapters/page-reader, which web and Google get too. Null in a nixie without sandboxes
  reader,
  isOwner, // whether you act, as memory takes it
  isYours: places.isOwn, // for a wait on @owner. A ListKeeper, wired here and not imported
    settings, // from the settings file, as below

});

createRules({ /* … */ placeLists: { /* …the lists of places */ '@assistant': mail.isOwnAddress } });

// in buildNixieCapabilities
'mail.list': ['you', ...threads],
'mail.read': threads,
'mail.save-attachment': threads,
'mail.send': threads,
'mail.reply': threads,
'mail.arrived': threads, // the trigger, which joins NIXIE_TRIGGERS too
'mail.forget': ['you'],
'mail.connect': ['you'],
'mail.disconnect': ['you'],
'mail.read-mailbox': ['you'],
```

Four settings come from v1, with its values as defaults. You write them in the settings file that
[deployment](deployment.md) describes:

```yaml
mail_host_poll_interval: 30s # how often nixie asks the mail service for new mail
mail_session_url: https://api.fastmail.com/jmap/session # it has to stay on the service's own host
wake_rules_window: 15m # the longest that a wait collects mail, texts or messages before it wakes
wake_rules_reply_expiry: 7d # how long an answer still wakes whoever sent the mail
```

The last two hold for [texts](texts.md) and [Gmail](google.md) too. Each takes 1 minute to 3650
days, and nixie refuses a window that is longer than the reply's time.

A mail to people you know goes at once by the starter rule `allow-sends-to-known`, which
[places](places.md) shows. Mail adds its effect, `mail.send`, and the list `@assistant` to it.

## How it's built

Threads has waits, firing and the wait for whoever asked. Secrets, files, disposable sandboxes and
sends are built too. The steps left, after [places](places.md):

1. The port, a host in memory, `mail.connect`, the poll and the two tables.
2. `mail.list`, `mail.read` with plain text, `mail.save-attachment`, and the trigger with
   `checkWait`.
3. `mail.send` and `mail.reply`, with their part of the shared starter rule and the reply wait.
4. HTML and links, once the web feature has built its page reader and `tagLinks`.
5. The Fastmail adapter, ported from v1 onto `network.fetch` and the sealed token.
6. The page, and `readMatchWords` for the trigger.

v1's own parser of raw mail comes along as it is, because it reads hostile bytes and its tests are
thorough. The code that builds a raw mail and its header words is in `libs/mail-text` (NEW), which
[Google](google.md) shares.

Port these v1 tests to prove it:

- `modules/mail/src/**/*.test.ts`: parsing, storing, threads, listing, reading and sending.
- `adapters/mailhost-fastmail/src/**/*.test.ts`: the cursor, the batches, the regional host, the
  draft that is used again, and mail for another address.
- `modules/triggers/src/wake/is-wake-match.test.ts` and `write-mail-arrival.test.ts`: what a wait
  hears.
- `apps/server/src/mail/*.test.ts` and `apps/server/e2e/runtime-mail-off.test.ts`: the wiring, and
  nixie with no mailbox.

Add tests for a reply that arrives before the send's record, a wait of a task whose tools lack
`mail.arrived`, the answer to a mail that such a task sent, an approved mail that is 24 hours old,
and a new regional host in a send and in a poll. Add tests for stopping a reply's wait by the ID in
the result, a reply time shorter than the window, a reply to a mail with no usable sender address,
the thread headers of a reply, a mail that was cut short, and each setting.

In `bun verify`, bring back the journeys of v1's mail map: a mail that nothing waits for, a mail
that wakes the conversation, links by ID, a long mail in parts, the read state, and the round trip
through a real mailbox. Add connecting on the page, a mail to a stranger that you edit on its card,
and a reply that wakes whoever sent the mail.
