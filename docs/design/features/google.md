# Google

You connect one or more Google accounts, and the assistant reads and acts in Gmail, Calendar and
Drive as the account it names. You can turn an account off, connect it again or forget it. nixie's
own mailbox is a separate feature, [mail](mail.md).

## Behaviours

| v1                                                                                                                                                                | v2      | Why it differs                                                                                                                                  |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| **Accounts**                                                                                                                                                      |         |                                                                                                                                                 |
| You register an OAuth client of your own, then connect accounts through Google's consent page                                                                     | Kept    |                                                                                                                                                 |
| A return from Google works once, for the device session that started it, until it runs out                                                                        | Kept    |                                                                                                                                                 |
| Adding an account takes a passkey tap when Google sends you back. Signing in again to a known account takes none                                                  | Changed | A tap approves an action, and the return from Google isn't one. The tap approves `google.connect` before you leave, and covers that one sign-in |
| Signing in again keeps the account's ID, and is refused for a different Google account                                                                            | Kept    |                                                                                                                                                 |
| You can grant only some permissions, and each tool needs only its own. A daily check brings a tool back once its API is on again                                  | Kept    |                                                                                                                                                 |
| Once a day, at a fixed time, nixie tries each permission again and clears one that works. A server or quota error changes nothing                                 | Kept    |                                                                                                                                                 |
| The assistant is told when an account breaks and again 2 days later, when a grant is within 3 days of its end, and when an account is turned off or on            | Kept    | The 2 days are an option                                                                                                                        |
| When an account works again, it hears which calls failed and which task runs went without it                                                                      | Kept    |                                                                                                                                                 |
| `connection.list` lists the accounts, their services and their state                                                                                              | Kept    | `google.list-accounts`                                                                                                                          |
| Turning an account off stops the next request, so a job of several stops halfway                                                                                  | Changed | What has begun finishes                                                                                                                         |
| A queued action that starts while its account is off sends nothing. A new call hears that it is off, and where to turn it on                                      | Kept    |                                                                                                                                                 |
| Turning one back on takes a tap                                                                                                                                   | Kept    |                                                                                                                                                 |
| Forgetting an account blocks it, revokes the grant, erases it with its waits and the words of its wakes, and reports whether Google confirmed                     | Kept    |                                                                                                                                                 |
| The OAuth client can go only when no account or open sign-in uses it                                                                                              | Kept    |                                                                                                                                                 |
| With Google gone from the settings, queued actions and held matches stay, and go on once it returns                                                               | Kept    |                                                                                                                                                 |
| With one usable account the call needn't name it. With several, the assistant gets the choices                                                                    | Kept    |                                                                                                                                                 |
| A task can be held to some accounts, and never learns of the others. That holds for what it waits for too                                                         | Kept    |                                                                                                                                                 |
| **Gmail**                                                                                                                                                         |         |                                                                                                                                                 |
| Search, read in parts, and read an attachment as text or a picture                                                                                                | Kept    |                                                                                                                                                 |
| Change labels on whole threads, and make a missing label                                                                                                          | Kept    |                                                                                                                                                 |
| Write a draft, send a new mail, reply to one or all, and send a draft, with Cc, Bcc and HTML                                                                      | Kept    |                                                                                                                                                 |
| A reply can name any message. Its recipients come from Gmail before the card, and a change to them since the card stops it                                        | Changed | It names a message that nixie has read or found, so the rules and the card judge a saved copy. The live check stays                             |
| A draft that changed since the card sends nothing                                                                                                                 | Kept    |                                                                                                                                                 |
| You can edit the subject and text of a new mail, and the text of a reply. A stored draft can't be edited. A changed text drops the HTML                           | Kept    |                                                                                                                                                 |
| A poll every 2 minutes wakes work for matching mail, and a reply wakes whoever sent the mail. It skips sent mail, drafts, spam and trash                          | Kept    | The time is an option                                                                                                                           |
| The poll goes on during a pause, and backs off from a minute to an hour while Gmail is silent                                                                     | Kept    | Each account backs off alone, and no sooner than Gmail asks                                                                                     |
| Tools set, list and cancel wake rules. A caller can wake another task, and cancel any rule                                                                        | Kept    | The same three tools serve every trigger, and Google offers `google.mail-arrived`                                                               |
| **Calendar**                                                                                                                                                      |         |                                                                                                                                                 |
| List calendars, list events between two times, and read an event                                                                                                  | Kept    |                                                                                                                                                 |
| Create, change and cancel an event. Those that email guests are separate tools                                                                                    | Kept    |                                                                                                                                                 |
| The guests are destinations. A guest added since the card stops the change                                                                                        | Kept    |                                                                                                                                                 |
| Answer an invitation, with the organizer as destination                                                                                                           | Kept    |                                                                                                                                                 |
| **Drive**                                                                                                                                                         |         |                                                                                                                                                 |
| Search, and read Docs, the first tab of Sheets, Slides, text and pictures, up to 25 MiB. A later part is refused once the file changed                            | Kept    |                                                                                                                                                 |
| Create a Doc or a text file, shared with nobody                                                                                                                   | Kept    |                                                                                                                                                 |
| Replace the content of a private Doc or text file, or rename it. Shared and trashed files are refused                                                             | Kept    |                                                                                                                                                 |
| Move one private file to trash, unless anything on the card changed                                                                                               | Kept    |                                                                                                                                                 |
| **Unknown outcomes**                                                                                                                                              |         |                                                                                                                                                 |
| A check follows each unknown write, by a mark such as a Message-ID, or by reading the labels, the event or your answer. A move to trash has none, so nixie asks   | Kept    |                                                                                                                                                 |
| When the check finds nothing, drafts, Drive changes and calendar changes that email nobody are tried again. Mail, and calendar changes that email guests, ask you | Kept    | The probe answers `missing` for the first group and `unknown` for the second                                                                    |
| For mail, Calendar and Drive, finding nothing counts only 5 minutes after the attempt                                                                             | Kept    |                                                                                                                                                 |

