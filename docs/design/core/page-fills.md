# Page fills

- **Decision record:** [0059](../../decisions/0059-the-rules-are-the-consent.md)
- **Read with:** [secrets](secrets.md), whose service this is part of, and
  [the vault's locks](../features/vault-locks.md), which holds the key of a value that only your
  passkey opens

nixie types a password or a card into a web page without showing it to the assistant or to the
feature that asks for the fill. The secrets service opens each value for one attempt, once the
browser driver has found the right page and the right fields. Only that driver gets the value, to
type it.

## Shape

```mermaid
flowchart LR
  feature -->|"a sealed secret or one part of it, and a control"| secrets[secrets service]
  secrets -->|controls to find| driver[browser driver]
  driver -->|"origin and frames found"| secrets
  holder[key holder] -->|"key of a sealed value"| secrets
  secrets -->|"values, for one attempt"| driver
  driver --> page[the approved site]
```

## Behaviours

| What v1 does                                           | v2            | v1 test, or the reason for a change                                                       |
| ------------------------------------------------------ | ------------- | ----------------------------------------------------------------------------------------- |
| Types a card at the shop you approved                  | built in part | Secrets, the vault and the computer have their halves and their tests. No wallet pays yet |
| Forgets the old password once the site's page moves on | kept          | `it types the old password and a new one, and keeps the new one when the page moved`      |

## Contracts

### Typing into a page

```ts
// Inside a send's attempt.
const after = await ports.fill({
  attempt: context, // names the action, so nobody else says which tap or which shop
  tab: view.tab,
  values: [{ control: 'E4', value: 'marlow' }], // plain text, typed in the same step
  fields: [{ control: 'E5', secret: vault.entries.seal(ref) }], // seal(ref, 'number') for one part of a value with parts
  expect: [{ control: 'E8', text: '€41.20' }], // read just before the first key is typed, and again before the submit
  submit: 'E9',
});
// → { kind: 'filled', hasFilled: true, page: { text } }
// → { kind: 'stopped', hasFilled: false, at: { kind: 'expect', control: 'E8' }, page: { text } }
```

```ts
// The secrets module. The feature that drives the browser gives FillPage.
type FillReport =
  | { kind: 'filled'; hasFilled: true; page: { text: string } }
  | {
      kind: 'stopped';
      hasFilled: boolean; // true from the first key typed, so what follows may have happened
      at: { kind: 'site' | 'control' | 'expect' | 'submit' | 'changed'; control?: string };
      page: { text: string } | null;
    };

type FillPage = (fill: OpenedFill) => Promise<FillReport>;

interface OpenedFill {
  tab: string;
  values: { control: string; value: string }[]; // the ones that aren't secret
  fields: string[]; // the controls that take a secret
  expect: { control: string; text: string }[];
  submit: string;
  signal: AbortSignal;

  // Called once, when every control is found and every expected text matches. The browser says what it
  // found. Secrets checks that, and gives the values, or the reason to stop.
  open(page: {
    origin: string; // of the tab's top page
    controls: { control: string; origin: string; depth: number }[]; // the frame of each field. The top page has depth 0
    left: Promise<unknown>; // settles when the tab leaves this page or closes
    cardGone: Promise<unknown>; // settles when no card field holds a typed value
  }): Promise<
    | { kind: 'opened'; values: { control: string; value: string }[] }
    | { kind: 'stopped'; at: FillReport['at'] }
  >;
}

// As the browser types each field and before the submit, it reads the frames and the controls again. It
// stops with 'changed' when the document or a control is no longer the one it found.

// The distribution is to join the two, and hand ports.fill to a feature such as the wallet.
const fill = (request) => secretsService.unsealing.fillPage(request, computer.fill);
```

A payment's action names the shop and each payment frame:

```ts
destinations: [
  { kind: 'host', id: 'shop.example' },
  { kind: 'payment-frame', id: 'https://pay.example' }, // on the card too
],
```

## Constraints

- `attempt` must be one that the kernel started and has not ended.
- The tab's top address is `https`. For a password, its origin and the origin of the field's frame
  are both in the binding. For a card, it has the host of the action's one `host` destination, on
  any port. A card with sites of its own must match those too.
- Secrets compares the shop and the frames as the action wrote them. The rules judged that same
  text, and the card showed it.
- A card field sits in the top page, or in an `https` frame directly under it whose origin the
  action names. When a frame has changed since, the fill stops with `changed`, and nixie asks you
  again before it pays.
- The driver reads where the field's form sends, and where its submit button sends when the button
  names its own address. A password may go to the origin of the tab's page alone. A card may go to
  the shop or to the payment frame that holds its field. The driver checks this before it types, and
  again before it presses.
- Everything is checked before the first key, and nothing is opened when a check fails.
- A fill of a sealed secret asks the [key holder](secrets.md#a-value-that-only-its-key-opens) for
  the key. With none, it throws `NeedsUserError` before it types.
- An opened value is held for its tab alone and never joins the scrub's lasting list. The end of the
  attempt, a failure and a stop release it, once the tab has left the page or closed.
- While a card field holds a typed value, the tab gives no picture and takes no click, scroll or
  download. That ends when its card fields are empty or the tab leaves the page.
- While a tab holds a sealed password that nixie typed, it gives no picture until it leaves the
  page, because the page can show the password on a button press. A typed password that isn't sealed
  stops no picture, click, scroll or download.
- When the browser reports before the opening it asked for is done, the opening gives nothing and
  leaves the key.
- What a page sends is searched for each value typed in it, until the tab leaves the page.

### One part to a field

A card is one secret with three [parts](secrets.md#keeping-and-making-a-secret): its number, its
expiry and its code. The vault names the parts, and the wallet picks the field for each by the kind
that the browser reports.

- Each field names a control, the secret and one part. Secrets splits the value in its own process,
  after every check of the page, and gives the browser one part for each field. The browser never
  gets the whole value.
- Before it opens a value, secrets checks the part that each field names. A field for a value with
  parts must name one of them, and a field for any other value, such as a password, must name none.
- Secrets refuses a value that isn't a JSON object of exactly the listed parts, each a text with
  something in it. It finds this only once the value is open, and then types nothing. The refusal
  doesn't say what the value holds.

### What arrives in the middle

A pause, a stop, a crash and a second request reach a fill as they reach [any send](sends.md). What
each does to the key of a locked secret is in
[the vault's locks](../features/vault-locks.md#what-arrives-in-the-middle).

## Contracts shared with other pieces

| Contract                      | Owner                                 | Who uses it                                                                          |
| ----------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------ |
| `checkAttempt`                | the kernel                            | secrets                                                                              |
| a `payment-frame` destination | the wallet names it, secrets reads it | [rules](rules.md): a deny or an ask catches it, and an allow doesn't need to name it |
| `FillPage`                    | secrets                               | the feature that drives the browser                                                  |

## Designer's calls and assumptions

- **A tab takes no click while a card field is filled.** A click could press "Pay" outside the total
  you approved. The check on where the card goes wouldn't stop it, because the card would go to the
  right shop.
- **The fill reads the shop from the approved action.** Turned down: a site argument, because one
  wrong line in a feature would type your card anywhere.
- **Assumes a browser reports the origin and the depth of the frame that holds a control.** If a
  driver can't, a card fill in a frame is refused.

## Accepted risks

- **A card's expiry date isn't scrubbed,** because it reads like any other date. It pays for nothing
  without the number and the code.
- **A picture may show part of a card number once the page has emptied its card fields** and the tab
  hasn't left it. The page's text is still scrubbed.
- **By mistake, a feature can type the wrong one of its own unlocked cards at the shop you
  approved.** You see it on the card's statement.
- **An opened value stays in nixie's memory until its tab leaves the page or closes,** also after
  the attempt ends. The page holds the same value for as long.

## Builder decides

- The wording of each refusal, and the names of internal functions, files and tests.

## Not built yet

The secrets service's half of a fill is built: the checks, the opening, the report and the release
of each value. [The computer](../features/computer.md) drives the browser and asks `pageChecks`. The
[vault](../features/vault.md) keeps the cards, and fills a page to sign in, sign up and change a
password. These parts are not built:

- No [wallet](../features/wallet.md) pays with a card.
- A test types a card into a frame of a real Chrome tab. Another types a locked password that nixie
  made, and a third searches the store and the log for a locked password after a fill. No test
  searches every error.

## Out of scope

- How the browser finds a control. The feature that drives it owns that.
