# Places

## What you get

You keep one list of the sites, email addresses, mail domains and phone numbers that nixie deals
with. You mark the ones you know, and you block the ones nixie must never reach. A mark allows
nothing by itself: your rules name the whole list as `@known` or `@blocked`, so one rule covers
everyone you know and you never write a rule for each person.

You change the list on its own page, or press "Mark known" on a card. The assistant can block a
place at once, and can propose up to 20 places to know on one card.

## The whole feature

```ts
// modules/places. Everything here is new, unless a comment says who has built it.
export function createPlaces(options: PlacesOptions) {
  const kit = defineFeature<PlacesTables>()({
    name: 'places',
    subjects: { place: { shortIDPrefix: 'plc' } },
    migrations: PLACES_MIGRATIONS,
    uses: {}, // no network, no secret, no timer
  });

  const feature = kit.feature({
    about: 'keep the places you know and the ones nixie must never reach.',
    operations: {
      'places.list': kit.operation(buildListPlaces(options)),
      'places.block': kit.operation(buildBlockPlace(options)), // at once
      'places.remove': kit.operation(buildRemovePlace(options)), // at once, never a blocked place
      'places.propose': kit.operation(buildProposePlaces(options)), // always asks you
      'places.mark': kit.operation(buildMarkPlace(options)),
      'places.rename': kit.operation(buildRenamePlace(options)),
      'places.lift-block': kit.operation(buildLiftBlock(options)), // takes a passkey tap
    },
    projections: [kit.projection(placesProjection)],
    forgetWidens: readIsBlockedEntry, // forgetting a blocked place lifts the block, so it takes a tap
  });

  return {
    feature,
    isKnown: buildListKeeper(kit, 'known'), // ListKeeper, from @heynixie/rules
    isBlocked: buildListKeeper(kit, 'blocked'),
    isOwn: buildOwnKeeper(options.own),
    readOffers: buildMarkKnownOffer(kit, options), // the "Mark known" choice on a card
  };
}
```

The app wires it. Rules already has `placeLists`, `cardOffers` and `tapLevels`, and nothing fills
the first two yet.

```ts
const places = createPlaces({
  own: [google.readOwnPlaces, texts.readOwnPlaces], // each joins when its feature is built
  readIsActing: computer.readIsActing, // left out until the computer is built
});

createRules({
  // …existing options
  placeLists: { '@known': places.isKnown, '@blocked': places.isBlocked, '@owner': places.isOwn },
  cardOffers: places.readOffers,
});

// in TAP_LEVELS. places.lift-block keeps the usual level, a tap in the last ten minutes
{ 'places.mark': 'none', 'places.propose': 'none' }

// in buildNixieCapabilities
'places.list': ['you', ...threads],
'places.block': ['you', ...threads],
'places.remove': ['you', ...threads],
'places.propose': threads,
'places.mark': ['you'],
'places.rename': ['you'],
'places.lift-block': ['you'],

// in buildNixieBaseRules, so every installation has it. It is the only rule that places needs
{
  name: 'deny-blocked',
  ruling: 'deny',
  impact: {
    destinations: [
      { kind: 'host', in: ['@blocked'] }, // every way to reach the site, a page read included
      { kind: 'address', in: ['@blocked'] },
      { kind: 'phone-number', in: ['@blocked'] },
    ],
  },
  note: 'nixie never reaches a place you blocked. Without this rule, a block does nothing.',
}
```

The starter rule `allow-undoable-changes` already lets the assistant block a place or take one off
the known list. The rules that use `@known` come with the features that send, such as
[mail](mail.md).

## What changes from v1, and why

- **A block is an entry in the list.** v1 rewrites a generated deny rule each time you block a
  place. Here one rule you can read denies `@blocked`, and places never edits a rule.
- **The assistant blocks any place at once.** In v1 it blocks at once only a place that already has
  an entry, and proposes the rest. Blocking only takes freedom away, so it needs no card.
- **One tool proposes a place, with or without a name.** v1 has a second tool for one contact.
- **Approving a proposal takes no passkey tap.** Marking the same place known on the page takes none
  either, and you can take a mark back at once.
- **nixie's own phone number stays with the feature that has it.** v1 stores a copy in places, which
  can outlive the number.
- **You can forget an entry for good**, as with every other record in nixie.

Everything else stays as in v1. A builder could overlook these:

- A site covers itself alone when it is known, and its subdomains too when it is blocked.
- `www.shop.example` and `shop.example` are one place.
- An address matches in any capitals, in the list and in a rule you write by hand.
- A key that covers subdomains can't name a public suffix, such as `*.co.uk`.
- One bad place refuses a whole proposal before you see a card.
- "Mark known" on a card never lifts a block.

### What shouldn't come along