## In code

One feature owns the accounts and all three services, because the services share an account.
`toolName` keeps the names the model knows, such as `gmail_send`.

```ts
await act('google.mail-reply', { message: 'gms_7f3a', text: 'Ten works for me.' });
// → { message: 'gms_9c1e', thread: 'gth_2b8d', replyWakes: true }
//   or { kind: 'choose-account', accounts: [{ account: 'gac_4k2p', address: 'sam@example.org' }] }
//   or { kind: 'read-it-first' }
```

Signing in. The secrets service owns the state, the exchange and the tokens:

```ts
uses: {
  clients: secrets.use({ type: 'client' }), // your OAuth client's secret
  accounts: secrets.signIns.use({
    type: 'account',
    onSignedIn: writeAccount, // { ref, account, scopes, endsAtMs }. A known account keeps its ID
    onFailed: writeSignInFailed,
    onChanged: writeAccountState, // working, failing or ended, and the news for the assistant
  }),
  // messages, triggers and files, as in mail
}

'google.connect': kit.operation({
  description: 'Connects a Google account, or signs in again to one.',
  input: z.strictObject({ account: field.id('google.account').optional() }),
  output: z.strictObject({ authorizeURL: z.string(), expiresAtMs: field.time() }),
  secret: { output: ['authorizeURL'] },
  impact: (input) => ({
    changesData: true,
    undoable: true,
    widensAccess: input.account === undefined, // so signing in again takes no tap
    destinations: [],
    contacts: [TOKEN_SITE, GMAIL, CALENDAR, DRIVE], // what the sign-in, the poll and the check reach
  }),
  apply: async (tx, input) => {
    const client = await readClient(tx);

    const { authorizeURL, expiresAtMs } = await kit.uses.accounts.begin(tx, {
      provider: GOOGLE, // its authorize, token and revoke addresses, and its issuer
      client: { id: client.id, secret: kit.uses.clients.seal(client.ref) },
      scopes: SCOPES,
      params: { access_type: 'offline', prompt: 'consent' },
      sites: { origins: [GMAIL, CALENDAR, DRIVE], methods: METHODS, placement: BEARER },
      returnTo: '/settings/google',
      ...(await readReplaced(tx, input.account)), // { replaces: ref } for a known account
    });

    return done({ authorizeURL, expiresAtMs });
  },
}),
```

An action names the saved copy of what nixie read, so the rules and the card see the recipients
without a request of their own:

```ts
'google.mail-reply': kit.operation({
  toolName: 'gmail_reply',
  isOffered: (tx) => readHasScope(tx, 'gmail.modify'), // hides the tool
  check: refuseUnusable, // no account, no scope, account off, several accounts, or read-it-first
  impact: async (input, tx) => {
    const saved = await readSavedHeaders(tx, input.message);

    return {
      changesData: true,
      undoable: false,
      widensAccess: false,
      destinations: saved.recipients.map((id) => ({ kind: 'address', id })),
      contacts: [GMAIL],
      uses: [saved.account],
      effects: ['google.mail-send'],
    };
  },
  apply: writeReplyQueued, // setForAsker, as in mail. No HTML when tx.action.edits holds the text
  send: {
    intent: replyIntent,
    retry: { kind: 'never' },
    startBeforeMs: (_intent, times) =>
      (times.approvedAtMs ?? times.queuedAtMs) + options.sendWithinMs,
    attempt: async (intent, context) => {
      if (await context.read((tx) => readIsOff(tx, intent.account))) {
        throw new SendRefusedError('You turned this account off.');
      }

      const secret = kit.uses.accounts.seal(intent.ref);
      const live = await gmail.readHeaders(context, secret, intent.message);

      if (!isSamePeople(live.recipients, context.destinations)) {
        throw new SendRefusedError('The recipients changed since the card. Read the message again.');
      }

      return gmail.send(context, secret, intent); // → { messageID, threadID }
    },
    probe: findSentReply, // landed by its Message-ID, else unknown, which asks you
    foundID: (sent) => sent.messageID,
    settlesWithinMs: 300_000,
    record: writeReplySent, // endForAsker or stopForAsker, as in mail
  },
}),
```

