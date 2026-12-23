# Places

A place is somewhere nixie can reach: a site, an email address, a mail domain, a phone number or a
chat handle. You mark the ones you know, and block the ones nixie must never reach. Your rules then
name them together, as `@known` or `@blocked`, so you never list every person in a rule. A mark
allows nothing by itself.

Places is a feature of its own, with its own page. Through the distribution, it gives the
[rules](../core/rules.md) three lists, and it never learns who reads them. Mail needs it first.

This is an early sketch. It tests the core contracts, and the feature gets its full design before it
is built.

## Behaviours

| Behaviour in v1                                                                                                                                   | In v2   | Why, when changed                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------- |
| `@known` covers what you marked, and `@owner` your own addresses and numbers. A mark grants nothing by itself                                     | kept    |                                                                                          |
| A blocked place is refused for every action, reads included, whatever an allow says                                                               | kept    |                                                                                          |
| nixie rewrites a deny rule with each place you block                                                                                              | changed | One starter rule denies `@blocked`, and places keeps the list. Places never edits a rule |
| A site covers itself. `*.shop.example` adds its subdomains, and `@shop.example` is every address at a mail domain. A lookalike never matches      | kept    |                                                                                          |
| A block on a site also catches its subdomains                                                                                                     | kept    |                                                                                          |
| `www.`, capitals, a port and a trailing dot don't make another place                                                                              | kept    |                                                                                          |
| A key that covers subdomains can't name a whole public suffix, such as `co.uk`                                                                    | kept    |                                                                                          |
| One entry for each place. Marking a place you already hold changes nothing and gives its ID                                                       | kept    |                                                                                          |
| When two entries cover a place, the most specific one counts, and your own beats a known one                                                      | kept    | A block still wins, because a deny does                                                  |
| Marking a place known or blocking it takes no tap. Lifting a block, or removing a blocked place, does                                             | kept    |                                                                                          |
| "Mark known" on a card, when everything the action reaches is one place. It never lifts a block                                                   | kept    |                                                                                          |
| The assistant proposes 1 to 20 places, known or blocked, each with a reason. You tick which. This always asks and takes a tap                     | kept    |                                                                                          |
| One bad place refuses the whole proposal before a card is made                                                                                    | kept    |                                                                                          |
| A second tool asks for one contact, with a name                                                                                                   | changed | A proposal of one place, with a name, is the same request                                |
| The assistant blocks a place, or takes one off the known list, at once, and you see a notice                                                      | kept    | The notice is the action's own row in the conversation                                   |
| The assistant can't lift or remove a block that way, or touch your own places                                                                     | kept    |                                                                                          |
| The assistant lists places by level, kind or words, or asks which entry covers one place, 50 at a time                                            | kept    |                                                                                          |
| The page lists your own first, then the known, then the rest, with the kind, the name and who added each. You add, rename, block and remove there | kept    |                                                                                          |
| No place changes from the page while the assistant acts in a browser                                                                              | kept    |                                                                                          |
| Your own places come from connected accounts and from nixie's phone number, and nothing on the page changes them                                  | kept    |                                                                                          |
| nixie's phone number is stored as an entry                                                                                                        | changed | Places reads it from the feature that has it, so it leaves when the number does          |
| A redirect is judged by the blocks as they stood when the call began                                                                              | changed | It is judged by the blocks as they stand, so a new block works at once                   |
| An address, a number or a handle stays out of the open part of the log                                                                            | kept    |                                                                                          |
| The host's commands list, mark and unmark places                                                                                                  | kept    | They act as you                                                                          |
| A file in a repo seeds places, and blocked addresses stay out of its export                                                                       | dropped | The owner dropped definition files                                                       |

## In code

```ts
// You, on the page, on a card or from the host.
await you.act('places.mark', { place: 'sam@shop.example', name: 'Sam' });
// { kind: 'marked', placeID: 'plc_7k3m', isNew: true }
// or { kind: 'is-blocked', placeID }: lift the block first
// or { kind: 'refused', reason: 'unreadable' | 'public-suffix' | 'yours' }
await you.act('places.block', { place: '*.ads.example' });
await you.act('places.rename', { placeID, name: null });
await you.act('places.remove', { placeID }); // refuses a blocked place
await you.act('places.lift-block', { placeID, then: 'known' }); // or 'remove'

// The assistant.
await assistant.act('places.propose', {
  places: [
    { place: '@library.example', level: 'known', name: null, why: 'Renewals come from here' },
  ],
});
await assistant.act('places.list', { covers: 'forms.library.example' });
```

```ts
export interface PlacesOptions {
  // Your own places, read from each feature that has some. Nothing here is stored.
  readonly own: readonly WiredReadPort<[], readonly OwnPlace[]>[];

  // Whether the assistant is acting in a browser, where it could reach this page.
  readonly readIsActing: WiredReadPort<[], boolean>;
}

interface OwnPlace {
  readonly place: string; // 'robin@home.example', '+61 3 7010 0000'
  readonly sinceMs: number;
}

// The distribution gives the lists to rules.
const places = createPlaces({ own: [google.readOwnPlaces, texts.readOwnPlaces], readIsActing });

createRules({
  // …existing options
  placeLists: {
    '@known': places.isKnown, // NEW: answers { sinceMs } or null
    '@blocked': places.isBlocked,
    '@owner': places.isOwn,
    '@assistant': mail.isOwnAddress,
  },
  cardOffers: places.readOffers, // NEW
});
```

The starter rules and the tap levels belong to the distribution:

```ts
const starterRules = [
  { name: 'deny-blocked', ruling: 'deny', destinations: ['@blocked'] },
  { name: 'allow-narrowing-places', ruling: 'allow', effects: ['places.block', 'places.remove'] },
];
const tapLevels = {
  'places.mark': 'none',
  'places.propose': 'recent',
  'places.lift-block': 'recent',
};
```

- `places.propose`, `places.mark` and `places.lift-block` widen access. The capabilities table gives
  the assistant and tasks no row for the last two.
- `isBlocked` also covers the subdomains of a site with no `*`. `isKnown` covers the site alone.
- A list reads a contact as a host, so blocking a provider's site stops the actions and polls that
  go through it.
- `readOffers` gives `{ label: 'Mark shop.example known', operation: 'places.mark', input }` when
  all destinations are one place that isn't blocked, known or yours.

| Event, on `places.place` | Clear                     | Sealed              |
| ------------------------ | ------------------------- | ------------------- |
| `places.added`           | kind, level, who added it | the place, its name |
| `places.changed`         | level                     | the name            |
| `places.removed`         | nothing                   | nothing             |

Forgetting a place removes its entry. For a blocked one, the list of what goes says that nixie can
reach the place again.

Prompt words, on `places.propose`: "Use it when work keeps needing a place that isn't known yet, or
a send was held because of who it goes to."

## What it needs from the core

- **Rules:** a list that answers with when the place joined, so that a block made after an approval
  stops the next attempt.
- **Rules:** a list matched against contacts as well as destinations.
- **Kernel's actions:** a card line that you can untick, so you approve some places of a proposal.
- **Rules and devices:** a tap level for one operation, with `'none'` for one that widens access.
- **Kernel's forgetting:** a forget that ends a block takes the tap that lifting it takes.
- **Web server:** a page of the feature's own, in the list of pages.
