# Google

You connect one or more Google accounts, and the assistant works in your Gmail, Calendar and Drive.
It reads and searches them, answers mail, keeps your calendar and writes files, and your rules
decide each change. New mail stays silent unless the assistant asked to hear about it. You can turn
an account off, turn it on again or forget it. nixie never copies your mailbox. The assistant's own
address is a separate feature, [mail](mail.md).

## The feature at a glance

```ts
// The assistant, in the conversation
await act('google.mail-search', { query: 'from:sam@example.org invoice' });
// → { accountID, messages: [{ messageID, threadID, from, subject, atMs, snippet, … }], next }
await act('google.mail-reply', { messageID, text: 'Ten works for me.' });
// → { messageID, threadID, replyWakes: true }, once a rule or your card lets it go
await act('threads.wait', {
  when: { on: 'google.mail-arrived', match: { from: ['@library.example'] } },
});

// You, on the page. The browser then opens Google's own page.
await you.act('google.connect', {}); // → { authorizeURL, expiresAtMs }
```

```ts
// modules/google. Everything on this page is NEW unless a comment names its owner.
export function createGoogle(options: GoogleOptions) {
  const kit = defineFeature<GoogleTables>()({
    name: 'google',
    subjects: {
      client: { shortIDPrefix: 'gcl', neverForgotten: true },
      account: { shortIDPrefix: 'gac', neverForgotten: true }, // forget-account ends the grant too
      message: { shortIDPrefix: 'gms' },
      thread: { shortIDPrefix: 'gth' },
      draft: { shortIDPrefix: 'gdr' },
      event: { shortIDPrefix: 'gev' },
      file: { shortIDPrefix: 'gfi' },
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
      }),
      due: timers.use({ onDue: writeAccountNews }), // 2 days after a break, 3 days before an end
      files: files.use(),
      html: sandboxes.disposable({
        name: 'html',
        image: options.htmlImage,
        limits,
        network: 'none',
      }),
    },
  });

  const workers = [pollMail, dropOldCopies];
  const feature = kit.feature({ about, operations, projections, workers });

  return { feature, readOwnPlaces, readAccounts, check };
}

interface GoogleOptions {
  news: { threadID: string }; // who hears that an account broke, as the rules feature takes it
  returnURL: string | null; // buildSignInReturnURL(origin), for the page to show
  tagLinks: WiredPort<[action: ActionOrigin, text: string], string>; // web fetch's link IDs
  htmlImage: string;
  pollEveryMs: number; // 2 minutes
  replyWakeMs: number; // 7 days
  sendWithinMs: number; // 24 hours
  keepSeenMs: number; // 90 days
}
```

| Who may call it   | Operations, each `google.…`                                                                                                                                         |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| you               | `read-setup`, `set-client`, `remove-client`, `connect`, `turn-off`, `turn-on`, `forget-account`                                                                     |
| you and `threads` | `list-accounts`                                                                                                                                                     |
| `threads`         | `mail-search`, `mail-read`, `mail-read-attachment`, `mail-label`, `mail-draft`, `mail-send`, `mail-reply`, `mail-send-draft`, and the trigger `google.mail-arrived` |
| `threads`         | `calendar-list`, `calendar-list-events`, `calendar-read-event`, `calendar-create-event`, `calendar-change-event`, `calendar-cancel-event`, `calendar-respond`       |
| `threads`         | `drive-search`, `drive-read`, `drive-create`, `drive-change`, `drive-trash`                                                                                         |

`threads` is the conversation and tasks, as in the capabilities table. `NIXIE_TRIGGERS` lists the
trigger too. The distribution also writes the rules:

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
// Mail, and events with guests, go unasked only to people you know. That one rule also covers texts
// and the assistant's own mail, and arrives with the lists of the places feature. Any other asks.

