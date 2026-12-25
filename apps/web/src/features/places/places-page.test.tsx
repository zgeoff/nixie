import { expect, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { DAMAGED_MAY_LEAVE_QUOTES_TEXT } from '../../system/forget/constants.ts';
import { CatchUpContext } from '../../system/live/catch-up-context.ts';
import type { PromptEnd } from '../../system/passkeys/types.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { placesModule } from './places-module.ts';
import { PlacesPage } from './places-page.tsx';
import { buildMockListedPlace } from './test-utils/build-mock-listed-place.ts';

function setupTest() {
  const stub = buildStubNixie({
    'places.list': { places: [], total: 0, nextAfter: null },
    'places.mark': { placeID: 'place-9', isNew: true },
    'places.block': { placeID: 'place-9', isNew: true },
    'places.rename': null,
    'places.remove': null,
    'places.lift-block': null,
    'kernel.forget': {
      erasedEvents: 1,
      erasedResults: 0,
      withdrawnQuestions: 0,
      abandonedSends: 0,
    },
  });

  // What the passkey sheet does once it opens. You close it, until a test says otherwise.
  const sheet: { open: () => PromptEnd } = { open: () => ({ kind: 'cancelled' }) };

  return {
    ...stub,
    sheet,
    nixie: {
      ...stub.nixie,
      passkeys: {
        ...stub.nixie.passkeys,
        prompts: { ...stub.nixie.passkeys.prompts, tap: () => Promise.resolve(sheet.open()) },
      },
    },
    user: userEvent.setup(),
    readChanges: () =>
      stub.calls
        .filter((call) => call.clientActionID !== undefined)
        .map((call) => [call.operation, call.input]),
  };
}

test('it lists your own places first, then the known ones, then the blocked ones, each with its facts', async () => {
  const ctx = setupTest();

  ctx.updateValue('places.list', {
    places: [
      buildMockListedPlace({
        placeID: null,
        place: 'robin@home.example',
        kind: 'address',
        level: 'yours',
        addedBy: null,
      }),
      buildMockListedPlace({ placeID: 'place-1', place: 'ads.example', level: 'blocked' }),
      buildMockListedPlace({
        placeID: 'place-2',
        place: 'sam@shop.example',
        kind: 'address',
        name: 'Sam',
        addedBy: 'card',
      }),
    ],
    total: 3,
    nextAfter: null,
  });

  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  await rendered.findByRole('listitem', { name: 'ads.example' });

  const rows = rendered.getAllByRole('listitem').map((row) => ({
    name: row.getAttribute('aria-label'),
    text: row.textContent,
    controls: within(row)
      .queryAllByRole('button')
      .map((button) => button.textContent),
  }));

  expect(rows).toStrictEqual([
    {
      name: 'robin@home.example',
      text: 'robin@home.exampleEmail address · Your own',
      controls: [],
    },
    {
      name: 'sam@shop.example',
      text: expect.toStartWith('Sam · sam@shop.exampleEmail address · Known · Added from a card'),
      controls: ['Block', 'Change name', 'Remove', 'Forget'],
    },
    {
      name: 'ads.example',
      text: expect.toStartWith('ads.exampleSite · Blocked · Added by you'),
      controls: ['Mark known', 'Add a name', 'Remove', 'Forget'],
    },
  ]);
});

test('it says so when the list holds no places', async () => {
  const ctx = setupTest();
  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  await expect(rendered.findByText('No places yet.')).resolves.toBeInTheDocument();
});

test('it says that the places did not load, and loads them on a press', async () => {
  const ctx = setupTest();

  ctx.updateResult('places.list', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the disk is full',
  });

  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  const again = await rendered.findByRole('button', { name: 'Load them again' });

  ctx.updateValue('places.list', {
    places: [buildMockListedPlace()],
    total: 1,
    nextAfter: null,
  });

  await ctx.user.click(again);

  await expect(
    rendered.findByRole('listitem', { name: 'seeds.example' }),
  ).resolves.toBeInTheDocument();

  expect(rendered.queryByRole('alert')).toBeNull();
});

