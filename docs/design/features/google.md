# Google

You connect one or more Google accounts, and the assistant works in your Gmail, Calendar and Drive.
It reads and searches them, answers mail, keeps your calendar and writes files, and your rules
decide each change. New mail stays silent unless the assistant asked to hear about it. You can turn
an account off, turn it on again or forget it. nixie never copies your mailbox. The assistant's own
address is a separate feature, [mail](mail.md).

## The whole feature in code

```ts
// The app
const google = createGoogle({ news, tagLinks: web.tagLinks, … });

// The assistant, in the conversation
await act('google.mail-search', { query: 'from:sam@example.org invoice' });
// → { accountID, messages: [{ messageID, threadID, from, subject, atMs, snippet, … }], next }
await act('google.mail-reply', { messageID, text: 'Ten works for me.' });
// → { messageID, threadID, replyTriggerID }, once a rule or your card lets it go
await act('threads.wait', {
  when: { on: 'google.mail-arrived', match: { from: ['@library.example'] } },
});

// You, on the page. The browser then opens Google's own page.
await you.act('google.connect', {}); // → { authorizeURL, expiresAtMs }
```

## What changes from v1, and why

- **An action names what nixie has shown before.** A reply takes the ID of a message from a search,
  a read or a wake. The rules and the card need the recipients before nixie may contact Google, so
  they read them from a saved copy. The attempt still compares them with Google's, and sends nothing
  when they differ.
- **nixie keeps the facts of each item it showed.** That is what a card needs: the people, the
  subject or title, the times and the version, and never the body of a mail or a file. Only a draft
  that nixie wrote or read keeps its words, for its card. The words go 90 days after nixie last
  showed the item. v1 kept nothing, and asked Google before each card. This was asked for.
- **A draft that you change in Gmail has to be read again before it goes.** The assistant is told
  so, and the new words then show on the card. v1 read the draft again by itself at each send.

- **The passkey tap for a new account comes before you leave for Google.** The return from Google is
  no action of yours, so it can't take a tap. v1 opened a page to finish the connection.
- **nixie's return address for Google is a new one.** Register it on the client in your Google
  project before you sign in. The page shows it.
- **An event with guests uses the same tool as one without.** v1 had two for each change, because a
  tool's effect was fixed. In v2 each action says whom it reaches, so the card and the rules stay as
  they were.
- **Gmail's three wake tools are the ones that every trigger shares.** Each wait names its account,
  and hears that one alone. v1 filled the account in when you had only one.
- **Mail that hasn't gone 24 hours after your yes is dropped**, and whoever asked hears so. This was
  asked for, and v1 had no such limit. The time counts from the request when no card was needed. A
  calendar change has no end time, as in v1.
- **Each mail arrives as a message of its own.** The mail of the first look wakes at once, and one
  wake covers the rest of the window. Forgetting one mail then removes only that one, which was
  asked for. v1 joined them into one text.
- **The message that wakes the assistant shows the mail, and not which wait matched.** v1 names each
  one, with what it matches and when it ends. In v2 a trigger fires with one message for every wait
  that hears it, so the message can't name one. The assistant finds the wait with `triggers_list`.
- **A task given only some tools names `google.mail-arrived` among them to hear new mail.**
  [Tasks](tasks.md) takes a trigger's name there, as it takes a tool's. An answer to a mail that the
  task sent still wakes it, whatever its list says.