- **Chat handles.** v1 has a kind for them, and no chat channel exists that could use one.
- **Entries in a form that nixie can't read.** v1 keeps them only for contacts it moved from an
  older release.
- **The host commands that list, mark and unmark places.** The page and the assistant do all three.
  The commands would need rows and rules of their own for the host.
- **The seed file in a repo.** The list lives in nixie, and a second copy can disagree with it.
- **The `detail` switch on the assistant's list.** An entry is one short line, so the list always
  gives all of it.

## Choices only you can make

1. **May the assistant block a place that isn't on your list without asking?** My pick is yes. You
   see it in the conversation, and lifting it takes you one tap.
2. **Should approving a proposal take a passkey tap, as in v1?** My pick is no, because marking a
   place known takes none.
3. **Does marking a whole mail domain known, such as `@shop.example`, let nixie write to anyone
   there without asking?** v1 does. My pick is yes, because you chose the whole domain, and you can
   mark one address instead.

## The detail a builder needs

### What counts as one place

You or the assistant give a place as text. One function, `parsePlace`, reads it, and every operation
and list uses that function.

| You write                            | Kind                     | Kept as              | Covers                                         |
| ------------------------------------ | ------------------------ | -------------------- | ---------------------------------------------- |
| `https://www.Shop.example:8443/cart` | site                     | `shop.example`       | the site. A block also covers its subdomains   |
| `*.shop.example`                     | site, with subdomains    | `*.shop.example`     | the site and every subdomain                   |
| `Robin@Shop.example`                 | address                  | `robin@shop.example` | that address                                   |
| `@shop.example`                      | mail domain              | `@shop.example`      | every address there                            |
| `@*.shop.example`                    | mail domain, with others | `@*.shop.example`    | every address there and at its subdomains      |
| `+44 7700 900123`                    | number                   | `+447700900123`      | that number, from 6 to 15 digits after the `+` |

- Host names are read as a browser reads them, so a lookalike in another alphabet is another place.
  A URL whose host holds a backslash is unreadable.
- `www.` stays when the rest is a public suffix. v1's package for public suffixes, `tldts`, comes
  along.

### Operations

```ts
type Refused =
  | { kind: 'unreadable'; place: string }
  | { kind: 'public-suffix'; place: string }
  | { kind: 'yours'; place: string } // one of your own places, which nothing here changes
  | { kind: 'blocked'; placeID: PlaceID } // lift the block first
  | { kind: 'missing' }
  | { kind: 'assistant-acting' }; // only for you, on the page

'places.mark':       { place: string; name?: string }  → { placeID, isNew }
'places.block':      { place: string }                 → { placeID, isNew } // a known place turns blocked
'places.rename':     { placeID; name: string | null }  → null
'places.remove':     { placeID }                       → null
'places.lift-block': { placeID; then: 'known' | 'remove' } → null // refuses one that isn't blocked

'places.propose': { places: { place: string; name?: string; why: string }[] } // 1 to 20
  → { marked: { placeID, place }[]; leftOut: { place, reason: 'blocked' | 'yours' }[] }

'places.list': {
  level?: 'known' | 'blocked' | 'yours';
  kind?: 'site' | 'address' | 'mail-domain' | 'number';
  query?: string; // in the place or its name, in any capitals
  covers?: string; // the entries that cover this one place, the most specific first
  limit?: number; // 1 to 200, 50 when left out
  after?: string;
} → { places: { placeID: PlaceID | null; place; kind; level; name; addedBy; addedAtMs }[]; total; nextAfter }
```

| Operation                          | `widensAccess` | Undoable | Card                                                              |
| ---------------------------------- | -------------- | -------- | ----------------------------------------------------------------- |
| `places.mark`                      | yes            | yes      | none, because only you call it                                    |
| `places.propose`                   | yes            | yes      | always, with one line for each place: the place, its name and why |
| `places.lift-block`                | yes            | yes      | none. It takes a tap                                              |
| `places.block`, `remove`, `rename` | no             | yes      | none under the starter rules                                      |

- None of them reaches a place outside nixie, so each has no destination.
- A place you hold already keeps its entry, its name and its time. `isNew` is then false.
- `places.propose` refuses the whole call when one place is unreadable, a public suffix, yours or
  blocked. The refusal names each bad place. A place that you block while the card waits is left
  out, and the result says so.
- The proposal's card has one field over `['places']`, so you can take a place out before you
  approve. The assistant reads in its result which ones you marked.
- Your own places have no `placeID`, because nothing stores them.
- While the assistant acts in a browser, each change you make on the page is refused, because the
  browser it drives could be showing this page. Without `readIsActing`, nothing is refused.

### The lists that rules read