// apps/nixie, build-nixie-features.ts
const google = createGoogle({
  news: { threadID: CONVERSATION_THREAD_ID },
  returnURL: origin === null ? null : buildSignInReturnURL(origin),
  tagLinks: web.tagLinks,
  // …the image and the four times
});
createPlaces({ own: [google.readOwnPlaces, …] }); // your Google addresses count as yours
createHealth({ checks: [google.check, …] });
```

## What changes from v1, and why

- **An action names what nixie has shown before.** A reply takes the ID of a message from a search,
  a read or a wake. The rules and the card need the recipients before nixie may contact Google, so
  they read them from a saved copy. The attempt still compares them with Google's, and sends nothing
  when they differ.
- **nixie keeps the facts of each item it showed.** That is what a card needs: the people, the
  subject or title, the times and the version, and never the body of a mail or a file. Only a draft
  that nixie wrote keeps its words, for its card. The words go 90 days after nixie last showed the
  item. v1 kept nothing, and asked Google before each card.
- **A lost answer about a move to the trash no longer asks you.** nixie reads the file again, and is
  done when the file is in the trash.
- **The passkey tap for a new account comes before you leave for Google.** The return from Google is
  no action of yours, so it can't take a tap. v1 opened a page to finish the connection.
- **What has begun finishes when you turn an account off.** Nothing new starts. v1 stopped a job of
  several requests halfway, which left it half done.
- **Mail that hasn't gone 24 hours after your yes is dropped**, and whoever asked hears so. v1 sent
  it however late. The time counts from the request when no card was needed. A calendar change has
  no end time, as in v1.
- **Each mail arrives as a message of its own.** The first wakes at once, and one wake covers the
  rest of the window. Forgetting one mail then removes only that one. v1 joined them into one text.
- **The wait for an answer counts its 7 days from when nixie knows that the mail went**, so it
  outlasts a question to you about it. v1 counted from the first attempt.

Everything else stays as in v1. These are easy to miss:

- An arrival fires only for mail that Gmail puts outside sent, drafts, spam and trash. An approved
  reply still goes after you move its original to spam.
- The first poll of an account reads no old mail.
- Signing in again keeps the account's ID, and Google's answer for another account is refused.
- The card of a mail shows that an answer will wake whoever sent it, so one yes covers both.
- A label that doesn't exist is made when added, and skipped when removed.

### What shouldn't come along

- **Separate tools for an event with guests.** v1 needed two for each change, because a tool's
  effect was fixed. In v2 each action says whom it reaches, so one tool does both.
- **The daily check of each permission.** It made four requests for each account to see whether an
  API was switched on in your Google project. A call to an API that is off now says so, with
  Google's link, and works once you switch it on.
- **Counts of the calls and task runs that a broken account cost.** Each of them already heard its
  own refusal. So the news when an account works again is one sentence.
- **The list of broken accounts at the start of every conversation and task run.** The assistant
  hears of a break when it happens, and a call to a broken account says what to do.
- **Three wake tools of Gmail's own.** Every trigger shares one set.
- **IDs with the account inside**, such as an account, a dot and Gmail's ID. A short ID already
  belongs to one account.

## Choices only you can make

- **When Google's answer about an invitation is lost, should nixie ask you or try again?** v1 asks,
  because a second try could email the guests twice. I'd try again. Google refuses a second event
  under the same ID, and each change leaves a mark on the event, so nixie can tell that the first
  try worked, and the guests get one email. This covers changing, cancelling and answering too.

## The detail a builder needs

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
| `sign-in-again`  | the grant ended                                                                           |
| `not-granted`    | you left this permission out on Google's page                                             |
| `unknown-item`   | nixie never showed it, dropped its copy, or you forgot it. The assistant searches again   |
| `mixed-accounts` | the items belong to two accounts                                                          |

Each action names its account in `uses`, so an account outside a task's own is denied, and no
refusal lists it. `isOffered` hides a tool until an account that is on has its permission. An
attempt reads the account's state again, and throws `SendRefusedError` when it is off or gone.

### Gmail

| Operation (tool)                                 | Input                                                                                            | Notes                                                                                                                                      |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `mail-search` (`gmail_search`)                   | `query` to 1,000 characters, `limit` 1 to 50 (20), `after`                                       | A message has its IDs, people, subject, time, snippet, labels, `isUnread` and `hasAttachments`. `after` needs the same `accountID`         |
| `mail-read` (`gmail_read`)                       | `messageID`, `part`                                                                              | Text in parts, with links as link IDs. HTML is turned into text in the sandbox when the mail has no plain text. Lists up to 50 attachments |
| `mail-read-attachment` (`gmail_read_attachment`) | `messageID`, `attachment`, `part`                                                                | Text in parts, or a picture in `field.file({ isShown: true })`. Up to 25 MiB. Other types are refused                                      |
| `mail-label` (`gmail_label`)                     | `threadIDs` 1 to 50, `add` and `remove` up to 20 each                                            | Undoable                                                                                                                                   |
| `mail-draft` (`gmail_draft`)                     | as `mail-send`, or `messageID` to answer                                                         | Returns `draftID`                                                                                                                          |
| `mail-send` (`gmail_send`)                       | `to`, `cc`, `bcc` (20 in all), `subject` to 989, `text` to 100,000, `html`, `files`, `replyWake` | Up to 10 files and 25 MiB in all. `replyWake` is a time from `1m` to `3650d`, or `off`                                                     |
| `mail-reply` (`gmail_reply`)                     | `messageID`, `replyAll`, `text`, `html`, `files`, `replyWake`                                    | Goes to Reply-To, or else From. An answer to your own mail goes to its To. Your own address is left out, and nobody left is refused        |
| `mail-send-draft` (`gmail_send_draft`)           | `draftID`, `replyWake`                                                                           | Refused when a digest of the draft no longer fits its card                                                                                 |

The last three share one body and one effect, `google.mail-send`, so one rule covers them:

```ts
const mailSend = {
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
      effects: ['google.mail-send'],
    };
  },
  describe, // "Reply to sam@example.org about Saturday." The account and the reply wake are lines
  apply, // appends google.mail-queued, sets the reply wake with setForAsker, and sends the intent
  send: {
    intent: mailIntent,
    retry: { kind: 'never' },
    startBeforeMs: (_intent, times) =>
      (times.approvedAtMs ?? times.queuedAtMs) + options.sendWithinMs,
    settlesWithinMs: 300_000, // Gmail's search can lag
    attempt, // refuses when the live recipients or the draft differ from context.destinations
    probe, // landed when Gmail has the Message-ID that nixie made from the send's key, else unknown
    foundID: (sent) => sent.googleMessageID,
    record, // appends google.mail-sent, then endForAsker, or stopForAsker when nothing went
  },
};
```

- You can edit the subject and the text of a new mail, and the text of a reply. Changing the text
  drops the HTML, by `clears`. A stored draft can't be edited on its card.
- Gmail can replace a Message-ID and keep the old one in `X-Google-Original-Message-ID`. So the
  probe searches for the ID, then reads up to 200 sent mails since 10 minutes before the attempt.
- An address is compared in lower case and in one Unicode form (NFC). The feature writes each
  destination, saved recipient, own place and wait's sender that way.

### Mail that wakes

```ts
const mailArrivedTrigger = {
  match: z.strictObject({
    accountID: field.id('google.account').optional(), // left out: each account the waiter may use
    from: z.array(z.string()).min(1).optional(), // an address, or @library.example for its domain
    subject: z.string().min(1).optional(), // part of it, in any case
    threadID: field.id('google.thread').optional(),
    answers: field.id('google.message').optional(), // a mail that nixie sent, for the reply wake
  }),
  whileRunning: 'count',
  message: mailArrived, // { messageID, from, subject }, both texts as outside text
};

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
- A wait hears only the accounts that its thread was held to when it was set. A task that was given
  only some tools hears mail when its list names `google.mail-arrived`. It needs no Gmail tool to
  hear the sender and the subject, and needs one to read more.
