import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../../system/test-utils/render-with-router.tsx';
import { NewRulePage } from '../new-rule-page.tsx';
import type { PlaceSource } from './rule-places-context.ts';
import { RulePlacesContext } from './rule-places-context.ts';

function setupTest(source: PlaceSource | null) {
  const stub = buildStubNixie({
    'rules.list': [],
    'rules.list-effects': [],
    'rules.change': { rule: 'rul_9m3x', version: 1 },
  });

  return {
    user: userEvent.setup(),
    readChanges: () =>
      stub.calls.filter((call) => call.operation === 'rules.change').map((call) => call.input),
    rendered: renderWithRouter(
      <RulePlacesContext value={source}>
        <NewRulePage />
      </RulePlacesContext>,
      {
        modules: [
          {
            name: 'garden',
            needs: ['agents.list'],
            readZone: () => Promise.resolve('Europe/London'),
          },
        ],
        nixie: stub.nixie,
      },
    ),
  };
}

test('it writes the rule that the typed line would, with the places you tick beside your own', async () => {
  const ctx = setupTest({
    operation: 'agents.list',
    read: () =>
      Promise.resolve([
        {
          value: 'host seeds.example',
          label: 'Seed shop',
          detail: 'seeds.example',
          group: 'Sites',
        },
        { value: 'address orders@shop.example', label: 'orders@shop.example' },
      ]),
  });

  const name = await ctx.rendered.findByLabelText('Name');

  await ctx.user.type(name, 'seeds');
  await ctx.user.type(ctx.rendered.getByLabelText(/^Places/u), 'host *.garden.example');
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Find a place' }));

  const site = await ctx.rendered.findByRole('checkbox', { name: 'Seed shop' });

  await ctx.user.click(site);
  await ctx.user.click(ctx.rendered.getByRole('checkbox', { name: 'orders@shop.example' }));

  expect(ctx.rendered.getByLabelText(/^Places/u)).toHaveValue(
    'host *.garden.example\nhost seeds.example\naddress orders@shop.example',
  );

  await ctx.user.click(site);
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Close place list' }));
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect(ctx.readChanges()).toStrictEqual([
      {
        kind: 'write',
        body: {
          name: 'seeds',
          ruling: 'allow',
          impact: {
            destinations: [
              { kind: 'host', in: ['*.garden.example'] },
              { kind: 'address', in: ['orders@shop.example'] },
            ],
          },
        },
      },
    ]);
  });
});

test('it leaves out a known place whose star would let the rule cover more', async () => {
  const ctx = setupTest({
    operation: 'agents.list',
    read: () =>
      Promise.resolve([
        { value: 'host seeds.example', label: 'Seed shop' },
        { value: 'address or*ers@shop.example', label: 'or*ers@shop.example' },
      ]),
  });

  const open = await ctx.rendered.findByRole('button', { name: 'Find a place' });

  await ctx.user.click(open);
  await ctx.rendered.findByRole('checkbox', { name: 'Seed shop' });

  expect(ctx.rendered.queryByRole('checkbox', { name: 'or*ers@shop.example' })).toBeNull();
});

test('it keeps the typed line when the places do not load', async () => {
  const ctx = setupTest({
    operation: 'agents.list',
    read: () => Promise.reject(new Error('no answer')),
  });

  const open = await ctx.rendered.findByRole('button', { name: 'Find a place' });

  await ctx.user.click(open);
  await ctx.rendered.findByText(/^The places did not load\. You can still enter one manually\./u);
  await ctx.user.type(ctx.rendered.getByLabelText(/^Places/u), 'host seeds.example');

  expect(ctx.rendered.getByLabelText(/^Places/u)).toHaveValue('host seeds.example');
});

test.each([
  ['the distribution offers no places', null],
  ['no installed module keeps them', { operation: 'images.read', read: () => Promise.resolve([]) }],
] as const)('it offers only the typed line when %s', async (_name, source) => {
  const ctx = setupTest(source);

  await ctx.rendered.findByLabelText(/^Places/u);

  expect(ctx.rendered.queryByRole('button', { name: 'Find a place' })).toBeNull();
});
