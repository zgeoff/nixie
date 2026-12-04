# Locked entries

- **Status:** agreed
- **Decision records:** [0057](../../decisions/0057-every-optional-feature-has-a-switch.md)
- **Work items:** [locked vault entries](https://linear.app/zgeoff/issue/GEO-2814). It builds on
  [the vault](../../architecture/connectors/vault.md), which already locks an entry, adds a
  passkey's copy, unlocks it, and reveals and updates a locked entry.

A locked [vault](../../architecture/connectors/vault.md) entry holds its secret sealed under a key
that only your passkey opens. This design is the part that is not built: a call that reads the
secret, such as `sign_in` and `rotate`, waits for a fresh tap, whatever the rules say. Until it
lands, those two tools refuse a locked entry with `ACCOUNT_LOCKED`.

Read this to build or review that fresh-tap path. Build it as Contracts and Constraints set it out,
then trim this doc as each part lands. Before you build, settle the open question at the end.

## Contracts

```ts
// The locked_answer check gains the ops 'answer' and 'resume', and the vault part adds the kind to
// the core list of fresh-tap checks below.
type LockedOp = 'lock' | 'add_passkey' | 'unlock' | 'reveal' | 'update' | 'answer' | 'resume';

// approvals: prf rides as an opaque feature payload, which core passes to the vault part unread
approvals.answerProposal({ proposalID, actionHash, choice, clientActionID, passkey, prf });
approvals.answerUnknownOutcome({ actionID, choice, clientActionID, passkey, prf }); // prf for a retry
approvals.answerLockedHold({ actionID, clientActionID, passkey, prf }); // resumes a held attempt
// the vault checks prf.credentialID against the assertion's own credential and the entry's
// wrapper, and the entry's version inside the hashed call; it unwraps the secret key in memory for
// the next attempt, and drops the key and the PRF output when that attempt ends
```

```ts
// approvals module: the core list of fresh-tap checks, which features fill
interface FreshTapCheck {
  isFreshTap(row: ProposalRow): boolean; // the vault: a call that reads a locked secret; the
  //   wallet: a wallet.pay with repeats
}
// For a row whose check says yes:
// - the window never covers its answer, and answerProposal takes the passkey every time;
// - answerProposals refuses it with PASSKEY_REQUIRED, open window or not;
// - a host command refuses it: a locked row needs a PRF output only a passkey makes, and a
//   repeating purchase always takes a fresh tap.
```

## Constraints

- Every call that reads a locked entry's secret is an `always_ask` row: `sign_in`, `rotate`,
  `wallet.pay` and `vault.reveal`. Its card offers no "always allow", no lift passes a `wallet.pay`
  on a locked card, and a decision of allow still asks.
- An answer to many proposals at once never approves a call that reads a locked secret. Each takes
  its own tap, as the fresh-tap list above sets.
- The vault reads a locked secret only inside an action whose answer carried a `prf` that the server
  verified for that action. It refuses a `prf` whose credential holds no copy for the entry, or
  whose assertion answers another proposal.
- The unwrapped key and the PRF output live in memory for one attempt of one action. The server
  drops both when the attempt ends, on success, refusal, timeout or cancel, and when the action ends
  before its attempt starts. Nothing writes either to disk or to a log. The web client drops the PRF
  output once the request returns.
- A retry, a restart and a task that pauses before its attempt each need a fresh tap. The queue puts
  such an action in a `locked_tap` hold, an action state that waits on you, and
  `approvals.answerLockedHold` resumes it with a `prf`. The approved proposal stays closed. A retry
  of an unknown outcome takes its `prf` through `answerUnknownOutcome`.
- A call on a locked entry that reads no secret, such as `add_origin` or a group change, follows the
  rules and the passkey window as on any entry.
- The redaction pass and the proxy's URL scan look for each unlocked secret and each locked secret
  that an attempt holds open. They can't look for a locked secret outside an attempt, because the
  server can't read it.
- A forget of an entry ends every open attempt on it before the forget completes.
- While an action holds a locked secret, the server replaces it with dots in that action's results
  and in any page the action stores. Once the action drops the key, nixie holds no copy of the
  secret to look for, so a page stored later that echoes it goes unredacted, as
  [the vault](../../architecture/connectors/vault.md#keeping-the-secret-out-of-the-models-reach)
  accepts for an echo that changes the secret's form.

## Decisions

- **A locked entry stays sealed until you open it.** A rule decides whether nixie may use an entry
  it can read. Only your passkey opens a locked entry, so a wrong rule, a bug in the decision point
  or a tricked assistant still gets nothing. It costs a tap per use, so you lock only what deserves
  it.

## Open questions

- **Does your passkey return a PRF output?** Locked entries need the WebAuthn PRF extension in the
  passkey provider and the browser. Lock one throwaway entry to find out. On a passkey without PRF,
  `vault.lock` refuses with `NO_PRF`, and every other part of the vault works.
