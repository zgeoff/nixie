# Places

## What you get

You keep one list of the sites, email addresses, mail domains and phone numbers that nixie deals
with. You mark the ones you know, and you block the ones nixie must never reach. A mark allows
nothing by itself: your rules name the whole list as `@known` or `@blocked`, so one rule covers
everyone you know and you never write a rule for each person.

You change the list on its own page, press "Mark known" on a card, or type a command on nixie's own
machine. The assistant can block a place on your list at once, or take it off. It can also propose
up to 20 places on one card, each to know or to block.

## The whole feature in code

```ts
await you.act('places.mark', { place: 'sam@example.org', name: 'Sam' }); // → { placeID, isNew: true }

await assistant.act('places.propose', {
  places: [{ place: 'shop.example', level: 'known', why: 'You order from it every week' }],
}); // → { marked: [{ placeID, place: 'shop.example', level: 'known' }] }, once you say yes

// a rule names the whole list
{ kind: 'address', in: ['@known'] }
```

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
      'places.block': kit.operation(buildBlockPlace(options)), // at once, for a place on the list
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
    isKnown: buildListKeeper(kit, options, 'known'), // fits the ListKeeper of rules, see below
    isBlocked: buildListKeeper(kit, options, 'blocked'),
    isOwn: buildOwnKeeper(options),
    readOffers: buildMarkKnownOffer(kit, options), // the "Mark known" choice on a card
  };
}
```

## What changes from v1, and why

- **A block is an entry in the list.** v1 rewrites a generated deny rule each time you block a
  place. Here one rule you can read denies `@blocked`, and places never edits a rule.
- **One tool proposes a place, with or without a name.** v1 has a second tool for one contact. The
  card shows a name only for a new entry, because a yes never renames a place you hold already.
- **Approving a proposal takes no passkey tap, unless it lifts a block.** Marking the same place
  known on the page takes none either, and you can take a mark back at once.
- **The list lives only in nixie.** v1 also reads a seed file from a repo.
- **nixie's own phone number stays with [texts](texts.md)**, which hands it to places. v1 keeps it
  as an entry in places.
- **The conversation shows no line when the assistant blocks or removes a place.** v1 leaves one
  there. In v2 the [activity](activity.md) list shows it, and the places page shows the list as it
  stands.
- **A block of an address also covers its forms with a plus part.** Blocking `robin@shop.example`
  stops a mail to `robin+news@shop.example` too. Blocking a form with a plus part also stops the
  longer forms of it, such as `robin+news+daily@shop.example`, and leaves the address before the
  first plus open. A known address still covers itself alone.
- **You can't block a public suffix**, such as `co.uk`, because a block covers every site under it.
- **v2 lets you forget an entry for good**, as with every other record in nixie.

Everything else stays as in v1. A builder could overlook these:

- A site covers itself alone when it is known, and its subdomains too when it is blocked.
- `www.shop.example` and `shop.example` are one place.
- An address matches in any capitals, in the list and in a rule you write by hand.
- A key that covers subdomains can't name a public suffix, such as `*.co.uk`.
- One bad place refuses a whole proposal before you see a card.
- The assistant can propose to know a place you blocked. Approving that lifts the block.
- The assistant blocks at once only a place that is on the list already. It proposes any other.
- The assistant can see who added each place. In v1 it asks for that with a `detail` switch.
- "Mark known" on a card never lifts a block.
- Marking a whole mail domain known, such as `@shop.example`, makes every address there known. A
  rule that lets nixie write to known places then covers anyone there. You can mark one address
  instead.

### What shouldn't come along

- **Chat handles.** v1 has a kind for them, and no chat channel exists that could use one.
- **Entries in a form that nixie can't read.** v1 keeps them only for contacts it moved from an
  older release.

## Choices only you can make

**Does approving a proposal to know a place take a passkey tap?** My pick is no, because marking the
same place known on the page takes none. A proposal that lifts a block takes one either way. v1
takes a tap for every proposal.

## The detail a builder needs

### What counts as one place

You or the assistant give a place as text. One function, `parsePlace`, reads it, and every operation
and list uses that function.

| You write                            | Kind                     | Kept as              | Covers                                           |
| ------------------------------------ | ------------------------ | -------------------- | ------------------------------------------------ |
| `https://www.Shop.example:8443/cart` | site                     | `shop.example`       | the site. A block also covers its subdomains     |
| `*.shop.example`                     | site, with subdomains    | `*.shop.example`     | the site and every subdomain                     |
| `Robin@Shop.example`                 | address                  | `robin@shop.example` | that address. A block also covers its plus forms |
| `@shop.example`                      | mail domain              | `@shop.example`      | every address there                              |
| `@*.shop.example`                    | mail domain, with others | `@*.shop.example`    | every address there and at its subdomains        |
| `+44 7700 900123`                    | number                   | `+447700900123`      | that number, from 6 to 15 digits after the `+`   |