test('it adds a known place with a name, clears the form and shows the place', async () => {
  const ctx = setupTest();
  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  await rendered.findByText('No places yet.');

  const form = within(rendered.getByRole('form', { name: 'Add a place' }));
  const place = form.getByRole('textbox', { name: 'Site, email address or phone number' });

  await ctx.user.type(place, ' seeds.example ');
  await ctx.user.type(form.getByRole('textbox', { name: 'Name (optional)' }), 'Seed shop');

  ctx.updateValue('places.list', {
    places: [buildMockListedPlace({ name: 'Seed shop' })],
    total: 1,
    nextAfter: null,
  });

  await ctx.user.click(form.getByRole('button', { name: 'Add place' }));
  await rendered.findByRole('listitem', { name: 'seeds.example' });

  expect(form.getByRole('status')).toHaveTextContent('Added “seeds.example” as known.');
  expect(place).toHaveValue('');
  expect(form.getByRole('textbox', { name: 'Name (optional)' })).toHaveValue('');

  expect(ctx.readChanges()).toStrictEqual([
    ['places.mark', { place: 'seeds.example', name: 'Seed shop' }],
  ]);
});

test('it blocks a place that you add as blocked', async () => {
  const ctx = setupTest();
  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  await rendered.findByText('No places yet.');

  const form = within(rendered.getByRole('form', { name: 'Add a place' }));

  await ctx.user.type(
    form.getByRole('textbox', { name: 'Site, email address or phone number' }),
    'ads.example',
  );

  await ctx.user.click(form.getByRole('radio', { name: 'Blocked' }));
  await ctx.user.click(form.getByRole('button', { name: 'Add place' }));

  const status = await form.findByRole('status');

  expect({ status: status.textContent, changes: ctx.readChanges() }).toStrictEqual({
    status: 'Added “ads.example” as blocked.',
    changes: [['places.block', { place: 'ads.example' }]],
  });
});

test.each([
  ['Known', '“seeds.example” was on the list already, so nothing changed.'],
  [
    'Blocked',
    "“seeds.example” was on the list already. It's blocked, and its name stays as it was.",
  ],
])('it says that the list held a place already when you add it as %s', async (level, expected) => {
  const ctx = setupTest();

  ctx.updateValue('places.mark', { placeID: 'place-1', isNew: false });
  ctx.updateValue('places.block', { placeID: 'place-1', isNew: false });

  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  await rendered.findByText('No places yet.');

  const form = within(rendered.getByRole('form', { name: 'Add a place' }));

  await ctx.user.type(
    form.getByRole('textbox', { name: 'Site, email address or phone number' }),
    'seeds.example',
  );

  await ctx.user.click(form.getByRole('radio', { name: level }));
  await ctx.user.click(form.getByRole('button', { name: 'Add place' }));

  await expect(form.findByRole('status')).resolves.toHaveTextContent(expected);
});

