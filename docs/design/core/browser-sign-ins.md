# Browser sign-ins

- **Decision record:** [0076](../../decisions/0076-settings-and-secrets-are-two-stores.md)
- **Read with:** [secrets](secrets.md), whose service this is part of, and
  [the web server](web-server.md), which owns the return page

You sign in to an outside service in your browser, and nixie keeps the lasting token without any
feature seeing it. One shape serves an account at a large provider and a tool server that names its
own sign-in site.

## Shape

```mermaid
flowchart LR
  you -->|connect| feature
  feature -->|begin| secrets
  secrets -->|address| browser[your browser]
  browser --> provider
  provider -->|return| page[return page]
  page -->|finishSignIn| secrets
  secrets -->|"code, then a token"| provider
  secrets -->|onSignedIn| feature
```

## Behaviours

| What v1 does                                                                       | v2          | v1 test to carry across, or the reason for a change                                                                                      |
| ---------------------------------------------------------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Signs in to Google with a secret client, and to a tool server with none            | kept        | One shape does both. `it sends the code, the verifier of the consent URL, the secret and the registered redirect URI`                    |
| Names the tool server on the code, renewal and revoke requests                     | kept        | v2 keeps no `resource` today                                                                                                             |
| Finishes a Google sign-in once, for the session that started it, within 10 minutes | kept        | `it refuses a state that another device session started, and lets the right one finish`, `it works once for a state`                     |
| Finishes a tool server's sign-in once                                              | kept        | Tied to the session that started it, as Google's is                                                                                      |
| Refuses a return with another issuer, or with none                                 | kept        | Also for Google, unless the feature says that a provider names none                                                                      |
| Reads the account from the ID token                                                | kept        | `it checks the issuer of an ID token before it reads the claims`                                                                         |
| Refuses another account when you sign in again to one                              | kept        | `it answers ACCOUNT_MISMATCH for a consent again with another account, and keeps its token out`                                          |
| Keeps nothing, and revokes, when the provider gives no lasting token               | kept        | `it keeps nothing and revokes the access token for a token response with no refresh token`                                               |
| Never revokes a grant that another live connection to the account still uses       | kept        | `it never revokes the grant of an account that another live connection reaches`                                                          |
| Waits for a removal of the same account to finish, then refuses                    | kept        | v2 tells the provider after the commit, so it needs the wait too                                                                         |
| Signs in to a tool server at a private address                                     | kept        | The range covers the one host that you named                                                                                             |
| Keeps a tool server's pending sign-in in memory, so a restart ends it              | changed     | It is kept sealed, as Google's is, so the page can still finish                                                                          |
| Gives a fresh address when you ask again                                           | changed     | Connecting again ends the older one                                                                                                      |
| Renews 5 minutes before a token ends, and after 7 days when it is used             | kept, built | `it refreshes before the token expires, and not before`, `it refreshes a token at least every 7 days`. v2 also renews an unused one      |
| Renews once for requests that arrive together                                      | kept, built | `it runs one refresh per credential at a time`                                                                                           |
| Marks a sign-in failing after 3 renewals that fail, and working once one works     | kept        | `it marks the credential failing after 3 failed refreshes in a row`, `it returns a failing credential to active when a refresh succeeds` |
| Asks for a new sign-in after a crash during a renewal                              | changed     | v2 tries again, and asks only when the provider refuses                                                                                  |
| Tells the provider when a sign-in is removed, and keeps what it answered           | changed     | v2 keeps the outcome without the provider's words. `it records a removal as $outcome when the revoke endpoint answers $status`           |

## Contracts

```ts
uses: { accounts: secrets.signIns.use({ type: 'account', onSignedIn, onFailed, onChanged }) },

// In the apply of the action that asks. Its contacts name the token site.
const started = await kit.uses.accounts.begin(tx, {
  provider: { authorizeURL, tokenURL, revokeURL, issuer: 'https://accounts.example' },
  client: { id: clientID, secret: kit.uses.clients.seal(clientRef) }, // secret left out for a public client
  scopes: ['openid', 'email', 'mail.read'],
  params: { access_type: 'offline', prompt: 'consent' },
  sites: { origins: ['https://mail.example'], methods: ['GET'], placement: { kind: 'header', header: 'authorization', scheme: 'bearer' } },
  returnTo: '/settings/connections',
  replaces: oldRef, // the sign-in to renew. Left out for a new one
});
// → { signIn: 's7', authorizeURL: 'https://accounts.example/auth?…', expiresAtMs }
```