- Host names are read as a browser reads them, so a lookalike in another alphabet is another place.
  A URL whose host holds a backslash is unreadable.
- The domain of an address and of a mail domain is read in the same way. So `robin@bücher.example`,
  `robin@xn--bcher-kva.example` and `robin@bücher.example.` are one place. Rules hands a keeper the
  domain in its own letters, and the keeper runs this function on what it is given.
- Text with a name around an address, such as `Robin <robin@shop.example>`, is unreadable, because
  the name could look like another address. So is an address with a space, a bracket, a quote, a
  comma, a `*`, a character that doesn't show or shows as a blank, or one that only looks like
  another, such as the wide form of `@`.
- Digits with no `+` and no dot are unreadable, with dashes between them too. A browser would read
  them as an IP address or as the name of a site.
- An IPv4 address in its IPv6 form, such as `[::ffff:93.184.216.34]`, is the IPv4 address, because a
  request to it reaches the same machine.
- `www.` stays when the rest is a public suffix. v1's package for public suffixes, `tldts`, comes
  along.

### Operations

```ts
type Refused =
  | { kind: 'unreadable'; place: string }
  | { kind: 'public-suffix'; place: string }
  | { kind: 'yours'; place: string } // one of your own places, which nothing here changes
  | { kind: 'blocked'; placeID: PlaceID } // lift the block first
  | { kind: 'not-blocked' } // nothing to lift
  | { kind: 'missing' }
  | { kind: 'twice'; place: string } // one proposal names a place two times
  | { kind: 'not-listed'; place: string } // for the assistant, which has to propose it
  | { kind: 'already'; placeID: PlaceID } // the assistant blocks a place that is blocked
  | { kind: 'assistant-acting' }; // only for you on the page, and never for a mark with onCard

'places.mark':       { place: string; name?: string; onCard?: true } → { placeID, isNew }
'places.block':      { place: string; name?: string }  → { placeID, isNew } // a known place turns blocked
'places.rename':     { placeID; name: string | null }  → null
'places.remove':     { placeID }                       → null
'places.lift-block': { placeID; becomes: 'known' | 'removed' } → null // refuses one that isn't blocked

'places.propose': {
  places: { place: string; level: 'known' | 'blocked'; name?: string; why: string }[]; // 1 to 20
} → {
  marked: { placeID: PlaceID | null; place; level }[]; // null for one of your own
} // refused with { kind: 'refused-places', places: Refused[] }

'places.list': {
  level?: 'known' | 'blocked' | 'yours';
  kind?: 'site' | 'address' | 'mail-domain' | 'number';
  query?: string; // in the place or its name, in any capitals
  covers?: string; // the entries that cover this one place, the most specific first
  limit?: number; // 1 to 200, 50 when left out
  after?: PlaceID;
} → { places: { placeID: PlaceID | null; place; kind; level; name; addedBy; addedAtMs }[]; total; nextAfter;
      isPageClosed?: true } // for your page, while the assistant acts in a browser
// place is null when its words can't be read. The entry still counts, and you can still remove it
```

| Operation                          | `widensAccess` | Undoable | Card                                                         |
| ---------------------------------- | -------------- | -------- | ------------------------------------------------------------ |
| `places.mark`                      | yes            | yes      | none, because only you and the host commands call it         |
| `places.propose`                   | yes            | yes      | always. Each line shows a place, its level, its name and why |
| `places.lift-block`                | yes            | yes      | none. It takes a tap                                         |
| `places.block`, `remove`, `rename` | no             | yes      | none under the starter rules                                 |