test.each([
  [{ kind: 'unreadable', place: 'the shed' }, /^nixie can't read “the shed” as a place\./u],
  [{ kind: 'public-suffix', place: '*.co.uk' }, /^“\*\.co\.uk” would cover every site/u],
  [{ kind: 'yours', place: 'robin@home.example' }, /is one of your own places/u],
  [{ kind: 'blocked', placeID: 'place-1' }, /^This place is blocked\./u],
])(
  'it says beside the form why nixie refused a place, and keeps your words: %j',
  async (refusal, expected) => {
    const ctx = setupTest();

    ctx.updateResult('places.mark', { kind: 'refused', actionID: 'action-1', refusal });

    const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

    await rendered.findByText('No places yet.');

    const form = within(rendered.getByRole('form', { name: 'Add a place' }));
    const place = form.getByRole('textbox', { name: 'Site, email address or phone number' });

    await ctx.user.type(place, 'what you wrote');
    await ctx.user.click(form.getByRole('button', { name: 'Add place' }));

    await expect(form.findByRole('alert')).resolves.toHaveTextContent(expected);

    expect(place).toHaveValue('what you wrote');
  },
);

test('it blocks a known place on one press, with no passkey', async () => {
  const ctx = setupTest();

  ctx.updateValue('places.list', { places: [buildMockListedPlace()], total: 1, nextAfter: null });

  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  const block = await rendered.findByRole('button', { name: 'Block' });

  ctx.updateValue('places.list', {
    places: [buildMockListedPlace({ level: 'blocked' })],
    total: 1,
    nextAfter: null,
  });

  await ctx.user.click(block);
  await rendered.findByRole('button', { name: 'Mark known' });

  expect({ changes: ctx.readChanges(), taps: ctx.askedTaps }).toStrictEqual({
    changes: [['places.block', { place: 'seeds.example' }]],
    taps: [],
  });
});

test.each([
  ['Mark known', 'known', 'The place is still blocked.'],
  ['Remove', 'removed', 'The place was not removed, and is still blocked.'],
])(
  'it asks for your passkey on %s for a blocked place, and changes nothing without it',
  async (label, becomes, lead) => {
    const ctx = setupTest();

    ctx.updateResult('places.lift-block', { kind: 'needs-tap', level: 'recent', hasPasskey: true });

    ctx.updateValue('places.list', {
      places: [buildMockListedPlace({ level: 'blocked' })],
      total: 1,
      nextAfter: null,
    });

    const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

    const button = await rendered.findByRole('button', { name: label });

    await ctx.user.click(button);

    const alert = await rendered.findByRole('alert');

    expect({ alert: alert.textContent, taps: ctx.askedTaps }).toStrictEqual({
      alert: `${lead} You closed the passkey sheet, so nothing changed.`,
      taps: [
        { kind: 'act', operation: 'places.lift-block', input: { placeID: 'place-1', becomes } },
      ],
    });
  },
);

test('it lifts a block once your passkey allows it', async () => {
  const ctx = setupTest();

  ctx.updateResult('places.lift-block', { kind: 'needs-tap', level: 'recent', hasPasskey: true });

  ctx.updateValue('places.list', {
    places: [buildMockListedPlace({ level: 'blocked' })],
    total: 1,
    nextAfter: null,
  });

  ctx.sheet.open = () => {
    ctx.updateValue('places.lift-block', null);

    ctx.updateValue('places.list', {
      places: [buildMockListedPlace({ level: 'known' })],
      total: 1,
      nextAfter: null,
    });

    return { kind: 'answered', response: { id: 'fern' }, credentialID: 'fern', derived: null };
  };

  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  const mark = await rendered.findByRole('button', { name: 'Mark known' });

  await ctx.user.click(mark);

  await expect(rendered.findByRole('button', { name: 'Block' })).resolves.toBeInTheDocument();

  expect(rendered.queryByRole('alert')).toBeNull();
});

test('it removes a known place on one press', async () => {
  const ctx = setupTest();

  ctx.updateValue('places.list', { places: [buildMockListedPlace()], total: 1, nextAfter: null });

  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  const remove = await rendered.findByRole('button', { name: 'Remove' });

  ctx.updateValue('places.list', { places: [], total: 0, nextAfter: null });

  await ctx.user.click(remove);
  await rendered.findByText('No places yet.');

  expect(ctx.readChanges()).toStrictEqual([['places.remove', { placeID: 'place-1' }]]);
});

test('it says why a change of a place did not happen', async () => {
  const ctx = setupTest();

  ctx.updateResult('places.remove', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'blocked', placeID: 'place-1' },
  });

  ctx.updateValue('places.list', { places: [buildMockListedPlace()], total: 1, nextAfter: null });

  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  const remove = await rendered.findByRole('button', { name: 'Remove' });

  await ctx.user.click(remove);

  const row = within(rendered.getByRole('listitem', { name: 'seeds.example' }));

  await expect(row.findByRole('alert')).resolves.toHaveTextContent(
    'This place is blocked. To lift the block, press Mark known beside it in the list.',
  );
});

test.each([
  ['a new name', 'Seed shop', 'Seed shop'],
  ['no name', ' ', null],
])('it gives a place %s', async (_title, words, name) => {
  const ctx = setupTest();

  ctx.updateValue('places.list', {
    places: [buildMockListedPlace({ name: 'Seeds' })],
    total: 1,
    nextAfter: null,
  });

  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  const change = await rendered.findByRole('button', { name: 'Change name' });

  await ctx.user.click(change);

  const field = rendered.getByRole('textbox', { name: 'Name' });

  await ctx.user.clear(field);
  await ctx.user.type(field, words);

  ctx.updateValue('places.list', {
    places: [buildMockListedPlace({ name })],
    total: 1,
    nextAfter: null,
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect(rendered.queryAllByRole('form', { name: 'Name this place' }).length).toBe(0);
  });

  expect(ctx.readChanges()).toStrictEqual([['places.rename', { placeID: 'place-1', name }]]);
});

