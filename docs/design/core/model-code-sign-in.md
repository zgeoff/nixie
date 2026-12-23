# Signing in to a model provider with a code

- **Read with:** [model providers](model-providers.md), whose feature this is part of, and
  [secrets](secrets.md), which keeps and renews the sign-in

You connect a plan such as ChatGPT by opening its page and typing a code that nixie shows. nixie
asks the provider until you have typed it, then keeps the sign-in.

## Behaviours

| What v1 does                                                       | v2      | v1 test to carry across, or the reason for a change                                                                                                                         |
| ------------------------------------------------------------------ | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Signs in to a ChatGPT plan with a code, from a command on the host | changed | A button. `it polls every interval the code request names until the code is approved`, `it says device code login is off on a 404 for the code request, and writes no file` |
| Prints no token or code while it signs in                          | kept    | `it prints no token, code or verifier`. The code shows on your page only                                                                                                    |

## Contract

```ts
await act('models.connect', { provider: 'chatgpt-plan' });
await act('models.read-sign-in', { provider: 'chatgpt-plan' }); // → { address, code, endsAtMs } or null
```

```ts
// The models module. Each adapter that signs in with a code gives one of these as its connect.
interface CodeSignIn {
  kind: 'code';
  sites: Binding;
  renewal: DefaultSignIn; // the secrets module's
  signInOrigin: string; // the one place start and check reach
  start: (
    network: FeatureNetwork,
    signal: AbortSignal,
  ) => Promise<StartedSignIn | { kind: 'off'; reason: string }>;
  check: (
    handle: string,
    network: FeatureNetwork,
    signal: AbortSignal,
  ) => Promise<
    | { kind: 'waiting' }
    | { kind: 'accepted'; token: string; account: string } // 'fern@example.com, plan plus'
    | { kind: 'refused'; reason: string }
  >;
}

interface StartedSignIn {
  kind: 'started';
  address: string; // refused unless it is on the adapter's own origin
  code: string;
  handle: string; // whoever holds it can finish the sign-in, so it is kept sealed and never shown
  everyMs: number;
  lastsMs: number;
}
```

```ts
// Each try to sign in is a subject of its own, models.sign-in. actionID is the connect that asked.
type CodeSignInEvents = {
  'models.connect-asked': { provider: string; actionID: string; expiresAtMs: number };
  // sealed: address, code, handle
  'models.connect-started': {
    provider: string;
    actionID: string;
    everyMs: number;
    expiresAtMs: number;
  };
  'models.connect-failed': { provider: string; actionID: string }; // sealed: the reason
};
// models.connected seals the account beside the provider.
```

## Constraints

- `models.connect` only records that you asked. The worker `sign-in` then gets the code, because the
  kernel refuses a send on an operation that takes secret input. The worker sets `runsWhileHeld`, so
  you can connect while nixie is paused.
- The contacts of `models.connect` name `signInOrigin` beside the model site. The worker names that
  action as `coveredBy` when it reaches `signInOrigin`.
- When no code comes within a minute, the sign-in fails.
- When a sign-in ends, its address, code and handle are erased from the log.
- With codes turned off at the provider, the sign-in fails with the provider's reason.
- The code is secret output, and shows on your page alone.
- Pressing connect twice shows the same code while it lasts.
- A worker asks the provider whether you typed the code, every `everyMs`, also during a pause. A
  look that fails or gets no answer is a wait. Only `refused` or the end of the time ends the
  sign-in.
- A code lasts as long as the provider says, and 15 minutes at most.
- The token goes from the worker's answer straight to secrets, in one commit with
  `models.connected`. With no account in the answer, nothing is kept.

| Arrives                           | The sign-in                                            |
| --------------------------------- | ------------------------------------------------------ |
| a forget of the action that asked | stops                                                  |
| a pause                           | goes on, because you are doing it                      |
| a restore                         | has run out                                            |
| a crash or restart                | goes on with the kept handle                           |
| a silent service                  | A look ends after 10 seconds, and the next one follows |
| the same request twice            | shows the same code                                    |
| an older store                    | has none                                               |
| a rule that now denies            | fails before a code comes. Later, waits and says why   |
| a disconnect of the provider      | ends                                                   |

## Designer's calls and assumptions

- **A ChatGPT plan signs in with a code, through the client that v1 uses.** Turned down: the
  provider's own sign-in for open-source apps, because it returns the browser to `127.0.0.1`, which
  fails when you sign in from a phone. Its page on self-hosted machines hasn't been read. Look again
  if the provider closes the code sign-in.
- **Each adapter owns its code sign-in.** The adapter sees the token once, and hands it over.
- **Assumes a ChatGPT plan works with no account header,** which the adapter otherwise adds. The
  builder makes one real sign-in with the owner, before the release.

## Accepted risks

- **A sign-in is lost when nixie stops between the provider's answer and the commit.** You press
  connect again.

## Build order

1. The adapter's `start` and `check`, against a local provider.
2. The worker, then `models.read-sign-in` and the page.

First test: a restart between showing the code and typing it still ends in a kept sign-in.

## Done when

- Connecting while nixie is paused shows a code at once.
- A look that gets no answer never ends a sign-in, and a refusal does.
- A provider with codes off fails the sign-in with its reason.
- Connecting again leaves the old sign-in working until the new one is kept.
- One real ChatGPT sign-in, made with the owner, answers a message and renews once.
- No event, action, log line or error holds a code, a handle or a token.
- The v1 tests named in the table pass under their titles.

## Builder decides

- The names of internal functions, files and tests, and the wording of the page.