- None of them reaches a place outside nixie, so each has no destination.
- `places.list` gives your own places first, all of them on the first page and outside the limit,
  and then the oldest entry first. An `after` that it doesn't know is refused, and the refusal says
  to call again without one.
- Approving a proposal to block a known place turns it blocked.
- A place you hold already keeps its entry, its name and its time. `isNew` is then false.
- `places.propose` says `widensAccess` even when it only blocks, so it always asks. It refuses the
  whole call when one place is unreadable, a public suffix or one of your own to block. The refusal
  names each bad place. A place of yours proposed as known counts as marked.
- When a proposal would make a blocked place known, its card says that this lifts the block. The
  operation declares `effects: ['places.propose', 'places.lift-block']`. Each impact names
  `['places.propose']`, and adds `places.lift-block` only when the proposal lifts a block. An impact
  that named none would count as both, and every proposal would then take a tap.
- When you block a proposed place while the card waits, your next press finds the card out of date.
  The card is drawn again, says that it lifts the block, and then takes the tap.
- The proposal's card has one field over `['places']`, so you can take a place out before you
  approve. The assistant reads in its result which ones you marked. The kernel adds what you changed
  on the card to that result, so places keeps no list of what you took out.
- The host commands are `places list`, `places mark-known` and `places unmark`, as in v1. Each
  prints JSON. Unmarking refuses an ID that no known place has. They run `places.list`,
  `places.mark` and `places.remove` through the host's one call, `act`. `HOST_ACTIONS` lists those
  three, and the host socket refuses every other operation of places.
- Your own places have no `placeID`, because nothing stores them.
- `isYou` tells a change of yours from the assistant's. The assistant blocks only what is on the
  list, and gets `already` for a place that is blocked. You and the host commands may add a place.
- While the assistant acts in a browser, nixie refuses each change you make on the page but a
  forget, because the browser it drives could be showing this page. The page turns its Forget button
  off then too. Without `readIsActing`, nothing is refused.
- "Mark known" on a card works then too, as in v1. The card's choice sends `onCard: true`, which the
  page never sends. The entry then says that a card added it. `act` passes on whatever a host
  command sends, so places ignores `onCard` from the host.

### The lists that rules read

```ts
export interface PlacesOptions {
  // Whether the actor is you, on your own page.
  readonly isYou: (actor: Actor) => boolean;

  // Your own places, read live from each feature that has some.
  readonly own: readonly WiredReadPort<[], readonly OwnPlace[]>[];
  readonly readIsActing?: WiredReadPort<[], boolean>;

  // The kinds of place that the lists and the card's choice read as a site. ['host'] when left out.
  readonly hostKinds?: readonly string[];
}

interface OwnPlace {
  readonly place: string; // 'robin@home.example', '+15550100003'
  readonly sinceSeq: number; // the seq of the event that made it yours
}

// Places declares this shape itself, because one feature never imports another. Rules calls it for
// each destination and each contact of an action.
await places.isBlocked(wired, { kind: 'host', id: 'cdn.ads.example' }); // → { sinceSeq: 4181 } or null
```

- A keeper works out each key that could cover the place, such as `cdn.ads.example`,
  `*.cdn.ads.example` and `*.ads.example`, and looks them all up. `isBlocked` also looks up each
  parent with no `*`. It opens no sealed text.
- A keeper throws for an address, a number or a site that it can't read. Rules then takes the place
  as one that may be on the list: `deny-blocked` asks you, and no allow through `@known` covers it.
  Your yes doesn't send it either, because nixie still can't tell whether the place is blocked. So a
  feature that sends gives rules the address alone, with no name around it. It refuses a bad address
  or number itself, as [mail](mail.md) does, so you never get a card whose yes does nothing.
- It answers for `address`, `phone-number` and each kind in `hostKinds`, and gives null for any
  other. Rules asks about the host of an origin by itself, so a block holds on any port.
- If you say yes to the question on the [wallet](wallet.md) page, `hostKinds` and `deny-blocked`
  take `payment-frame` too. Blocking a site then also stops its payment frame inside another shop.
  The ID of a frame is an origin, such as `https://pay.example`, and a keeper takes the host from
  it.
- The list is read as it stands at each ruling, attempts and redirects included. Nothing caches it.
- `sinceSeq` is the seq of the event that set the entry's level, and the newest one when two entries
  cover the place. Rules compares it with your answer on a card, so a block that you made after you
  approved stops the action.
