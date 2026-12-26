import { expect, test } from 'bun:test';
import { within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { pickField } from '../../system/utils/pick-field.ts';
import { ShownMemories } from './shown-memories.tsx';

test('it opens to the words and score each memory had then, and to neither of a forgotten one', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'memory.read-versions': {
      versions: [
        {
          itemID: 'item-1',
          shortID: 'm-1',
          version: 2,
          text: 'Waters the ferns on Mondays',
          score: 7.456,
        },
        { itemID: 'item-2', shortID: 'm-2', version: 1, text: null, score: null },
        { itemID: 'item-3', shortID: 'm-3', version: 1, text: 'Keeps bees', score: null },
      ],
    },
  });

  const asked = {
    threadID: 'conversation',
    untilMs: 1_800_000_000_000,
    versions: [
      { itemID: 'item-1', version: 2 },
      { itemID: 'item-2', version: 1 },
      { itemID: 'item-3', version: 1 },
    ],
  };

  const rendered = renderWithRouter(<ShownMemories {...asked} />, { nixie: stub.nixie });

  const view = await rendered.findByRole('button', { name: 'View memories' });

  await user.click(view);

  const list = await rendered.findByRole('list', { name: 'Memories in view' });

  expect(
    within(list)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toStrictEqual([
    'm-1 · 7.46 Waters the ferns on MondaysWaters the ferns on MondaysOpen in memory',
    'm-2 Forgotten',
    'm-3 · – Keeps beesKeeps beesOpen in memory',
  ]);

  expect(stub.calls.map((call) => call.input)).toStrictEqual([asked]);
});

test('it reads the words of more memories than one read takes', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({});

  stub.updateValueByInput('memory.read-versions', (input) => {
    const wanted = pickField(input, 'versions');

    return {
      versions: (Array.isArray(wanted) ? wanted : []).map((one: unknown) => {
        const itemID = String(pickField(one, 'itemID'));

        return { itemID, shortID: itemID, version: 1, text: `Row ${itemID}`, score: null };
      }),
    };
  });

  const rendered = renderWithRouter(
    <ShownMemories
      threadID="conversation"
      untilMs={1_800_000_000_000}
      versions={Array.from({ length: 101 }, (_, index) => ({
        itemID: `m-${String(index)}`,
        version: 1,
      }))}
    />,
    { nixie: stub.nixie },
  );

  const view = await rendered.findByRole('button', { name: 'View memories' });

  await user.click(view);
  await rendered.findByText('Row m-100', { selector: 'summary' });

  const list = rendered.getByRole('list', { name: 'Memories in view' });
  const lines = [...list.querySelectorAll('summary')].map((line) => line.textContent);

  expect({ count: lines.length, first: lines[0], last: lines.at(-1) }).toStrictEqual({
    count: 101,
    first: 'm-0 · – Row m-0',
    last: 'm-100 · – Row m-100',
  });
});

test('it shows no words from before when you open the list again, in case you forgot them since', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'memory.read-versions': {
      versions: [{ itemID: 'item-1', shortID: 'm-1', version: 1, text: 'Keeps bees', score: null }],
    },
  });

  const rendered = renderWithRouter(
    <ShownMemories
      threadID="conversation"
      untilMs={1_800_000_000_000}
      versions={[{ itemID: 'item-1', version: 1 }]}
    />,
    { nixie: stub.nixie },
  );

  const view = await rendered.findByRole('button', { name: 'View memories' });

  await user.click(view);
  await rendered.findByRole('list', { name: 'Memories in view' });
  await user.click(rendered.getByRole('button', { name: 'Hide memories' }));

  stub.hold('memory.read-versions');

  await user.click(rendered.getByRole('button', { name: 'View memories' }));

  const loading = await rendered.findByText('Loading…');

  expect(loading).toBeInTheDocument();
  expect(rendered.queryByText(/Keeps bees/u)).toBeNull();
});