```ts
export interface PlacesOptions {
  // Your own places, read live from each feature that has some.
  readonly own: readonly WiredReadPort<[], readonly OwnPlace[]>[];
  readonly readIsActing?: WiredReadPort<[], boolean>;
}

interface OwnPlace {
  readonly place: string; // 'robin@home.example', '+15550100003'
  readonly sinceSeq: number; // the seq of the event that made it yours
}

// ListKeeper, built in rules: called for each destination and each contact of an action
await places.isBlocked(wired, { kind: 'host', id: 'cdn.ads.example' }); // → { sinceSeq: 4181 } or null
```

- A keeper works out each key that could cover the place, such as `cdn.ads.example`,
  `*.cdn.ads.example` and `*.ads.example`, and looks them all up. `isBlocked` also looks up each
  parent with no `*`. It opens no sealed text.
- It answers for the kinds `host`, `address` and `phone-number`, and gives null for any other. Rules
  asks about the host of an origin by itself, so a block holds on any port.
- The list is read as it stands at each ruling, attempts and redirects included. Nothing caches it.
- `sinceSeq` is the seq of the event that set the entry's level. Rules compares it with your answer
  on a card, so a block that you made after you approved stops the action.
- A site can be known and blocked by two entries. Both lists then hold it, and the deny wins.
- `readOffers` gives `{ label: 'Mark shop.example known', operation: 'places.mark', input }` when
  all destinations of the action are one place, and that place isn't known, blocked or yours. It
  counts destinations and not contacts, so a mail offers the person and never the mail service.

### What is stored

| Event, on `places.place` | In clear               | Sealed                    |
| ------------------------ | ---------------------- | ------------------------- |
| `places.added`           | kind, level, key       | the place, its name       |
| `places.changed`         | level, when it changed | the name, when it changed |
| `places.removed`         | nothing                | nothing                   |

The key is `tx.fingerprint` of the kept form, so the log shows no address and no number.

`places_places` has one row for each entry: `place_id`, `kind`, `level`, `key` (unique),
`level_seq`, `added_event_id`, `name_event_id`, `added_by` and `added_at_ms`. The page and
`places.list` open the sealed words of the rows they show. `query` opens each entry, because the
list is short.

### The page

"Places" is in the menu, at `/places`.

- A form adds a place: the place, Known or Blocked, and a name.
- The list shows your own places first, then the known ones, then the blocked ones. Each row shows
  the kind, the name and who added it. You switch it between Known and Blocked, edit its name, or
  remove it. Your own rows say "Your own" and have no controls.
- Switching a blocked place to Known, or removing it, runs `places.lift-block` and asks for a tap.
- Forget is on each row. It runs `kernel.forget`, which erases the words as well. For a blocked
  place the page says that nixie can reach the place again, and the forget takes a tap.
- While the assistant acts in a browser, an alert says so and the controls are off.

The module also names a place for other pages, such as the place "Sam" on the activity page.

### When something comes in the middle

- **You block a person while a mail to them waits.** The mail's next attempt asks the rules again
  and ends without going. An attempt that is already out finishes, and no other follows.
- **You block the site of a service**, such as your mail service. nixie's polls and sends through it
  stop too, and the health page names the refused place. The same holds for a model provider.
- **You lift the block later.** What it stopped stays ended. The assistant can ask again.
- **You act yourself.** Rules never judge your own actions, so a block holds the assistant and its
  tasks, and not you.

The assistant isn't told when you change the list. It reads the list when it needs it, and a denied
action names the rule.

## How it's built

Rules has the lists, the card offers and the tap levels built, with tests. Three steps are left:

1. `parsePlace`, the table, the seven operations and the four ports, with the wiring, the grants and
   `deny-blocked`.
2. A change in rules: `is-places-match.ts` compares an entry of the kind `address` in any capitals.
3. The page, and a change in the web client: a card's field that edits a list shows a tick beside
   each item. Today the client can't edit a list on a card.

Port these v1 tests to prove it:

- `modules/policy/src/place/*.test.ts`, for the forms, what covers what, and lookalikes.
- `apps/server/src/place/*.test.ts`, for the tools and what each refuses.
- `modules/api/src/place/create-place-procedures.heavy.test.ts`, for the page's operations and taps.
- `modules/policy/src/action/write-approval-places.test.ts`, for "Mark known".
- `apps/web/src/routes/places.test.tsx` and `apps/web/src/place/*.test.ts`, for the page.

Add tests for a block between approval and attempt, an address in other capitals in the list and in
a hand-written deny, and a forget of a blocked place, which is refused without a tap.

In `bun verify`, bring back the journeys of v1's places map: the page, the two levels, one mark that
lets both a fetch and a browser open a site, and "Mark known" on a card. Add one that blocks a site
and then has the assistant fetch it.