- A site can be known and blocked by two entries. Both lists then hold it, and the deny wins.
- `readOffers` gives `{ label: 'Mark shop.example known', operation: 'places.mark', input }` when
  all destinations of the action are one place, and that place isn't known, blocked or yours. The
  input has `onCard: true`. The offer counts only destinations, so a mail offers the person and
  never the mail service.

### What is stored

| Event, on `places.place` | In clear                                     | Sealed                    |
| ------------------------ | -------------------------------------------- | ------------------------- |
| `places.added`           | kind, level, key, who added it               | the place, its name       |
| `places.changed`         | level, when it changed; whether the name did | the name, when it changed |
| `places.removed`         | nothing                                      | nothing                   |

The key is `tx.fingerprint` of the kept form, so the log shows no address and no number.

`places_places` has one row for each entry: `place_id`, `kind`, `level`, `key` (unique),
`level_seq`, `added_event_id`, `name_event_id`, `name_seq`, `added_by` and `added_at_ms`. The page
and `places.list` open the sealed words of the rows they show. `query` opens each entry, because the
list is short.

### The page

"Places" is in the menu, at `/places`.

- A form adds a place: the place, Known or Blocked, and a name. When the list holds the place
  already, the page says so.
- The list shows your own places first, then the known ones, then the blocked ones. Each row shows
  the kind, the name and who added it. You switch it between Known and Blocked, edit its name, or
  remove it. Your own rows say "Your own" and have no controls.
- Switching a blocked place to Known, or removing it, runs `places.lift-block` and asks for a tap.
- Forget is on each row. It runs `kernel.forget`, which erases the words as well. For a blocked
  place the page says that nixie can reach the place again, and the forget takes a tap.
- While the assistant acts in a browser, an alert says so and the controls are off. The page alone
  holds back a forget then, because `kernel.forget` asks no feature whether it may run. A forget of
  a blocked place still takes your tap.

The module also names a place for other pages, such as the place "Sam" on the activity page.

### The import from v1

- v1 keeps a place in its directory and a block in one of two rules, `place-blocked` and
  `place-blocked-personal`. The import joins the two. A place that a rule names is blocked, also
  when the directory has no entry for it. The import of the rules leaves these two out, because
  `deny-blocked` does their work. The history keeps their changes
  [without the lists](import-from-v1.md), so those records hold no place that you later forget. The
  old records of a place that has no entry here, such as one you removed, keep no words either,
  because nothing could forget them.
- When one of the two rules stopped a call, the answer to it can name the places on the list, and it
  stays in its conversation. Forgetting the place doesn't reach that, and forgetting the
  conversation does. The report says so.
- Each entry keeps its ID, its short ID, its name and its time, and who added it. An entry of v1's
  seed file comes in as one of yours.
- The import leaves out an entry you removed, an entry with neither a mark nor a block, a chat
  handle, text that nixie can't read, and your own places, because the feature that has them names
  them. The report counts what it left out. One of your own that a rule blocks comes in as blocked.
- A blocked place that can't come in, such as a chat handle, stops the import. The report says which
  one it is by its short ID, or by the rule and its place in the rule's list, and never prints it.
- The key needs nixie's own root key, so `StagedStore` gives an importer `fingerprint`, which makes
  the digest that a live nixie makes.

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

### How the app wires it

Rules already has `placeLists`, `cardOffers` and `tapLevels`, and nothing fills the first two yet.

