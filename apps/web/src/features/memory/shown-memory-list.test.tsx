import { expect, test } from 'bun:test';
import { useQueryClient } from '@tanstack/react-query';
import { userEvent } from '@testing-library/user-event';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { pickField } from '../../system/utils/pick-field.ts';
import { ShownMemoryList } from './shown-memory-list.tsx';

function setupTest() {
  const stub = buildStubNixie({
    'memory.read-versions': {
      versions: [
        {
          itemID: 'item-1',
          shortID: 'mem_1',
          version: 2,
          text: 'Waters the ferns\nEvery Monday',
          score: 1.5,
        },
      ],
    },
  });

  const shown = {
    threadID: 'conversation',
    untilMs: 5000,
    versions: [{ itemID: 'item-1', version: 2 }],
  };

  const queryKey = buildOperationKey('memory.read-versions');

  const Again = () => {
    const queryClient = useQueryClient();

    return (
      <button
        onClick={() => {
          void queryClient.invalidateQueries({ queryKey });
        }}
        type="button"
      >
        Read again
      </button>
    );
  };

  return {
    stub,
    user: userEvent.setup(),
    render: (versions = shown.versions) =>
      renderWithRouter(
        <>
          <ShownMemoryList {...shown} versions={versions} />
          <Again />
        </>,
        { nixie: stub.nixie },
      ),
  };
}

test('it opens a memory to its whole text', async () => {
  const ctx = setupTest();
  const rendered = ctx.render();

  const line = await rendered.findByText('Waters the ferns…');

  await ctx.user.click(line);

  expect(rendered.getByText(/Every Monday/u)).toBeVisible();
});

test('it shows every memory of a turn that was shown more than one read takes', async () => {
  const ctx = setupTest();

  ctx.stub.updateValueByInput('memory.read-versions', (input) => {
    const versions = pickField(input, 'versions');

    return {
      versions: (Array.isArray(versions) ? versions : []).map((version) => ({
        itemID: String(pickField(version, 'itemID')),
        shortID: String(pickField(version, 'itemID')),
        version: 1,
        text: `Fern of ${String(pickField(version, 'itemID'))}`,
        score: null,
      })),
    };
  });

  const rendered = ctx.render(
    Array.from({ length: 101 }, (_, index) => ({ itemID: `item-${String(index)}`, version: 1 })),
  );

  const last = await rendered.findByText('Fern of item-100', { selector: 'summary' });

  expect(last).toBeVisible();
  expect(rendered.getByText('Fern of item-0', { selector: 'summary' })).toBeVisible();
});

test('it says when the text of a memory did not load', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('memory.read-versions', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the disk is full',
  });

  const rendered = ctx.render();

  const memory = await rendered.findByRole('listitem', { name: 'item-1' });

  expect(memory).toHaveTextContent('item-1 Its text did not load.');
});

test('it hides the words of a memory while it reads again, in case you forgot it', async () => {
  const ctx = setupTest();
  const rendered = ctx.render();

  await rendered.findByText('Waters the ferns…');

  ctx.stub.hold('memory.read-versions');

  await ctx.user.click(rendered.getByRole('button', { name: 'Read again' }));

  const memory = await rendered.findByText('Loading…');

  expect(memory).toHaveTextContent('mem_1 Loading…');
  expect(rendered.queryByText(/Waters the ferns/u)).toBeNull();
});
