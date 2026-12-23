# Google

You connect one or more Google accounts, and the assistant reads and acts in Gmail, Calendar and
Drive as the account it names. You can turn an account off, connect it again or forget it. nixie's
own mailbox is a separate feature, [mail](mail.md).

## Behaviours

| v1                                                                                                                                       | v2      | Why it differs                                                             |
| ---------------------------------------------------------------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------- |
| **Accounts**                                                                                                                             |         |                                                                            |
| You register an OAuth client of your own, then connect accounts through Google's consent page                                            | Kept    |                                                                            |
| A return from Google works once, for the device session that started it, until it runs out                                               | Kept    |                                                                            |
| Adding an account takes a passkey tap when Google sends you back. Signing in again to a known account takes none                         | Changed | The tap approves `google.connect`, so it comes before you leave for Google |
| Signing in again keeps the account's ID, and is refused for a different Google account                                                   | Kept    |                                                                            |
| You can grant only some permissions, and each tool needs only its own                                                                    | Kept    |                                                                            |
| The assistant is told when an account breaks, and again 2 days later                                                                     | Kept    |                                                                            |
| Turning an account off blocks every request at once                                                                                      | Changed | Nothing new starts, and a request already on its way finishes              |
| Turning one back on takes a tap                                                                                                          | Kept    |                                                                            |
| Forgetting an account blocks it, revokes the grant, erases it, and reports whether Google confirmed                                      | Kept    |                                                                            |
| With one usable account the call needn't name it. With several, the assistant gets the choices                                           | Kept    |                                                                            |
| A task can be held to some accounts, and never learns of the others                                                                      | Kept    |                                                                            |
| **Gmail**                                                                                                                                |         |                                                                            |
| Search, read in parts, and read an attachment as text or a picture                                                                       | Kept    |                                                                            |
| Change labels on whole threads, and make a missing label                                                                                 | Kept    |                                                                            |
| Write a draft, send a new mail, reply, and send a draft                                                                                  | Kept    |                                                                            |
| A reply's recipients come from the message, and a change to them since the card stops it                                                 | Kept    |                                                                            |
| A draft that changed since the card sends nothing                                                                                        | Kept    |                                                                            |
| Subject and text can be edited on the card. The edit drops the HTML                                                                      | Kept    |                                                                            |
| A poll every 2 minutes wakes work for matching mail, and a reply wakes whoever sent the mail                                             | Kept    |                                                                            |
| Tools set, list and cancel wake rules                                                                                                    | Changed | `google.mail-arrived` is a trigger, waited for like any other              |
| **Calendar**                                                                                                                             |         |                                                                            |
| List calendars, list events between two times, and read an event                                                                         | Kept    |                                                                            |
| Create, change and cancel an event. Those that email guests are separate tools                                                           | Kept    |                                                                            |
| The guests are destinations. A guest added since the card stops the change                                                               | Kept    |                                                                            |
| Answer an invitation, with the organizer as destination                                                                                  | Kept    |                                                                            |
| **Drive**                                                                                                                                |         |                                                                            |
| Search, and read Docs, Sheets, Slides, text and pictures                                                                                 | Kept    |                                                                            |
| Create a Doc or a text file, shared with nobody                                                                                          | Kept    |                                                                            |
| Replace a private file's content. Shared and trashed files are refused                                                                   | Kept    |                                                                            |
| Move one private file to trash, unless anything on the card changed                                                                      | Kept    |                                                                            |
| **Unknown outcomes**                                                                                                                     |         |                                                                            |
| Each write leaves a mark in Google, such as a Message-ID or an event ID, that a check looks for. A move to trash has none, so nixie asks | Kept    |                                                                            |

## In code

One feature owns the accounts and all three services, because the services share an account.
`toolName` keeps the names the model knows, such as `gmail_send`.

```ts
await nixie.gmail.reply({ message: 'gms_7f3a', text: 'Ten works for me.' });
// → { message: 'gms_9c1e', thread: 'gth_2b8d', repliesWakeUntil: '2026-03-09T10:15:00Z' }
//   or { refused: 'choose-account', accounts: [{ account: 'gac_4k2p', address: 'sam@example.org' }] }
//   or { refused: 'read-it-first' }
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
    probe: (intent, context) => gmail.findSent(context, intent),
    // …
  },
}),
```

Reads such as `google.mail-search` are sends too, with `retry: { kind: 'repeatable' }` and the host
as destination. When Google stays silent they end as failed, and never ask you.

```ts
// Which account, when the call names none: those on, with the scope, inside what the caller is held to
const usable = await readUsableAccounts(tx, tx.action.onlyUses); // NEW onlyUses

// Off: nothing new starts, and what waits stays waiting. What has begun ends on its own
await tx.hold({ type: 'google.account', id: input.account }, 'google.off');

kit.worker({
  name: 'poll-mail',
  everyMs: 120_000,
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
- **Ports for the distribution:** `readUserAddresses`, which [mail](mail.md) takes for `@owner`. An
  account that is off still counts until it is forgotten.
- **Rules:** the standard distribution asks before mail to an address no rule covers and before a
  move to trash. The feature holds no such choice.

## Needs from the core

- **Secrets:** a browser sign-in that the service owns from start to stored token, with the client
  secret sealed, the account's identity and the scopes handed over, and word when a sign-in ends.
- **Web server package:** one address for every feature's return from an outside sign-in, tied to
  the device session that began it.
- **Kernel, sends:** the network inside an attempt, an end time, and a repeatable read that fails
  quietly.
- **Kernel, workers:** a poll of a changing list of accounts, each ruled on by itself.
- **Kernel, operations:** an operation offered only while some account can use it, and the caller's
  own limits readable in `check`, `impact` and `apply`.
- **Kernel, questions:** the asker is told what you changed on a card.
- **Threads:** the wait set for whoever asked, as in [mail](mail.md#needs-from-the-core).
- **Agent and tool surface:** tools loaded on demand. Google brings about 25.
- **Agent:** a picture in a result, for an attachment or a Drive file.
- **Passkeys:** a tap that approves `google.connect` and `google.turn-on`, by the distribution's
  configuration.

## Open choices

- **Must a reply name a message that nixie has already read?** Yes. The assistant gets
  `read-it-first`, and reads the message before it replies. A message found by search counts,
  because the search saves the recipients.