```ts
// The secrets module.
interface Begin {
  // …the fields above
  resource?: string; // RFC 8707, for a tool server
  within?: string; // '192.168.1.0/24'. The private range that the server's own host may be in
}

interface Provider {
  authorizeURL: string;
  tokenURL: string;
  revokeURL?: string;
  issuer?: string; // left out only with namesNoIssuer
  namesNoIssuer?: true; // its returns carry no issuer, by its own documents
}

interface SignIn {
  // …existing fields. All three are kept sealed with the sign-in
  resource?: string;
  within?: string;
  account?: { issuer: string; subject: string };
}

// Each hook runs as its feature, in the same commit as the change it reports. It has no tx.action and no tx.send.
interface SignInOptions<S extends Scope> {
  type: string;

  // The token is saved in the same commit. A throw keeps nothing and tells the provider so.
  onSignedIn: (
    tx: WriteTx<S>,
    signedIn: {
      signIn: string;
      ref: string;
      account: { subject: string; email: string | null } | null; // null when there is no ID token
      scopes: readonly string[]; // what you granted, which may be fewer than asked
      endsAtMs: number | null;
    },
  ) => Promise<void>;

  onFailed: (tx: WriteTx<S>, failed: { signIn: string; reason: SignInFailure }) => Promise<void>;

  onChanged: (
    tx: WriteTx<S>,
    changed: { ref: string; now: 'working' | 'failing' | 'ended'; reason: Trouble | null },
  ) => Promise<void>;
}

type Trouble = 'denied' | 'refused' | 'busy' | 'no-answer'; // denied: by your rules

type SignInFailure =
  | 'refused-by-you'
  | 'expired'
  | 'wrong-issuer'
  | 'other-account'
  | 'nothing-lasting'
  | 'removal-under-way'
  | 'provider-refused'
  | 'provider-unreachable'
  | 'not-kept'; // the browser locked or signed out before the token was saved, onSignedIn threw, or the sign-in to renew was narrowed

// These three change nothing and call no hook. try-again: the code never left nixie.
type SignInRefusal = 'not-found' | 'other-session' | 'try-again' | SignInFailure;

// For the web server's return page.
type FinishSignIn = (asked: {
  sessionID: string;
  state: string;
  code: string | null;
  error: string | null;
  issuer: string | null; // the return's iss
}) => Promise<
  | { kind: 'finished'; to: string } // the feature's returnTo
  | { kind: 'refused'; reason: SignInRefusal }
>;
```

### What is stored

```ts
type NewSignInEvents = {
  // holder is the feature and its type. Sealed: verifier, provider, client, sites, returnTo
  'secrets.sign-in-asked': {
    holder: string;
    sessionID: string;
    stateDigest: string;
    expiresAtMs: number;
  };
  // Written before the code goes, and again with false when it never left.
  'secrets.sign-in-sent': { mayHaveLeft: boolean };
  'secrets.sign-in-ended': { outcome: 'signed-in' | 'replaced' | SignInFailure };
  'secrets.trouble-changed': {
    ref: string;
    version: number;
    now: 'working' | 'failing' | 'ended';
    reason?: Trouble;
  };
};
```

## Constraints

### Asking and returning

- `begin` belongs to the session in its action's cause. For an action that waited on a card, that is
  the session that approved it, which the action names in `approvedBy`. The tap is taken by that
  action.
- The state is 32 random bytes, kept as a digest. The verifier is kept sealed. PKCE is always S256.
- A sign-in lasts 10 minutes. A return after that is refused as `expired`. Nothing watches for the
  end: the page works it out from `expiresAtMs`.
