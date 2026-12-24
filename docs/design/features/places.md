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
| Judges a redirect by the blocks                                                                                                                   | changed | It reads the blocks as they stand at that moment                                         |
| An address, a number or a handle stays out of the open part of the log                                                                            | kept    |                                                                                          |
| The host's commands list, mark and unmark places                                                                                                  | kept    | They act as you                                                                          |
| A file in a repo seeds places, and blocked addresses stay out of its export                                                                       | dropped | The owner dropped definition files                                                       |

## In code

```ts
// You, on the page, on a card or from the host.
await you.act('places.mark', { place: 'sam@shop.example', name: 'Sam' });
// → { kind: 'marked', placeID: 'plc_7k3m', isNew: true }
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

The proposal's card draws one line with `edit: { kind: 'schema', path: ['places'], schema }`, so you
untick a place by taking it out of the list. The assistant reads in `edits` which ones stayed.

```ts
export interface PlacesOptions {
  // Your own places, read from each feature that has some. Nothing here is stored.
  readonly own: readonly WiredReadPort<[], readonly OwnPlace[]>[];

  // Whether the assistant is acting in a browser, where it could reach this page.
  readonly readIsActing: WiredReadPort<[], boolean>;
}

interface OwnPlace {
  readonly place: string; // 'robin@home.example', '+15550100003'
  readonly sinceSeq: number; // the log's place of the event that made it yours
}

// The distribution gives the lists to rules. Each answers { sinceSeq }, or null.
const places = createPlaces({ own: [google.readOwnPlaces, texts.readOwnPlaces], readIsActing });

createRules({
  // …existing options
  consent: {
    // …existing choices
    tapLevels: { 'places.mark': 'none', 'places.propose': 'recent', 'places.lift-block': 'recent' },
  },
  placeLists: {
    '@known': places.isKnown,
    '@blocked': places.isBlocked,
    '@owner': places.isOwn,
    '@assistant': mail.isOwnAddress,
  },
  cardOffers: places.readOffers,
});

// The starter rules it brings, beside allow-reads, which names no place.
const starterRules = [
  { name: 'deny-blocked', ruling: 'deny', destinations: ['@blocked'] },
  { name: 'allow-narrowing-places', ruling: 'allow', effects: ['places.block', 'places.remove'] },
];
```

- `places.propose`, `places.mark` and `places.lift-block` widen access. The capabilities table gives
  the assistant and tasks no row for the last two.
- `isBlocked` also covers the subdomains of a site with no `*`. `isKnown` covers the site alone.
- Each list reads a contact by its host, whatever its port or range. So blocking a provider's site
  stops the actions and polls that go through it.
- `readOffers` gives `{ label: 'Mark shop.example known', operation: 'places.mark', input }` when
  all destinations are one place that isn't blocked, known or yours.

| Event, on `places.place` | Clear                     | Sealed              |
| ------------------------ | ------------------------- | ------------------- |
| `places.added`           | kind, level, who added it | the place, its name |
| `places.changed`         | level                     | the name            |
| `places.removed`         | nothing                   | nothing             |

A place is `neverForgotten`, so `kernel.forget` refuses it and names places. Otherwise a forget
would lift a block with no tap. The module's `forgets` runs `places.remove`, which erases the entry
with `tx.forget`. For a blocked place, the module describes `places.lift-block` with
`then: 'remove'`, and its lines say that nixie can reach the place again.

Prompt words, on `places.propose`: "Use it when work keeps needing a place that isn't known yet, or
a send was held because of who it goes to."

## A block, with everything in the middle

You approve a mail to `sam@shop.example`, then block that address.

1. **Before the mail's first attempt.** The kernel asks the rules again. The block is newer than
   your answer, so the deny stops the mail, and the send ends as abandoned.
2. **While an attempt is out.** The attempt runs to its end, and no other follows.
3. **During a pause.** The block is your own action, so it runs. The mail meets it when you resume.
4. **After a crash.** The block is one commit, and the next ruling reads it.
5. **A silent mail service.** The probe reaches the service's own site, which isn't blocked, so
   nixie still finds out whether the mail went.
6. **You block it twice.** The second changes nothing, and gives the same ID and the same time.
7. **You lift the block and mark the address known.** The mail stays ended. The assistant can ask
   again.

## Core designs it uses

- [Rules](../core/rules.md): `ListKeeper`, `CardOffer`, `tapLevels`, and how a deny reads a contact.
- [Outside access](../core/outside-access.md): the places an action names, and those found on the
  way.
- [Background network](../core/background-network.md): a poll of a blocked place stops.
- [Cards and answers](../../architecture/cards-and-answers.md): the edit of a proposal.
- [Events and forgetting](../core/events-and-forgetting.md): `neverForgotten` and `tx.forget`.
- [Devices and taps](../core/devices-and-taps.md): the tap that lifting a block takes.
- [The web client](../core/web-client.md): the module, its page and its `forgets`.