test('it keeps the name on Cancel, and on Save when you changed nothing', async () => {
  const ctx = setupTest();

  ctx.updateValue('places.list', {
    places: [buildMockListedPlace({ name: 'Seeds' })],
    total: 1,
    nextAfter: null,
  });

  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  const change = await rendered.findByRole('button', { name: 'Change name' });

  await ctx.user.click(change);
  await ctx.user.type(rendered.getByRole('textbox', { name: 'Name' }), ' and pots');
  await ctx.user.click(rendered.getByRole('button', { name: 'Cancel' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Change name' }));

  const reopened = rendered.getByRole('textbox', { name: 'Name' }).getAttribute('value');

  await ctx.user.click(rendered.getByRole('button', { name: 'Save' }));

  expect(rendered.getByRole('button', { name: 'Change name' })).toBeInTheDocument();

  expect({ reopened, changes: ctx.readChanges() }).toStrictEqual({
    reopened: 'Seeds',
    changes: [],
  });
});

test.each([
  [
    'known',
    'Forget this place for good? nixie erases it and its name, and no longer knows the place.',
  ],
  [
    'blocked',
    'Forget this place for good? nixie erases it and its name, and can reach the place again.',
  ],
] as const)('it says what forgetting a %s place does, then forgets it', async (level, question) => {
  const ctx = setupTest();

  ctx.updateValue('places.list', {
    places: [buildMockListedPlace({ level })],
    total: 1,
    nextAfter: null,
  });

  const rendered = render(<PlacesPage />, { nixie: ctx.nixie, modules: [placesModule] });

  const forget = await rendered.findByRole('button', { name: 'Forget' });

  await ctx.user.click(forget);

  const group = within(rendered.getByRole('group', { name: 'Forget this place' }));
  const button = group.getByRole('button', { name: 'Forget for good' });

  await waitFor(() => {
    expect(button).toBeEnabled();
  });

  expect(rendered.getByRole('group', { name: 'Forget this place' })).toHaveTextContent(question);

  ctx.updateValue('places.list', { places: [], total: 0, nextAfter: null });

  await ctx.user.click(button);
  await rendered.findByText('No places yet.');

  expect(ctx.readChanges()).toStrictEqual([
    ['kernel.forget', { subject: { type: 'places.place', id: 'place-1' } }],
  ]);
});

test('it asks for your passkey before it forgets a blocked place', async () => {
  const ctx = setupTest();

  ctx.updateResult('kernel.forget', { kind: 'needs-tap', level: 'recent', hasPasskey: true });

  ctx.updateValue('places.list', {
    places: [buildMockListedPlace({ level: 'blocked' })],
    total: 1,
    nextAfter: null,
  });

  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  const forget = await rendered.findByRole('button', { name: 'Forget' });

  await ctx.user.click(forget);

  const button = rendered.getByRole('button', { name: 'Forget for good' });

  await waitFor(() => {
    expect(button).toBeEnabled();
  });

  await ctx.user.click(button);

  const alert = await rendered.findByRole('alert');

  expect({ alert: alert.textContent, taps: ctx.askedTaps }).toStrictEqual({
    alert: 'The forget did not finish. You closed the passkey sheet, so nothing changed.',
    taps: [
      {
        kind: 'act',
        operation: 'kernel.forget',
        input: { subject: { type: 'places.place', id: 'place-1' } },
      },
    ],
  });
});

test('it says when a forget may have left a quote of the place behind', async () => {
  const ctx = setupTest();

  ctx.updateValue('kernel.forget', {
    erasedEvents: 1,
    erasedResults: 0,
    withdrawnQuestions: 0,
    abandonedSends: 0,
    mayLeaveQuotes: true,
  });

  ctx.updateValue('places.list', { places: [buildMockListedPlace()], total: 1, nextAfter: null });

  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  const forget = await rendered.findByRole('button', { name: 'Forget' });

  await ctx.user.click(forget);

  const button = rendered.getByRole('button', { name: 'Forget for good' });

  await waitFor(() => {
    expect(button).toBeEnabled();
  });

  await ctx.user.click(button);

  await expect(rendered.findByText(DAMAGED_MAY_LEAVE_QUOTES_TEXT)).resolves.toBeInTheDocument();
});

test('it shows a place whose record is damaged, and removes it', async () => {
  const ctx = setupTest();

  ctx.updateValue('places.list', {
    places: [buildMockListedPlace({ place: null, level: 'blocked' })],
    total: 1,
    nextAfter: null,
  });

  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  const row = await rendered.findByRole('listitem', { name: "A place nixie can't read" });

  const controls = within(row)
    .getAllByRole('button')
    .map((button) => button.textContent);

  await ctx.user.click(within(row).getByRole('button', { name: 'Remove' }));

  await waitFor(() => {
    expect(ctx.readChanges()).toStrictEqual([
      ['places.lift-block', { placeID: 'place-1', becomes: 'removed' }],
    ]);
  });

  expect(controls).toStrictEqual(['Remove', 'Forget']);
  expect(row).toHaveTextContent('Its record is damaged. It still counts until you remove it.');
});

test('it turns every control off and says why while the assistant acts in a browser', async () => {
  const ctx = setupTest();

  ctx.updateValue('places.list', {
    places: [
      buildMockListedPlace({ placeID: 'place-1' }),
      buildMockListedPlace({ placeID: 'place-2', place: 'ads.example', level: 'blocked' }),
    ],
    total: 2,
    nextAfter: null,
    isPageClosed: true,
  });

  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  const alert = await rendered.findByRole('alert');

  await ctx.user.type(
    rendered.getByRole('textbox', { name: 'Site, email address or phone number' }),
    'pots.example',
  );

  expect(alert).toHaveTextContent(
    "The assistant is acting in a browser, which could be showing this page. You can change places again when it's done.",
  );

  const enabled = rendered
    .getAllByRole('button')
    .filter((button) => !button.hasAttribute('disabled'))
    .map((button) => button.textContent);

  expect(enabled).toStrictEqual([]);
});

test('it closes an open forget once the assistant starts to act in a browser', async () => {
  const ctx = setupTest();

  ctx.updateValue('places.list', {
    places: [
      buildMockListedPlace({ placeID: 'place-1' }),
      buildMockListedPlace({ placeID: 'place-2', place: 'pots.example' }),
    ],
    total: 2,
    nextAfter: null,
  });

  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  const seeds = await rendered.findByRole('listitem', { name: 'seeds.example' });

  const pots = rendered.getByRole('listitem', { name: 'pots.example' });

  await ctx.user.click(within(seeds).getByRole('button', { name: 'Forget' }));

  ctx.updateResult('places.block', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'assistant-acting' },
  });

  ctx.updateValue('places.list', {
    places: [
      buildMockListedPlace({ placeID: 'place-1' }),
      buildMockListedPlace({ placeID: 'place-2', place: 'pots.example' }),
    ],
    total: 2,
    nextAfter: null,
    isPageClosed: true,
  });

  await ctx.user.click(within(pots).getByRole('button', { name: 'Block' }));

  await waitFor(() => {
    expect(rendered.queryAllByRole('group', { name: 'Forget this place' }).length).toBe(0);
  });

  expect(within(pots).getByRole('alert')).toHaveTextContent(
    "The assistant is acting in a browser, so nothing changed. Try again when it's done.",
  );
});

test('it turns every control off while the page catches up', async () => {
  const ctx = setupTest();

  ctx.updateValue('places.list', { places: [buildMockListedPlace()], total: 1, nextAfter: null });

  const rendered = render(
    <CatchUpContext value={{ late: ['places.list'], addWait: () => () => {}, isWaiting: true }}>
      <PlacesPage />
    </CatchUpContext>,
    { nixie: ctx.nixie },
  );

  await rendered.findByRole('listitem', { name: 'seeds.example' });

  await ctx.user.type(
    rendered.getByRole('textbox', { name: 'Site, email address or phone number' }),
    'pots.example',
  );

  const enabled = rendered
    .getAllByRole('button')
    .filter((button) => !button.hasAttribute('disabled'))
    .map((button) => button.textContent);

  expect(enabled).toStrictEqual([]);
});

test('it shows more places on a press, and keeps the known ones above the blocked ones', async () => {
  const ctx = setupTest();

  ctx.updateValue('places.list', {
    places: [buildMockListedPlace({ placeID: 'place-1', place: 'ads.example', level: 'blocked' })],
    total: 2,
    nextAfter: 'place-1',
  });

  const rendered = render(<PlacesPage />, { nixie: ctx.nixie });

  const more = await rendered.findByRole('button', { name: 'Show more places' });

  ctx.updateValue('places.list', {
    places: [buildMockListedPlace({ placeID: 'place-2' })],
    total: 2,
    nextAfter: null,
  });

  await ctx.user.click(more);
  await rendered.findByRole('listitem', { name: 'seeds.example' });

  const names = rendered.getAllByRole('listitem').map((row) => row.getAttribute('aria-label'));

  expect({ names, reads: ctx.calls.map((call) => call.input) }).toStrictEqual({
    names: ['seeds.example', 'ads.example'],
    reads: [{ limit: 200 }, { limit: 200, after: 'place-1' }],
  });

  expect(rendered.queryByRole('button', { name: 'Show more places' })).toBeNull();
});
