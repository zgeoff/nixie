import { expect, test } from 'bun:test';
import { fireEvent, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { MemoryEditForm } from './memory-edit-form.tsx';
import { buildMockMemoryItem } from './test-utils/build-mock-memory-item.ts';

test.each([
  {
    name: 'a gist',
    label: 'In one line',
    held: { gist: '🌧'.repeat(79) },
    kept: `${'🌧'.repeat(79)}a`,
  },
  {
    name: 'a topic',
    label: 'Topic',
    held: { topic: '🏠'.repeat(39) },
    kept: `${'🏠'.repeat(39)}a`,
  },
])(
  'it cuts $name that you type at its limit, and counts an emoji as one character',
  async (row) => {
    const user = userEvent.setup();

    const rendered = render(<MemoryEditForm item={buildMockMemoryItem(row.held)} />, {
      nixie: buildStubNixie({}).nixie,
    });

    const field = rendered.getByLabelText(row.label);

    await user.type(field, 'ab');

    expect(field).toHaveValue(row.kept);
  },
);

test('it saves over your own save when the page has not read the item again', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'memory.edit': {
      kind: 'written',
      itemID: 'item-1',
      shortID: 'm-7',
      version: 3,
      wordsVersion: 3,
    },
  });

  const rendered = render(<MemoryEditForm item={buildMockMemoryItem()} />, { nixie: stub.nixie });
  const gist = rendered.getByLabelText('In one line');

  expect(rendered.queryByRole('button', { name: 'Save' })).toBeNull();

  await user.type(gist, ' plan');

  const save = rendered.getByRole('button', { name: 'Save' });

  await user.click(save);

  await waitFor(() => {
    expect(rendered.queryByRole('button', { name: 'Save' })).toBeNull();
  });

  await user.type(gist, 's');

  const nextSave = await rendered.findByRole('button', { name: 'Save' });

  expect(nextSave).toBeEnabled();

  await user.click(nextSave);

  await waitFor(() => {
    expect(stub.calls.map((call) => call.input)).toStrictEqual([
      { itemID: 'item-1', version: 2, gist: 'fern watering plan' },
      { itemID: 'item-1', version: 3, gist: 'fern watering plans' },
    ]);
  });
});

test('it opens an item that has a blank line in one of its phrases', () => {
  const rendered = render(
    <MemoryEditForm item={buildMockMemoryItem({ triggers: ['frost\n\nsnow'] })} />,
    { nixie: buildStubNixie({}).nixie },
  );

  expect(rendered.getByLabelText('Phrases that bring it up, one on each line')).toHaveValue(
    'frost\n\nsnow',
  );
});

test('it discards changes to the words and labels without saving', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({});
  const item = buildMockMemoryItem();
  const rendered = render(<MemoryEditForm item={item} />, { nixie: stub.nixie });
  const words = rendered.getByLabelText('What nixie remembers');
  const topic = rendered.getByLabelText('Topic');

  await user.type(words, ' Outdoors.');
  await user.clear(topic);
  await user.click(rendered.getByRole('button', { name: 'Discard changes' }));

  expect({ words, topic, changes: stub.calls }).toStrictEqual({
    words: expect.objectContaining({ value: item.text }),
    topic: expect.objectContaining({ value: item.topic }),
    changes: [],
  });
});

test('it blocks submission of a blank correction even from the form', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({});
  const rendered = render(<MemoryEditForm item={buildMockMemoryItem()} />, { nixie: stub.nixie });

  await user.clear(rendered.getByLabelText('What nixie remembers'));

  fireEvent.submit(rendered.getByRole('form', { name: 'Edit memory' }));

  await user.tab();

  expect(stub.calls).toStrictEqual([]);
});