- The feature lists `authorizeURL` as secret output, so the kernel keeps nothing of it. When the
  page lost the address, connect again. A new `begin` by the same feature and session, for the same
  `replaces` or else the same token site, ends the older one with no hook.
- A provider gives an `issuer` or says `namesNoIssuer`. `begin` refuses one with neither. A return
  that names any issuer but `issuer` is always refused, also when the provider gave none. A return
  that names none is refused unless the provider says `namesNoIssuer`.
- A feature sets `namesNoIssuer` only for a provider that its own code names, never from what a
  server says about itself. The feature takes an `issuer` only from its own code, or from metadata
  that the issuer's own address served. Otherwise a server could name another provider's issuer, and
  be handed that provider's codes.
- `begin` refuses an `authorizeURL` or a `params` that sets a parameter only nixie may set, such as
  `state` or `response_mode`.
- The state is marked used just before the code is sent. When nothing could be sent, the answer is
  `try-again`, and the state still works. It still works after a lock too: a browser that locks as
  the return comes in gets `try-again`, and one that was locked already gets the browser lock's own
  refusal.
- Once the code may have left, a silent provider or a crash ends the sign-in as
  `provider-unreachable`. A connection that neither opens nor fails in 30 seconds counts as silent.
  A code is never sent twice.
- The account comes only from an ID token that the token site itself returned, after its issuer,
  audience and end date are checked.
- With `replaces`, the new token takes the old ref, so bindings and rules stay. The records of the
  earlier sign-in actions stay too. Another account is refused.
- A return widens where a kept sign-in may go only when the action that asked says that it widens
  access. Without that, a return for a sign-in that was narrowed in the meantime ends as `not-kept`.
- A token that is refused after it arrived is revoked, unless a kept sign-in uses the same account.
  With no account known, it isn't revoked while the sign-in that it was to renew is still kept.
- The write that saves the token checks that this sign-in is still pending and that the session is
  live and unlocked. Otherwise the token is revoked.
- The sites were approved with the asking action, so keeping the token asks nothing more.

### Keeping it working

- `resource` and `within` go with the code, every renewal and the revoke request. The range covers
  only the host that you named, and always over https.
- Secrets keeps the ref behind `client.secret`, and reads it at each renewal, so a new client secret
  counts at once. A client secret has the placement `{ kind: 'client' }` and the token site as its
  only origin. Removing one, or moving it to another site, makes its sign-ins fail, and ends none.
- Only a `4xx` that says the grant is gone ends a sign-in. Any other answer, or none, counts as a
  failure, and nixie's own next try waits from 30 seconds up to 5 minutes. A request that needs the
  token tries at once.
- The third failure in a row, each at least 30 seconds after the last, says `failing`, whoever
  started the renewal. A failing sign-in still seals and sends. One renewal that works says
  `working`. The count is in memory, so a restart begins it again.
- A renewal has 30 seconds. It drops the old token's words and is no forget, so it makes no backup
  due.
- A renewal that loses to a removal revokes the token that it just received, unless a kept sign-in
  shares its grant.
- Each outside request names `coveredBy`: the action that connected the sign-in. When that action
  was forgotten, the rules judge the place alone.

### Ending it

- Removing a sign-in asks the provider to end it, unless a kept sign-in shares its grant or the
  provider has no revoke address.
- Two sign-ins share a grant when their issuer, client and subject are the same, whichever feature
  holds them. Removing one then tells the provider nothing. With no account known, it is told.
- A sign-in to an account whose removal is still being told waits for that answer, 30 seconds at
  most, and then ends as `removal-under-way`.
- Forgetting the stored secret of a sign-in erases the secret only in nixie. Unless a renewal is
  under way, nixie doesn't ask the provider to end the sign-in, which stays live there. nixie can't
  end it afterwards, so you end it at the provider.
- After a forget of the stored secret, a request under way goes on. nixie uses a short-lived token
  that it holds until the token is due for renewal or a site refuses it.
- Forgetting the action that connected an account keeps the account.

### What arrives in the middle

