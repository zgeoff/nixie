import { expect, onTestFinished, test } from 'bun:test';
import { onlineManager, useQueryClient } from '@tanstack/react-query';
import { userEvent } from '@testing-library/user-event';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { pickField } from '../../system/utils/pick-field.ts';
import type { ShownMemoryListProps } from './shown-memory-list.tsx';
import { ShownMemoryList } from './shown-memory-list.tsx';

function setupTest(text = 'Waters the ferns\nEvery Monday') {
  const stub = buildStubNixie({
    'memory.read-versions': {
      versions: [
        {
          itemID: 'item-1',
          shortID: 'mem_1',
          agentID: 'agent-1',
          isSystem: false,
          version: 2,
          text,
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

  const Pages = (props: Pick<ShownMemoryListProps, 'versions'>) => {
    const [isAway, setIsAway] = useState(false);

    return (
      <>
        {isAway ? null : <ShownMemoryList {...shown} versions={props.versions} />}
        <button
          onClick={() => {
            setIsAway((before) => !before);
          }}
          type="button"
        >
          Another page
        </button>
      </>
    );
  };

  return {
    stub,
    user: userEvent.setup(),
    render: (versions = shown.versions) =>
      renderWithRouter(
        <>
          <Pages versions={versions} />
          <Again />
        </>,
        { nixie: stub.nixie },
      ),
  };
}

test('it shows the first 80 characters without splitting an emoji', async () => {
  const line = `a${'🌧'.repeat(79)}`;
  const ctx = setupTest(`${line}b`);
  const rendered = ctx.render();

  const preview = await rendered.findByText(`${line}…`);

  expect(preview).toBeVisible();
});

test('it opens a memory to its whole text', async () => {
  const ctx = setupTest();
  const rendered = ctx.render();

  const line = await rendered.findByText('Waters the ferns…');

  await ctx.user.click(line);

  expect(rendered.getByText(/Every Monday/u)).toBeVisible();
});

test('it shows a score to two places, and neither the words nor the score of a forgotten memory', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('memory.read-versions', {
    versions: [
      {
        itemID: 'item-1',
        shortID: 'mem_1',
        agentID: 'agent-1',
        isSystem: false,
        version: 2,
        text: 'Keeps bees',
        score: 7.456,
      },
      {
        itemID: 'item-2',
        shortID: 'mem_2',
        agentID: 'agent-1',
        isSystem: false,
        version: 1,
        text: null,
        score: null,
      },
    ],
  });

  const rendered = ctx.render([
    { itemID: 'item-1', version: 2 },
    { itemID: 'item-2', version: 1 },
  ]);

  await rendered.findByText('Keeps bees', { selector: 'summary span' });

  expect(rendered.getAllByRole('listitem').map((item) => item.textContent)).toStrictEqual([
    'Keeps beesmem_1 · 7.46Keeps beesOpen in memory',
    'Forgottenmem_2',
  ]);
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
        agentID: 'agent-1',
        isSystem: false,
      })),
    };
  });

  const rendered = ctx.render(
    Array.from({ length: 101 }, (_, index) => ({ itemID: `item-${String(index)}`, version: 1 })),
  );

  const last = await rendered.findByText('Fern of item-100', { selector: 'summary span' });

  expect(last).toBeVisible();
  expect(rendered.getByText('Fern of item-0', { selector: 'summary span' })).toBeVisible();
});

test('it says when the text of a memory did not load, and reads it again on a press', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('memory.read-versions', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the disk is full',
  });

  const rendered = ctx.render();

  const memory = await rendered.findByRole('listitem', { name: 'item-1' });

  expect(memory).toHaveTextContent('Its text did not load.');

  ctx.stub.updateValue('memory.read-versions', {
    versions: [
      {
        itemID: 'item-1',
        shortID: 'mem_1',
        agentID: 'agent-1',
        isSystem: false,
        version: 2,
        text: 'Keeps bees',
        score: null,
      },
    ],
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Try again' }));

  const words = await rendered.findByText('Keeps bees', { selector: 'summary span' });

  expect(words).toBeVisible();
});

test('it hides the words of a memory while it reads again, in case you forgot it', async () => {
  const ctx = setupTest();
  const rendered = ctx.render();

  await rendered.findByText('Waters the ferns…');

  ctx.stub.hold('memory.read-versions');

  await ctx.user.click(rendered.getByRole('button', { name: 'Read again' }));
  await rendered.findByText('Loading…');

  expect(rendered.getByRole('listitem', { name: 'mem_1' })).toHaveTextContent('Loading…');
  expect(rendered.queryByText(/Waters the ferns/u)).toBeNull();
});

test('it hides the words of a memory while reading again waits for the network', async () => {
  const ctx = setupTest();
  const rendered = ctx.render();

  await rendered.findByText('Waters the ferns…');

  onlineManager.setOnline(false);

  onTestFinished(() => {
    onlineManager.setOnline(true);
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Read again' }));
  await rendered.findByText('Loading…');

  expect(rendered.getByRole('listitem', { name: 'mem_1' })).toHaveTextContent('Loading…');
  expect(rendered.queryByText(/Waters the ferns/u)).toBeNull();
});

test('it reads a memory anew when you leave during a read and come back', async () => {
  const ctx = setupTest();
  const rendered = ctx.render();

  await rendered.findByText('Waters the ferns…');

  ctx.stub.hold('memory.read-versions');

  await ctx.user.click(rendered.getByRole('button', { name: 'Read again' }));
  await rendered.findByText('Loading…');

  const toggle = rendered.getByRole('button', { name: 'Another page' });

  await ctx.user.click(toggle);

  ctx.stub.release('memory.read-versions');

  await ctx.user.click(toggle);

  const line = await rendered.findByText('Waters the ferns…');

  expect(line).toBeVisible();
});

test('it keeps a memory open after it reads again', async () => {
  const ctx = setupTest();
  const rendered = ctx.render();

  const line = await rendered.findByText('Waters the ferns…');

  await ctx.user.click(line);

  ctx.stub.hold('memory.read-versions');

  await ctx.user.click(rendered.getByRole('button', { name: 'Read again' }));
  await rendered.findByText('Loading…');

  ctx.stub.release('memory.read-versions');

  await ctx.user.click(rendered.getByRole('button', { name: 'Read again' }));

  const words = await rendered.findByText(/Every Monday/u);

  expect(words).toBeVisible();
});