- **The poll** has one place in Gmail's history for each account, reads all pages before it moves,
  and waits out a failing account alone, from 1 minute up to 1 hour or as long as Google asks. When
  Gmail has dropped that history, it takes a new place, then reads recent mail with a 10-minute
  overlap. It uses `runsWhileHeld: 'paused'`, so it goes on in a pause and waits in a restored
  store. Its `reaches` is Gmail, `coveredBy` the action that connected the account.
- **An answer that beats nixie's own record of a sent mail** has no thread to match yet. So the
  first poll after `google.mail-sent` reads that thread once, and fires for what is in it. A wait
  hears one key once, so nothing arrives twice.

### Calendar

| Operation (tool)                                  | Input                                                                                                          | Notes                                                                                                        |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `calendar-list` (`calendar_list_calendars`)       | none                                                                                                           | Google's own ID for each, which the next tools take                                                          |
| `calendar-list-events` (`calendar_list_events`)   | `calendar` (`primary`), `from`, `to`, `query`, `limit` 1 to 100 (25), `after`                                  | A repeating event comes as single events                                                                     |
| `calendar-read-event` (`calendar_read_event`)     | `eventID`                                                                                                      | Notes cut at 20,000 characters                                                                               |
| `calendar-create-event` (`calendar_create_event`) | `calendar`, `title` to 1,000, `start`, `end`, `location` to 1,000, `description` to 20,000, `guests` up to 100 | Google's event ID is made from the send's key, and Google refuses a second event with it                     |
| `calendar-change-event` (`calendar_change_event`) | `eventID`, any field above, `addGuests`, `removeGuests`                                                        | `start` and `end` go together. Refuses when nothing would change. The card shows each field before and after |
| `calendar-cancel-event` (`calendar_cancel_event`) | `eventID`                                                                                                      | An event that is gone already counts as done                                                                 |
| `calendar-respond` (`calendar_respond`)           | `eventID`, `answer`: accepted, declined or tentative                                                           | The organizer is the destination                                                                             |