```ts
const places = createPlaces({
  own: [google.readOwnPlaces, texts.readOwnPlaces], // each joins when its feature is built
  readIsActing: computer.readIsActing, // left out until the computer is built

  // The host of a repository has a kind of its own, because a rule that names a host also covers
  // each site an action contacts, and here that is the coding service. It joins with coding.
  hostKinds: ['host', 'repository-host'],
});

createRules({
  // …existing options
  placeLists: { '@known': places.isKnown, '@blocked': places.isBlocked, '@owner': places.isOwn },
  cardOffers: places.readOffers,
});

// in TAP_LEVELS. recent is the usual level, a tap in the last ten minutes. It is named here because
// a proposal that lifts a block has places.lift-block in its effects, and the strongest level wins
{ 'places.mark': 'none', 'places.propose': 'none', 'places.lift-block': 'recent' }
// and in alwaysAsk, so that a task's card says that it asks: 'places.propose'

// in buildNixieConsent, so a host command may mark a place with nobody there to ask
widenByRule: [{ actorID: actors.host.id, operations: [...HOST_CODE_OPERATIONS, 'places.mark'] }],

// in buildNixieCapabilities
'places.list': ['you', ...threads, 'host'],
'places.block': ['you', ...threads],
'places.remove': ['you', ...threads, 'host'],
'places.propose': threads,
'places.mark': ['you', 'host'],
'places.rename': ['you'],
'places.lift-block': ['you'],

// in buildNixieBaseRules, so every installation has them. Places needs no other rule
{
  name: 'deny-blocked',
  ruling: 'deny',
  impact: {
    destinations: [
      { kind: 'host', in: ['@blocked'] }, // every way to reach the site, a page read included
      { kind: 'address', in: ['@blocked'] },
      { kind: 'phone-number', in: ['@blocked'] },
      { kind: 'repository-host', in: ['@blocked'] }, // joins with coding
    ],
  },
  note: 'nixie never reaches a place you blocked. Without this rule, a block does nothing.',
},
{
  name: 'allow-host-places',
  ruling: 'allow',
  actors: [actors.host.id],
  effects: ['places.mark', 'places.remove'],
  note: "Marking a place known, or unmarking it, never asks when you type it on nixie's own machine.",
}
```

The starter rule `allow-undoable-changes` already lets the assistant block a place or take one off
the known list.

One starter rule lets nixie write to the people you know. It covers [mail](mail.md),
[Google](google.md) and [texts](texts.md), so none of them has such a rule of its own. The first of
the three to be built adds the rule, and each later one adds its effects to it.

```ts
// in buildNixieStarterRules
{
  name: 'allow-sends-to-known',
  ruling: 'allow',
  effects: ['mail.send', 'google.mail-send', 'google.calendar-invite', 'texts.send'],
  impact: {
    destinations: [
      { kind: 'address', in: ['@known', '@owner', '@assistant'] }, // @assistant comes with mail
      { kind: 'phone-number', in: ['@known', '@owner'] }, // nixie's own number is in @owner
    ],
  },
  note: 'A send goes at once when you know everyone it goes to. Any other asks, a reply included.',
}
```

## How it's built

Rules has the lists, the card offers and the tap levels built, with tests. The first step of
[rules](rules.md) makes addresses match in any capitals. Places has two steps:

1. The library `libs/place-form` (NEW), which reads a host, an address and a phone number into the
   one form that nixie compares. [Mail](mail.md), [Google](google.md) and [texts](texts.md) use it
   too, so a send reads an address the way a block does. Then `parsePlace`, the table, the seven
   operations and the four ports, with the wiring, the grants, the two base rules and the host
   commands.
2. The page, and a change in the web client: a card's field that edits a list shows a tick beside
   each item. Today the client can't edit a list on a card.

Port these v1 tests to prove it:

- `modules/policy/src/place/*.test.ts`, for the forms, what covers what, and lookalikes.
- `apps/server/src/place/*.test.ts`, for the tools and what each refuses.
- `apps/server/src/cli/create-place-commands.test.ts` and
  `modules/api/src/host/create-host-place-procedures.heavy.test.ts`, for the host commands.
- `modules/api/src/place/create-place-procedures.heavy.test.ts`, for the page's operations and taps.
- `modules/policy/src/action/write-approval-places.test.ts`, for "Mark known".
- `apps/web/src/routes/places.test.tsx` and `apps/web/src/place/*.test.ts`, for the page.

The tests cover a block at each point of an action, an address in other capitals in the list and in
a hand-written deny, and a proposal that only blocks, which still asks. Test too that nixie refuses
a proposal that lifts a block, and a forget of a blocked place, without a tap. Test a block made
while a proposal's card waits, and "Mark known" on a card while the assistant acts in a browser.
Test a block of a site against a place of another kind in `hostKinds`.

In `bun verify`, bring back the journeys of v1's places map: the page, the two levels, one mark that
lets both a fetch and a browser open a site, and "Mark known" on a card. Add one that blocks a site
and then has the assistant fetch it, and one for the host commands.