| Arrives                | A sign-in                                                                   | A renewal or a removal                                                                                                                                   |
| ---------------------- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| a forget               | of the asking action: the pending sign-in goes, and a return is `not-found` | of the secret, during a renewal: the same as for a disconnected account                                                                                  |
| a pause                | finishes, because you are doing it                                          | goes on, so no sign-in is lost to a long pause                                                                                                           |
| a restore              | A pending one has passed its 10 minutes                                     | Both wait until you resume, and only a renewal that a request waits for goes on. An old token may be dead. The first renewal finds out, and says `ended` |
| a crash or restart     | goes on, unless the code had gone out                                       | A renewal runs again. A removal may tell the provider twice                                                                                              |
| a silent service       | ends as `provider-unreachable` after 30 seconds                             | counts as a failure. A removal records `unknown`                                                                                                         |
| the same request twice | The second return is `not-found`                                            | One renewal serves all that wait                                                                                                                         |
| an older store         | has none                                                                    | A missing field reads as working, with no account and no resource                                                                                        |
| a rule that now denies | The token request is refused, and it ends as `provider-unreachable`         | A failure with the reason `denied`                                                                                                                       |
| a disconnected account | A sign-in that replaces it is refused at its return                         | nixie drops the renewal's answer, and asks the provider to end its token on the same terms as a removal                                                  |

## Contracts shared with other pieces

| Contract                                                                  | Owner                                   | Who uses it                                                                       |
| ------------------------------------------------------------------------- | --------------------------------------- | --------------------------------------------------------------------------------- |
| `FinishSignIn` and its refusals                                           | secrets                                 | [the web server](web-server.md), which carries `state`, `code`, `error` and `iss` |
| the return address                                                        | the web server's `buildSignInReturnURL` | the distribution builds it from its one origin and gives it to secrets            |
| `isSessionOpen`                                                           | [devices](devices-and-taps.md)          | secrets, in the write that saves the token                                        |
| `openNetwork` for `secrets.sign-in`, `secrets.renew` and `secrets.revoke` | the kernel                              | secrets, in the name of the feature that holds the secret                         |
| `onChanged`                                                               | secrets                                 | each feature, for its page and its notices                                        |

## Designer's calls and assumptions

- **A pending sign-in survives a restart.** It costs one sealed row.
- **A return with no issuer is refused.** Tool servers choose their own sign-in site and share one
  return address, so a hostile one could otherwise be handed another provider's code.

## Accepted risks

- **A provider may be told twice that a sign-in ended,** after a crash. The second is refused there.
- **A sign-in is lost when nixie stops between the provider's answer and the commit.** The page says
  that it failed, and you sign in again.
- **With no ID token, removing one of two sign-ins to an account can end the other.** nixie can't
  tell that they share a grant. The other then shows as ended, and you sign in again.
- **Signing in again with no ID token may bring another account.** nixie can't tell, and the page
  says so.

## Out of scope

- Word that a sign-in ran out. The page works it out from `expiresAtMs`.

## Build order

1. `resource`, `within`, `account` and the client's ref on a kept sign-in, with an older store read.
2. `begin`, and `finishSignIn` against a local provider that can refuse, stay silent and name a
   wrong issuer.
3. The return page of the web server.
4. Shared grants, the wait for a removal, and `onChanged`.

First tests: a return from another session changes nothing and the right one still finishes. A
return with no issuer is refused, and passes from a provider that says `namesNoIssuer`.

## Done when

- A tool server's sign-in renews and is revoked with its `resource`, also at a private address.
- A sign-in finishes after a restart, once, and only for its own session.
- A crash after the code went out never sends it again.
- A session that was locked or ended before the return gets nothing kept, and the token is revoked.
- A return with another issuer is refused, also from a provider that says it names none. A return
  with none finishes from that provider alone.
- A renewal that ends after its sign-in was removed leaves another sign-in to the same account
  working.
- Removing one of two sign-ins of an account leaves the other working.
- No event, action, log line or error holds a code, a verifier or a token.
- The v1 tests named in the table pass under their titles.

## Builder decides

- When an ended sign-in's row goes.
- The table layout, the wording of refusals, and the names of internal functions, files and tests.