- A time is RFC 3339 with an offset, or a date for a whole day.
- The guests are destinations, both the saved ones and those added or removed. Your own address is
  left out. An action that emails somebody has the one effect `google.calendar-invite`. With no
  guests, Google emails nobody, and the action keeps its own name as its effect.
- `not-organizer`, `cancelled`, `not-invited` and `no-organizer` refuse before a card.
- Each write uses `retry: { kind: 'with-key', windowMs: 604_800_000 }` and has no probe. An attempt
  reads the event first. It is done when the event holds the mark of this action, the answer or the
  cancellation. Otherwise it compares the guests with `context.destinations`, refuses when they
  differ, and writes with `If-Match`. When Google answers 412, the event changed since, so the
  attempt reads it again from the start. The mark is a private property that guests can't see. When
  its tries run out, nixie asks you.

### Drive

| Operation (tool)                | Input                                                            | Notes                                                                                                                                                                           |
| ------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `drive-search` (`drive_search`) | `query`, `folderID` or both, `limit` 1 to 100 (20), `after`      | Newest first, without the trash                                                                                                                                                 |
| `drive-read` (`drive_read`)     | `fileID`, `part`, `version`                                      | A Doc as Markdown, the first sheet as CSV, slides as text, and text or a picture up to 25 MiB. A later part needs `version`, and is refused once it moved                       |
| `drive-create` (`drive_create`) | `name` to 255, `text` to 1,000,000, `as`: `google_doc` or `text` | A file at the top of My Drive, shared with nobody. Returns its link                                                                                                             |
| `drive-change` (`drive_change`) | `fileID`, `name`, `text`                                         | Replaces the whole text. Refuses a file that is shared, in the trash or of another type, and looks again just before the upload                                                 |
| `drive-trash` (`drive_trash`)   | `fileID`                                                         | One private file of yours, and no folder. Refused when its name, folder, type or version differs from the card. `undoable: false`, so it asks, because Google empties the trash |

A change and a move to the trash use `with-key`, as Calendar does: the file holds the action's mark,
or is in the trash. A new file and a new draft have no ID to read, so a probe looks for the mark
after 5 minutes. It answers `missing` when it finds none, and nixie makes the file again. At worst
you have two private copies.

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
  saved copies of its items, its waits and the messages of its wakes. Queued sends of it end. The
  page shows whether Google confirmed, from `accounts.list`.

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

| Event                                        | Subject | Clear                                                    | Sealed                              |
| -------------------------------------------- | ------- | -------------------------------------------------------- | ----------------------------------- |
| `google.client-set`, `google.client-removed` | client  | secret ref                                               | client ID                           |
| `google.signed-in`                           | account | sign-in ref, digest of the identity, scopes, end, action | address                             |
| `google.account-changed`                     | account | working, failing, ended, off or on, and why              |                                     |
| `google.seen`                                | an item | account, digest of Google's ID, version                  | Google's IDs, and what a card needs |
| `google.mail-queued`, `google.mail-sent`     | message | account, digest of Google's ID                           | Google's IDs                        |
| `google.polled`                              | account | the place in the history, when it moves                  |                                     |