- **A task mails a stranger unasked only at an address in its `places`.** Your one yes to
  [the task](tasks.md#your-one-yes) covers them. In v1 a task's definition can list addresses.
- **The count of failed calls leaves out a change that is refused before its card.** v1 counted
  those too. In v2 such a refusal comes from `check`, which can only read, so nothing can count it.

Everything else stays as in v1. These are easy to miss:

- An arrival fires only for mail that Gmail puts outside sent, drafts, spam and trash. An approved
  reply still goes after you move its original to spam.
- The first poll of an account reads no old mail.
- Turning an account off stops the next request, so a job of several stops halfway.
- An API that is off in your Google project hides its tools, and they come back within a day of you
  switching it on.
- When an account works again, the assistant hears how many calls failed and how many task runs went
  without it.
- When somebody shares a file during a change of it, the result says that they may see the new text.
- Signing in again keeps the account's ID, and Google's answer for another account is refused.
- The card of a mail shows that an answer will wake whoever sent it, so one yes covers both.
- An answer to a mail or a reply that the assistant sent wakes it, and the result names that wait,
  so the assistant can stop it. An answer to a draft it sent wakes nobody.
- A label that doesn't exist is made when added, and skipped when removed.

## The detail a builder needs

### The feature and its wiring

```ts
// modules/google. Everything on this page is NEW unless a comment names its owner.
export function createGoogle(options: GoogleOptions) {
  const kit = defineFeature<GoogleTables>()({
    name: 'google',
    subjects: {
      client: { shortIDPrefix: 'gcl', forget: 'never' },
      account: { shortIDPrefix: 'gac', forget: 'never' }, // forget-account ends the grant too
      message: { shortIDPrefix: 'gms', forget: 'plain' },
      thread: { shortIDPrefix: 'gth', forget: 'plain' },
      draft: { shortIDPrefix: 'gdr', forget: 'plain' },
      event: { shortIDPrefix: 'gev', forget: 'plain' },
      file: { shortIDPrefix: 'gfi', forget: 'plain' },
    },
    migrations: GOOGLE_MIGRATIONS,
    uses: {
      clients: secrets.use({ type: 'client' }),
      accounts: secrets.signIns.use({ type: 'account', onSignedIn, onFailed, onChanged }),
      messages: threads.messages.use({ mailArrived, accountNews }),
      triggers: threads.triggers.offer({
        offers: { 'mail-arrived': mailArrivedTrigger },
        checkWait,
        readCopies,
        readMatchWords,
      }),
      due: timers.use({ onDue: writeAccountNews }), // breakNoticeMs after a break, 3 days before an end
      files: files.use(),
      html: sandboxes.disposable({
        name: 'html',
        image, // this and the limits come from options.reader. With no reader, html is left out
        limits,
        network: 'none',
      }),
    },
  });

  const workers = [pollMail, checkAccounts, dropOldCopies];
  const feature = kit.feature({ about, operations, projections, workers });

  return { feature, readOwnPlaces, readAccounts, statusContext, check };
}

interface GoogleOptions {
  news: { threadID: string }; // who hears that an account broke, as the rules feature takes it
  runType: string; // the subject type of one stretch of background work, for the news to count
  ownerName: string; // your configured name, for the refusals and the news
  returnURL: string | null; // buildSignInReturnURL(origin), for the page to show
  // The web feature's port: each link in a mail's text becomes a link ID. Null in an app without it,
  // where each link's address stands beside its words
  tagLinks: WiredPort<
    [action: ActionOrigin, read: { text: string; links: readonly string[] }],
    string | null
  > | null;
  // The port of libs/page-text, which turns HTML into text and links. Mail and web take the same one.
  // Null in a nixie without sandboxes: a mail that has only HTML then answers `unsupported`
  reader: PageReader | null;
  // From the settings file
  gmailPollIntervalMs: number;
  breakNoticeMs: number;
  replyExpiryMs: number; // of every wait for a reply, with wakeWindowMs
  wakeWindowMs: number;
}
```

| Who may call it       | Operations, each `google.…`                                                                                                                                         |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| you                   | `read-setup`, `set-client`, `remove-client`, `connect`, `turn-off`, `turn-on`, `forget-account`                                                                     |
| you and `threads`     | `list-accounts`                                                                                                                                                     |
| `threads`             | `mail-search`, `mail-read`, `mail-read-attachment`, `mail-label`, `mail-draft`, `mail-send`, `mail-reply`, `mail-send-draft`, and the trigger `google.mail-arrived` |
| `threads` and `calls` | `calendar-list`, `calendar-list-events`, `calendar-read-event`                                                                                                      |
| `threads`             | `calendar-create-event`, `calendar-change-event`, `calendar-cancel-event`, `calendar-respond`                                                                       |
| `threads`             | `drive-search`, `drive-read`, `drive-create`, `drive-change`, `drive-trash`                                                                                         |

`threads` is the conversation and tasks, as in the capabilities table. `NIXIE_TRIGGERS` lists the
trigger too. Only the `context` caller may use `google.read-status`, and no model sees it as a tool.
The app also writes the rules:

```ts
// apps/nixie, the starter rules. The existing allow-reads covers every search and read.
{
  name: 'allow-google-changes',
  ruling: 'allow',
  effects: [
    'google.mail-label', 'google.mail-draft',
    'google.calendar-create-event', 'google.calendar-change-event', 'google.calendar-cancel-event',
    'google.drive-create', 'google.drive-change',
  ],
  // An event with guests has another effect, google.calendar-invite, so it falls through and asks
  note: 'A change inside your own Google account that reaches nobody else never asks.',
},
// Mail and invitations to people you know go at once by allow-sends-to-known, on the places page.
// Google adds its effects google.mail-send and google.calendar-invite to it

// apps/nixie, build-nixie-features.ts
const google = createGoogle({
  news: { threadID: CONVERSATION_THREAD_ID },
  runType: 'tasks.run',
  ownerName,
  returnURL: origin === null ? null : buildSignInReturnURL(origin),
  tagLinks: web.tagLinks,
  reader, // adapters/page-reader, which web and mail get too
  // …and the four times from the settings file
});
createPlaces({ own: [google.readOwnPlaces, …] }); // your Google addresses count as yours
createHealth({ checks: [google.check, …] });
makeContextReader({ …, googleStatus: google.statusContext }); // beside memory's and the skills'
```

Two settings are Google's own, as in v1. `wake_rules_window` and `wake_rules_reply_expiry` are
shared, and [mail](mail.md) shows them. You write them all in the settings file that
[deployment](deployment.md) describes.

```yaml
google_gmail_poll_interval: 2m # how often nixie looks for new mail in each account
google_break_notice: 2d # how long an account stays broken before the assistant hears of it again
```

### Which account

Every tool of the three services takes an optional `accountID`, and every result returns it. `check`
settles the account in this order, and `apply` does it again after a card:

1. An item's saved copy names its account. Items of two accounts in one call are refused.
2. Otherwise the call's `accountID` counts.
3. Otherwise the only account counts that is on, has the permission and is in `tx.action.onlyUses`.
   With several, the call is refused with their IDs and addresses.

| Refusal          | When                                                                                      |
| ---------------- | ----------------------------------------------------------------------------------------- |
| `no-account`     | none is connected that this work may use                                                  |
| `choose-account` | several fit. Also after a card, when you connected a second account while the card waited |
| `account-off`    | you turned it off                                                                         |
| `sign-in-again`  | the grant ended. A read hears it from its attempt, a change from `check`, before any card |
| `not-granted`    | you left this permission out on Google's page, or its API is off. The refusal says which  |
| `unknown-item`   | nixie never showed it, dropped its copy, or you forgot it. The assistant searches again   |
| `mixed-accounts` | the items belong to two accounts                                                          |

A grant counts as ended from its end on, though Google may go on renewing it. When Google refuses a
sign-in that still renews, the call fails and says to try again later, because a new sign-in may not
help.

Each action names its account in `uses`, so an account outside a task's own is denied, and no
refusal lists it. `isOffered` hides a tool until an account that is on has its permission. It never
hides `google.list-accounts`, which the page needs before the first account. An attempt reads the
account's state again before each request, and throws `SendRefusedError` when it is off or gone. The
error says `changed: 'nothing'` before the attempt sends its first change, and `'unknown'` after
that. Every send here gives `price: 0`.

### Gmail

| Operation (tool)                                 | Input                                                                                            | Notes                                                                                                                                                 |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mail-search` (`gmail_search`)                   | `query` to 1,000 characters, `limit` 1 to 50 (20), `after`                                       | A message has its IDs, people, subject, time, snippet, labels, `isUnread` and `hasAttachments`. `after` needs the same `accountID`                    |
| `mail-read` (`gmail_read`)                       | `messageID` or `draftID`, `part`                                                                 | Text in parts, with links as link IDs. HTML is turned into text in the sandbox when the mail has no plain text. Lists up to 50 attachments            |
| `mail-read-attachment` (`gmail_read_attachment`) | `messageID`, `attachmentID`, `part`                                                              | Text in parts, or a picture in `field.file({ isShown: true })`. Up to 25 MiB. Another type returns its name, type and size, with `unsupported`        |
| `mail-label` (`gmail_label`)                     | `threadIDs` 1 to 50, `add` and `remove` up to 20 each                                            | Undoable                                                                                                                                              |
| `mail-draft` (`gmail_draft`)                     | as `mail-send`, with no `replyWake`                                                              | Returns `draftID`                                                                                                                                     |
| `mail-send` (`gmail_send`)                       | `to`, `cc`, `bcc` (20 in all), `subject` to 989, `text` to 100,000, `html`, `files`, `replyWake` | Up to 10 files and 25 MiB in all. `replyWake` is a time from `1m` to `3650d`, or `off`                                                                |
| `mail-reply` (`gmail_reply`)                     | `messageID`, `replyAll`, `text`, `html`, `files`, `replyWake`                                    | Goes to Reply-To, or else From. An answer to your own mail goes to its To. Your own address is left out, and nobody left is refused                   |
| `mail-send-draft` (`gmail_send_draft`)           | `draftID`                                                                                        | Its card shows the whole draft as nixie last read it. nixie removes the draft when Gmail says that it went. When that answer is lost, the draft stays |

These hold for `gmail_draft`, `gmail_send` and `gmail_reply`, where the tool has the field:

- The subject and the text can be only spaces, but neither can be empty. A line break in the subject
  goes out as a space.
- `html` holds up to 500,000 characters. When it is left out, empty or null, the mail goes as plain
  text.
- Write `replyWake` in days, hours, minutes, seconds or milliseconds, such as `90s`.

`gmail_send`, `gmail_reply` and `gmail_send_draft` share one body and one effect,
`google.mail-send`, so one rule covers them. Only the first two take `replyWake`:

```ts
const mailSend = {
  effects: ['google.mail-send'], // each of the three declares it
  content: ['subject', 'text', 'html', 'files'],
  check: refuseUnusable,
  impact: async (input, tx) => {
    const mail = await readOutgoing(tx, input); // recipients from the input or a saved copy

    return {
      changesData: true,
      undoable: false,
      widensAccess: false,
      destinations: mail.recipients.map((id) => ({ kind: 'address', id })), // Cc and Bcc too
      contacts: [GMAIL],
      uses: [mail.account],
      price: 0,
      effects: ['google.mail-send'],
    };
  },
  describe, // "Reply to sam@example.org about Saturday." The account and the reply wake are lines
  // Appends google.mail-queued, sets any reply wake with setWaitForAsker, and sends the intent
  apply,
  send: {
    intent: mailIntent,
    retry: { kind: 'never' },
    startBeforeMs: (_intent, times) => (times.approvedAtMs ?? times.queuedAtMs) + 24 * HOUR_MS,
    settlesWithinMs: 300_000, // Gmail's search can lag
    attempt, // refuses when the live recipients or the draft differ from context.destinations
    probe, // landed when Gmail has the Message-ID that nixie made from the send's key, else unknown
    foundID: (sent) => sent.googleMessageID,
    // Appends google.mail-sent, then limitWaitForAsker, or stopWaitForAsker when nothing went. The
    // 7 days count from the attempt that sent the mail, whose start the attempt and the probe
    // return
    record,
  },
};
```

- You can edit the subject and the text of a new mail, and the text of a reply. Changing the text
  drops the HTML, by `clears`, and the card hides it until you put the old text back. A stored draft
  can't be edited on its card.
- **`mail-read` calls `tagLinks` in its `record`,** with the text and the link targets that the HTML
  reader returns, or with `links: []` for plain text. When it answers null, the transcript ended, so
  the read fails and says so. The plain text of a draft comes as the draft holds it, because the
  assistant may write it into a new one.
- **A draft that changed in Gmail** fails its attempt, because its digest differs from the saved
  one. The refusal says to read it again with `mail-read`, which saves its people, subject, words,
  files and digest for a new card.
- Gmail can replace a Message-ID and keep the old one in `X-Google-Original-Message-ID`. So the
  probe searches for the ID, then reads up to 200 sent mails since 10 minutes before the attempt.
- An address is compared in lower case and in one Unicode form (NFC). The feature writes each
  destination, saved recipient, own place and wait's sender that way. The mail's headers and Google
  get the ASCII form of the domain.
- **The assistant's call waits up to 3.5 minutes for a mail to go.** When Gmail's answer is lost,
  nixie looks for the mail later than that, so the call returns that the mail is still on its way. A
  notice then says how it ended.

### Mail that wakes

```ts
const mailArrivedTrigger = {
  match: z.strictObject({
    accountID: field.id('google.account'), // so a wait never hears an account you connect later
    from: z.array(z.string()).min(1).optional(), // an address, or @library.example for its domain
    subject: z.string().min(1).optional(), // part of it, in any case
    threadID: field.id('google.thread').optional(),
    answersID: field.id('google.message').optional(), // a mail that nixie sent, for the reply wake
  }),
  whileRunning: 'count',
  message: mailArrived, // { messageID, from, subject }, both texts as outside text
};

threads.triggers.offer({
  offers: { 'mail-arrived': mailArrivedTrigger },
  readMatchWords, // "mail from library.example", for the lists and the cards
});

// In the poll, for each new mail and in one write with the account's place in Gmail's history
let isHeard = false;

await kit.uses.triggers.fire(tx.wired, 'mail-arrived', {
  atMs: mail.receivedAtMs,
  uses: [account],
  isMatch: (match) => {
    const isMatched = isMailMatch(match, mail);
    isHeard ||= isMatched;
    return isMatched;
  },
  message: { key: mail.googleID, value: { messageID, from, subject }, copies: [message, account] },
});

if (isHeard) await tx.append(toSeen(message, mail)); // mail that nobody waits for leaves nothing
```

- `checkWait` refuses a wait on an account or a thread that nixie doesn't know or that you forgot,
  on an account that is off, needs a new sign-in or has no Gmail permission, and when no account
  could fire it. The check happens again when you approve a card for the wait.
- `readCopies` returns the account and the thread of the match, so forgetting either ends the wait.
- A wait returns no list of recent mail, as in v1, because nixie has none. The assistant searches.
- A wait hears only the accounts that its thread was held to when it was set. A task needs no Gmail
  tool to hear the sender and the subject, and needs one to read more. `setWaitForAsker` ignores the
  task's list of tools, so it hears an answer to its own mail.
- **The poll** has one place in Gmail's history for each account, reads all pages before it moves,
  and waits out a failing account alone, from 1 minute up to 1 hour or as long as Google asks. When
  Gmail has dropped that history, it takes a new place, then reads recent mail with a 10-minute
  overlap. It uses `runsWhileHeld: 'only-a-pause'`, so it goes on in a pause and waits in a restored
  store. Its `reaches` is Gmail, `coveredBy` the action that connected the account.
- **An answer that beats nixie's own record of a sent mail** has no thread to match yet. So the
  first poll after `google.mail-sent` reads that thread once, and fires for what is in it. A wait
  hears one key once, so nothing arrives twice.

### Calendar

| Operation (tool)                                  | Input                                                                                                            | Notes                                                                                                        |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `calendar-list` (`calendar_list_calendars`)       | none                                                                                                             | Google's own ID for each, which the next tools take                                                          |
| `calendar-list-events` (`calendar_list_events`)   | `calendarID` (`primary`), `from`, `to`, `query`, `limit` 1 to 100 (25), `after`                                  | A repeating event comes as single events                                                                     |
| `calendar-read-event` (`calendar_read_event`)     | `eventID`                                                                                                        | Notes cut at 20,000 characters                                                                               |
| `calendar-create-event` (`calendar_create_event`) | `calendarID`, `title` to 1,000, `start`, `end`, `location` to 1,000, `description` to 20,000, `guests` up to 100 | Google's event ID is made from the send's key, and Google refuses a second event with it                     |
| `calendar-change-event` (`calendar_change_event`) | `eventID`, any field above, `addGuests`, `removeGuests`                                                          | `start` and `end` go together. Refuses when nothing would change. The card shows each field before and after |
| `calendar-cancel-event` (`calendar_cancel_event`) | `eventID`                                                                                                        | An event that is gone already counts as done                                                                 |
| `calendar-respond` (`calendar_respond`)           | `eventID`, `answer`: accepted, declined or tentative                                                             | The organizer is the destination                                                                             |

- A time is RFC 3339 with an offset, or a date for a whole day.
- In a change, null counts as left out for the title, the times, the place and the notes. Your rules
  judge it as left out too. A `start` with a null `end` is refused, because the two go together.
- The guests are destinations, both the saved ones and those added or removed. Your own address is
  left out. An action that emails somebody has the one effect `google.calendar-invite`. With no
  guests, Google emails nobody, and the action keeps its own name as its effect. Creating, changing
  and cancelling declare both effects, and each action reports exactly one, because an empty report
  counts as both. `calendar-respond` declares and reports only `google.calendar-invite`.
- `not-organizer`, `cancelled`, `not-invited`, `other-calendar` and `no-organizer` refuse before a
  card.
- An answer to an event that you organize emails nobody.
- nixie answers an invitation only on the account's own calendar. On any other calendar, the answer
  would go as the person whose calendar it is, so nixie refuses with `other-calendar`.
- An attempt reads the event first, and compares its guests with `context.destinations`. It refuses
  when they differ, and writes with `If-Match`. When Google answers 412, the event changed since, so
  the attempt reads it again from the start. It leaves the mark of this action on the event, in a
  private property that guests can't see.
- Each write uses `retry: { kind: 'never' }` and a probe, which only reads. It answers `landed` when
  it finds the event of this action, its mark, the answer or the cancellation. When it finds none,
  it answers `missing` for a write that emails nobody, and nixie writes again. For one that emails
  somebody, or when Google stays silent on that second write too, it answers `unknown`, and nixie
  asks you.

### Drive

| Operation (tool)                | Input                                                            | Notes                                                                                                                                                                                                                                                                                                                |
| ------------------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `drive-search` (`drive_search`) | `query`, `folderID` or both, `limit` 1 to 100 (20), `after`      | Without the trash. A folder's list comes newest first. A search with words returns Google's best matches, with each page newest first                                                                                                                                                                                |
| `drive-read` (`drive_read`)     | `fileID`, `part`, `version`                                      | A Doc as Markdown, the first sheet as CSV, slides as text, and text or a picture up to 25 MiB. Another type, such as a PDF or a folder, returns its facts with `unsupported`. A later part is refused once the version moved. Without `version`, it means the one this thread last read, which nixie holds in memory |
| `drive-create` (`drive_create`) | `name` to 255, `text` to 1,000,000, `as`: `google_doc` or `text` | A file at the top of My Drive, shared with nobody. Returns its link                                                                                                                                                                                                                                                  |
| `drive-change` (`drive_change`) | `fileID`, `name`, `text`                                         | Replaces the whole text. Refuses a file that is shared, in the trash or of another type, and looks again just before the upload                                                                                                                                                                                      |
| `drive-trash` (`drive_trash`)   | `fileID`                                                         | One private file of yours, and no folder. Refused when its name, folder, type or version differs from the card. `undoable: false`, so it asks, because Google empties the trash                                                                                                                                      |

A null `name` in `drive-change` keeps the file's name, as leaving it out does.

A change to a file is looked for after 5 minutes by the mark that the action left on it, and goes
again when the mark isn't there. A move to the trash whose answer is lost has no probe, so nixie
asks you, as in v1. nixie also asks you when Google doesn't answer the look just before the move. A
new file and a new draft have no ID to read, so a probe looks for the mark after 5 minutes. It
answers `missing` when it finds none, and nixie makes the file again. At worst you have two private
copies.

### Accounts, events and tables

- **Setting up.** `set-client` takes the client ID and the secret of an OAuth client that you make
  in your own Google project. The secret has the placement `client` and Google's token site as its
  only origin, so setting it widens access. `remove-client` is refused while an account or an open
  sign-in uses the client.
- **Connecting.** `connect` widens access unless `accountID` names an account to sign in to again.
  `authorizeURL` is secret output. It is refused with no web address, with no client, and from
  outside a browser. Its `contacts` are Google's token site and the two origins in the code below,
  because the poll cites this action as `coveredBy`.
- **Turning on** widens access. **Turning off** keeps the waits.
- **Forgetting an account** removes the sign-in, which tells Google, and erases the account, the
  saved copies of its items, its waits and the messages of its wakes. Queued sends of it end. What a
  send was to say stays sealed in the log, as [forgetting](../core/events-and-forgetting.md) says.
  The page shows the erasure apart from Google's answer, which is confirmed, waiting, refused,
  unknown or never asked, from `accounts.list`.

```ts
// in the apply of google.connect
await kit.uses.accounts.begin(tx, {
  provider: GOOGLE, // its authorize, token and revoke addresses, and its issuer
  client: { id: client.id, secret: kit.uses.clients.seal(client.ref) },
  // openid, email, gmail.modify, calendar.events, calendar.calendarlist.readonly and drive
  scopes: SCOPES,
  params: { access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true' },
  sites: {
    origins: ['https://gmail.googleapis.com', 'https://www.googleapis.com'],
    methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
  },
  returnTo: '/google',
  ...(known === null ? {} : { replaces: known.ref }), // the account that accountID names
});
```

| Event                                           | Subject | Clear                                                    | Sealed                              |
| ----------------------------------------------- | ------- | -------------------------------------------------------- | ----------------------------------- |
| `google.client-set`, `google.client-removed`    | client  | secret ref                                               | client ID                           |
| `google.sign-in-begun`, `google.sign-in-failed` | client  | sign-in ref; when it began, its action and end           |                                     |
| `google.signed-in`                              | account | sign-in ref, digest of the identity, scopes, end, action | address                             |
| `google.account-changed`                        | account | working, failing, ended, off or on, and why              |                                     |
| `google.seen`                                   | an item | account, digest of Google's ID, version                  | Google's IDs, and what a card needs |
| `google.mail-queued`, `google.mail-sent`        | message | account, digest of Google's ID                           | Google's IDs                        |
| `google.polled`                                 | account | the place in the history, when it moves                  |                                     |
| `google.checked`                                | account | each permission: granted, left out or its API off        |                                     |
| `google.call-failed`                            | account | time                                                     |                                     |
| `google.run-told`                               | account | time, the task run's ID, whether the account was broken  |                                     |

`google.seen` copies its account, and is appended only for an item that is new or has changed. A
read is a send with `retry: { kind: 'repeatable' }` and `contacts` alone. It lists `google.seen` in
`recordsUse`, and its `record` appends it. The tables are `google_clients`, `google_sign_ins` (those
still open in your browser), `google_accounts`, `google_told_runs`, `google_items` (looked up by the
digest), `google_places` (each account's place in Gmail's history) and `google_sent` (the threads
the poll has yet to read).

Once a day, `dropOldCopies` calls `tx.dropWords` on each item that nixie last showed more than 90
days ago. The results that quote it stay, and so does its row, so a wait on its thread still hears.
An action that names it gets `unknown-item`. Showing an item again starts its time again, so
`google.seen` is also appended for an unchanged item in the second half of that time.

### The page, and what the assistant hears

One page at `/google`, a `WebModule` that needs `google.list-accounts`. Until a client is set, it
lists the steps in Google's console: a project for this nixie alone, because ending one grant
reaches every client of a project; the three APIs; the consent screen; publishing the app, which
needs a home page and a privacy policy address on a domain you control; and a web client with
nixie's return address to copy. It warns that Google may first say that it hasn't verified the app.
The page shows its web origin too. Then it lists each account with its address, permissions, state
and last success, and the buttons to sign in again, turn off or on, and forget. For a permission
that is missing, it says why and which tools that holds back.

The thread in `news` gets one message, with no wake, when an account breaks, once more after
`google_break_notice` if it is still broken, when it works again, when a grant has 3 days left, and
when you turn an account off or on. The first says why it broke, when it last worked and where to
sign in again. Only when the grant ended does it also name the tools that stop, because the tools of
an account that fails in another way still work. When you forget one, the message says that a Google
account was removed, and not which.

- **When an account works again,** the message counts the calls that failed and the task runs that
  went without it. The `record` of a failed call appends `google.call-failed` while the account is
  broken. `check` lets a read of a broken account through, and its attempt refuses it, so that read
  counts too. A change that `check` refuses appends nothing, so the count leaves it out.
- **As a transcript opens, and at the first turn of each task run,** `statusContext` adds a status
  line for each account that is broken, off or about to end, and nothing while all work. It is a
  `ContextSource`, as memory's is, and runs `google.read-status` for the thread, so a task reads
  only of its own accounts. It runs at each turn, because a task that repeats keeps its transcript
  open between task runs.
- **To tell a task run once,** `google.read-status` finds the `runType` subject in its action's
  cause. For each account it lists there, it appends `google.run-told`, named in `recordsUse`,
  unless that task run already has one for the account. It returns which accounts are new to the
  task run. When `opening` is null, `statusContext` gives only those, as an ordinary block, because
  the loop drops an `isStatus` block then. The count of task runs that went without an account takes
  the events that say it was broken.
- **The status lines come with four rules for the assistant:** tell you about an account when a
  request needs it or you ask; tell you once about a long break, when the news says so; mention an
  ending grant only when it matters to the request or you ask; and say each once in a session.
- **Once a day, and right after a sign-in,** `checkAccounts` makes one cheap read for each
  permission of each account that is on. A quota or server error keeps the last result. It also
  writes down each grant that reaches its end, at that time or at the next start.
- **The last success** of an account is kept in memory, and written with the event that says it
  broke. After a restart, it starts from the last daily check.

### What arrives in the middle

| Arrives                      | What happens                                                                                                                                                                                                                                                                                                                                                        |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| you forget the original mail | A reply that hasn't gone ends. One that is out is still recorded, without its words                                                                                                                                                                                                                                                                                 |
| a pause                      | Sends wait, and the 24 hours go on counting. The poll goes on, and wakes come at the resume                                                                                                                                                                                                                                                                         |
| a crash during a poll        | The place didn't move, so the next poll reads the same mail, and a wait hears each once                                                                                                                                                                                                                                                                             |
| Google is silent             | A read fails and says so. Mail is looked for after 5 minutes, then nixie asks you. An invitation is looked for too, then nixie asks you. A move to the trash asks you at once. A change of labels is tried again with no look, because it does no harm twice. The rest is looked for and tried once more. When Google stays silent through that too, nixie asks you |
| Google names a time to wait  | `retryAfterMs` carries it, for that call or that account's poll alone                                                                                                                                                                                                                                                                                               |

`readAccounts` gives [tasks](tasks.md) the accounts that are on, so a new task is held to them and
an account you connect later never joins it. `check` tells health which account's poll keeps
failing.

## How it's built

The accounts, Gmail, Calendar, Drive and the page are built. The last step is to pass `readAccounts`
to [tasks](tasks.md) as `accounts`, once tasks take that option.

The requests to Google live in the package, under `wire/`, as those of the MCP feature do. The
package has no adapter, because there is no second Google. A raw mail and its header words come from
`libs/mail-text`, which [mail](mail.md) shares, and the form of an address from `libs/place-form`,
which [places](places.md) shares.

These v1 tests move over with their cases, and with `fake-gmail`, `fake-calendar`, `fake-drive` and
`start-fake-google-site.ts`:

- `modules/google/src/gmail`, mainly `run-gmail-send`, `check-gmail-sent`, `build-raw-mail`,
  `collect-addresses`, `decode-header-words` and `poll/`;
- `modules/google/src/calendar`, mainly `run-calendar-create`, `run-calendar-change`,
  `run-calendar-cancel`, `run-calendar-respond` and `pick-event-refusal`;
- `modules/google/src/drive`, mainly `run-drive-create`, `run-drive-change`, `run-drive-trash` and
  `is-same-trash-file`;
- `modules/connections/src`, for forgetting, turning off, the daily check, the counts and the news;
- `apps/server/src/connection`, for the words of the status lines and the news;
- `apps/server/e2e`: `journey-google-off.browser`, `recover-connection-forget`,
  `runtime-gmail-card-edit`, `runtime-gmail-wake-forget` and `runtime-drive-trash`.

New tests cover a wait on a forgotten account, a wait that doesn't hear an account you connect
later, an invitation whose answer is lost and that nixie asks you about, mail that nobody waits for
and that leaves no event, and an answer that arrives before the send is recorded.

These journeys in `bun verify` prove it, against the fake Google. Its actions `connect-google` and
`deliver-gmail`, and the reads `gmail sent`, `calendar written` and `drive files`, are NEW in v2:

- connect an account, turn it off and on, and forget it;
- answer a mail, edit the text on the card, and find your words in the sent mail;
- wait for a sender, deliver a mail and see the wake;
- invite a guest from a card, and make an event with no guest and no card;
- make a file.