- **Reads** such as `google.mail-search` are sends too, with `retry: { kind: 'repeatable' }` and
  `contacts` alone. The deployment's `whenUnknown.read` says how one that Google never answers ends.
- **Changes that email nobody** answer `missing` from the probe when the check finds nothing, so
  they are tried again. A move to trash has no probe. An event's guests are destinations, so its
  attempt reads them again and compares, as a reply does.
- **A refusal that names a time** passes it on as `retryAfterMs`, and nixie waits at least that
  long. The poll waits it out for that account alone. When every account waits, the round throws an
  error that carries the shortest `retryAfterMs`, and the next round waits at least that long.
- **A release without the feature:** its queued sends wait at the step they are at.

```ts
// Which account, when the call names none: those on, with the scope, inside what the caller is held to
const usable = await readUsableAccounts(tx, tx.action.onlyUses);

kit.worker({
  name: 'poll-mail',
  everyMs: options.pollEveryMs, // 2 minutes
  runsWhileHeld: true, // it brings in mail, and wakes nobody until you resume
  reaches: (tx) => readPolledPlaces(tx), // → [{ origin: GMAIL, coveredBy: account.connectedBy }, …]
  work: (context) => pollEachAccount(context), // skips one that is off, or is waiting out a failure
});

await kit.uses.triggers.fire(tx.wired, 'mail-arrived', {
  atMs: message.receivedAtMs,
  uses: [account], // a wait that is held to another account hears nothing
  isMatch: (match) => isMessageMatch(match, message),
  message: { key: message.id, value: { message: message.id }, copies: [message.subject, account] },
});
```

- **Trigger:** `google.mail-arrived` matches an account, senders, subject text, a thread, or answers
  to a sent mail. Its `readCopies` returns the account, so forgetting one ends its waits.
- **A reply that comes before the send is recorded:** Gmail can replace a Message-ID, so only the
  thread that Gmail names ties the two. `record` looks for mail already stored in that thread, and
  fires for it.
- **State of an account:** a second worker checks each account's permissions once a day, sends the
  word 2 days after an account broke, and the word 3 days before a grant ends. The news goes to the
  thread that the distribution names in `readHomeThreadID`.
- **Turning off and forgetting:** `google.turn-off` changes the account's state alone, so its waits
  stay. `google.turn-on` widens access. `google.forget-account` removes the sign-in, which tells
  Google, and forgets the account. `google.list-accounts` then says whether Google confirmed, from
  the removals that the secrets service lists.
- **Subjects:** `account`, `message`, `mail-thread`, `draft`, `event` and `file`. Each outside thing
  gets a short ID when nixie first shows it, and its record copies the account.
- **Events:** the client set and removed; an account connected, broken, working, off, on and
  forgotten; a copy saved of what nixie read; each write's outcome; and the cursor moved.
- **Tables:** `google_accounts` (identity digest, scopes, state, last check), `google_seen` (outside
  ID, account, version) and `google_cursors`. An address is in a sealed payload.
- **For the distribution:** `readOwnPlaces`, your addresses for the [places feature](places.md),
  which fills `@owner`. An account that is off still counts until it is forgotten. `check` tells
  health which account's poll keeps failing.
- **Rules:** the standard distribution asks before mail to an address no rule covers and before a
  move to trash. The feature holds no such choice.

## The core designs it uses

- [Browser sign-ins](../core/browser-sign-ins.md) and [secrets](../core/secrets.md): the sign-in,
  the sealed client secret, and a request sent again after a renewal.
- [The web server](../core/web-server.md): the one return address.
- [Sends](../core/sends.md) and [outside access](../core/outside-access.md): attempts, probes, and
  recipients apart from Google's own sites.
- [The network of background work](../core/background-network.md): the poll and the daily check.
- [Threads and triggers](../core/threads-and-triggers.md): waits, held to the waiter's accounts.
- [Kernel actions](../core/kernel-actions.md): `onlyUses` and `isOffered`.
- [Cards and answers](../core/cards-and-answers.md): the edits, for `apply` and for whoever asked.
- The `tool-surface` design: about 25 tools, loaded by a search.
- [Files](../core/files.md) and [pictures for the model](../core/agent-pictures.md): attachments and
  Drive pictures, in fields marked `isShown`.
- [Devices and taps](../core/devices-and-taps.md): the tap for `google.connect` and
  `google.turn-on`, set by the distribution.
- [Health and logs](../core/health-and-logs.md): `check`.

## Open choices

- **How does a read end when Google never answers?** v1 ends it as failed and asks nobody. The
  sketch uses the deployment's setting, which the standard distribution ships as `'ask'` until
  [decision 0019](../../decisions/0019-never-retry-a-possibly-sent-action-blindly.md) changes.