`google.seen` copies its account, and is appended only for an item that is new or has changed. A
read is a send with `retry: { kind: 'repeatable' }` and `contacts` alone. It lists `google.seen` in
`recordsUse`, and its `record` appends it. The tables are `google_accounts`, `google_items` (looked
up by the digest) and `google_sent` (the threads the poll has yet to read).

Once a day, `dropOldCopies` calls `tx.dropWords` on each item that nixie last showed more than
`keepSeenMs` ago. The results that quote it stay, and so does its row, so a wait on its thread still
hears. An action that names it gets `unknown-item`. Showing an item again starts its time again, so
`google.seen` is also appended for an unchanged item in the second half of that time.

### The page, and what the assistant hears

One page at `/google`, a `WebModule` that needs `google.list-accounts`. Until a client is set, it
lists the steps in Google's console: a project, the three APIs, the consent screen, publishing the
app, and a web client with nixie's return address to copy. Then it lists each account with its
address, permissions and state, and the buttons to sign in again, turn off or on, and forget.

The thread in `news` gets one message, with no wake, when an account breaks, 2 days later if it is
still broken, when it works again, when a grant has 3 days left, and when you turn an account off or
on. When you forget one, the message says that a Google account was removed, and not which.

### What arrives in the middle

| Arrives                      | What happens                                                                                               |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------- |
| you forget the original mail | A reply that hasn't gone ends. One that is out is still recorded, without its words                        |
| a pause                      | Sends wait, and the 24 hours go on counting. The poll goes on, and wakes come at the resume                |
| a crash during a poll        | The place didn't move, so the next poll reads the same mail, and a wait hears each once                    |
| Google is silent             | A read fails and says so. Mail is looked for after 5 minutes, then nixie asks you. The rest is tried again |
| Google names a time to wait  | `retryAfterMs` carries it, for that call or that account's poll alone                                      |

`readAccounts` gives [tasks](tasks.md) the accounts that are on, so a new task is held to them and
an account you connect later never joins it. `check` tells health which account's poll keeps
failing.

## How it's built

Nothing is built yet. The core has everything the feature needs. Build it in this order, each step
working alone:

1. **Accounts:** the client, the sign-in, the page, the news and `check`.
2. **Gmail:** the reads, then the changes, then the trigger and the poll.
3. **Calendar**, then **Drive**.

The requests to Google live in the package, under `wire/`, as those of the MCP feature do. The
package has no adapter, because there is no second Google.

These v1 tests move over with their cases, and with `fake-gmail`, `fake-calendar`, `fake-drive` and
`start-fake-google-site.ts`:

- `modules/google/src/gmail`, mainly `run-gmail-send`, `check-gmail-sent`, `build-raw-mail`,
  `collect-addresses`, `decode-header-words` and `poll/`;
- `modules/google/src/calendar`, mainly `run-calendar-create`, `run-calendar-change`,
  `run-calendar-cancel`, `run-calendar-respond` and `pick-event-refusal`;
- `modules/google/src/drive`, mainly `run-drive-create`, `run-drive-change`, `run-drive-trash` and
  `is-same-trash-file`;
- `modules/connections/src`, for forgetting, turning off and the news;
- `apps/server/e2e`: `journey-google-off.browser`, `recover-connection-forget`,
  `runtime-gmail-card-edit`, `runtime-gmail-wake-forget` and `runtime-drive-trash`.

New tests cover a wait on a forgotten account, a retried invitation that emails once, mail that
nobody waits for and that leaves no event, and an answer that arrives before the send is recorded.

These journeys in `bun verify` prove it, against the fake Google. Its actions `connect-google` and
`deliver-gmail`, and the reads `gmail sent`, `calendar written` and `drive files`, are NEW in v2:

- connect an account, turn it off and on, and forget it;
- answer a mail, edit the text on the card, and find your words in the sent mail;
- wait for a sender, deliver a mail and see the wake;
- invite a guest from a card, and make an event with no guest and no card;
- make a file.
