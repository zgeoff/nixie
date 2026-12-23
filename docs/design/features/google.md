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
| You can grant only some permissions, and each tool needs only its own                                                                                             | Kept    |                                                                                                                                                 |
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
| The poll goes on during a pause, and backs off from a minute to an hour while Gmail is silent                                                                     | Kept    |                                                                                                                                                 |
| Tools set, list and cancel wake rules. A caller can wake another task, and cancel any rule                                                                        | Changed | `google.mail-arrived` is a trigger, waited for like any other. Each waiter sets and ends its own                                                |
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
await nixie.act('google.mail-reply', { message: 'gms_7f3a', text: 'Ten works for me.' });
// → { message: 'gms_9c1e', thread: 'gth_2b8d', repliesWakeUntil: '2026-03-09T10:15:00Z' }
//   or { kind: 'choose-account', accounts: [{ account: 'gac_4k2p', address: 'sam@example.org' }] }
//   or { kind: 'read-it-first' }
```

Signing in:

```ts
uses: {
  client: secrets.use({ type: 'client' }), // the client secret, before any account exists
  accounts: secrets.use<GoogleScope>({
    type: 'account',
    sites: GOOGLE_SITES,

    // The service owns the state, the PKCE verifier, the exchange and the tokens
    consent: {                                                                 // NEW
      authorizeURL: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenURL: 'https://oauth2.googleapis.com/token',
      revokeURL: 'https://oauth2.googleapis.com/revoke',
      origins: ['https://accounts.google.com', 'https://oauth2.googleapis.com'],
    },
    onSignedIn: (tx, signedIn) => writeAccount(tx, signedIn),                  // NEW
    onSignInEnded: (tx, ended) => writeNeedsConsent(tx, ended.ref),            // NEW
  }),
}

// What the feature hears, in the transaction that keeps the new secret. No token is in it
interface SignedIn {                                                           // NEW
  readonly ref: string;
  readonly begun: SubjectRef;                           // the sign-in that google.connect began
  readonly identity: { readonly subject: string; readonly email: string };
  readonly scopes: readonly string[];                   // what you granted
}

'google.connect': kit.operation({
  description: 'Connects a Google account, or signs in again to one.',
  input: z.strictObject({ account: field.id('google.account').optional() }),
  output: z.strictObject({ address: z.string(), expiresAtMs: field.time() }),  // the page to open
  impact: (input) => ({
    changesData: true,
    undoable: true,
    destinations: [{ kind: 'host', id: 'accounts.google.com' }],
    widensAccess: input.account === undefined,
  }),
  apply: async (tx, input) => {
    const client = await readClient(tx);

    const page = await kit.uses.accounts.beginSignIn(tx, {                     // NEW
      begun: tx.newSubject('google.sign-in'),
      client: { id: client.id, secret: kit.uses.client.seal(client.ref) },     // NEW a sealed client secret
      scopes: SCOPES,
      again: input.account === undefined ? null : await readAccountRef(tx, input.account),
    });

    return done(page);
  },
}),
```

An action names the saved copy of what nixie read, so the rules and the card see true recipients
without a request of their own:

```ts
'google.mail-reply': kit.operation({
  toolName: 'gmail_reply',
  isOffered: (tx) => readHasScope(tx, 'gmail.modify'),                         // NEW
  check: async (input, tx) => {
    const saved = await readSavedHeaders(tx, input.message);

    return saved === null ? refuse({ kind: 'read-it-first' }) : undefined;
  },
  impact: async (input, tx) => {
    const saved = await readSavedHeaders(tx, input.message);

    return {
      changesData: true,
      undoable: false,
      widensAccess: false,
      destinations: saved.recipients.map((id) => ({ kind: 'address', id })),
      uses: [saved.account],
      effects: ['google.mail-send'],
    };
  },
  send: {
    staleAfterMs: options.staleAfterMs,                                        // NEW
    attempt: async (intent, context) => {
      const live = await gmail.readHeaders(context, intent.message);           // NEW context.network

      if (!isSameRecipients(live, intent.saved)) {
        throw new SendRefusedError('The recipients changed since the card. Read the message again.');
      }

      return gmail.send(context, intent);
    },
    probe: (intent, context) => gmail.findSent(context, intent), // finding none is `unknown`
    settlesWithinMs: 300_000,
    // …
  },
}),
```

Reads such as `google.mail-search` are sends too, with `retry: { kind: 'repeatable' }` and the host
as destination. When Google stays silent they end as failed, and never ask you.

```ts
// Which account, when the call names none: those on, with the scope, inside what the caller is held to
const usable = await readUsableAccounts(tx, tx.action.onlyUses); // NEW onlyUses

// Off: `check` refuses a new call and says where to turn it on. A queued attempt reads the account
// before its first request, and sends nothing
if (await context.read((tx) => readIsOff(tx, intent.account))) {
  throw new SendRefusedError('You turned this account off.');
}

kit.worker({
  name: 'poll-mail',
  everyMs: options.pollEveryMs, // 2 minutes
  runsWhileHeld: true, // it brings in mail and wakes nobody
  reaches: (tx) => readPolledAccounts(tx), // NEW
  work: (context) => pollEachAccount(context), // one account's failure backs off that account alone
});
```

- **Trigger:** `google.mail-arrived`, which matches an account, senders, subject text, a thread, or
  answers to a sent mail. Gmail can replace a Message-ID, so the attempt that sends also reads the
  thread it joined, and the record fires for a reply that beat it.
- **Subjects:** `account`, `sign-in`, `message`, `mail-thread`, `draft`, `event` and `file`. Each
  outside thing gets a short ID when nixie first shows it, and its record names the account.
- **Events:** the client set and removed; an account connected, renewed, broken, off, on and
  forgotten; a copy saved of what nixie read; each write's outcome; and the cursor moved.
- **Tables:** `google_accounts` (identity digest, scopes, state), `google_seen` (outside ID,
  account, version) and `google_cursors`. An address is in a sealed payload.
- **Ports for the distribution:** `readUserAddresses`, which [mail](mail.md) and the rules take for
  `@owner`. An account that is off still counts until it is forgotten.
- **Rules:** the standard distribution asks before mail to an address no rule covers and before a
  move to trash. The feature holds no such choice.

## Needs from the core

- **Secrets:** a browser sign-in that the service owns from start to stored token, with the client
  secret sealed, the account's identity and the scopes handed over, and word when a sign-in ends and
  when a grant is about to.
- **Web server package:** one address for every feature's return from an outside sign-in, tied to
  the device session that began it.
- **Kernel, sends:** the network inside an attempt, an end time, and a repeatable read that fails
  quietly.
- **Kernel, workers:** a poll of a changing list of accounts, each ruled on by itself.
- **Kernel, operations:** an operation offered only while some account can use it, and the caller's
  own limits readable in `check`, `impact` and `apply`.
- **Kernel, questions:** the asker is told what you changed on a card.
- **Threads:** the wait set for whoever asked, as in [mail](mail.md#needs-from-the-core), and a wait
  that keeps the accounts its waiter is held to.
- **Agent and tool surface:** tools loaded on demand. Google brings about 25.
- **Agent:** a picture in a result, for an attachment or a Drive file.
- **Passkeys:** a tap that approves `google.connect` and `google.turn-on`, by the distribution's
  configuration.

## Open choices

None.
