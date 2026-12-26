import { expect, test } from 'bun:test';
import { CatchUpContext } from '../../system/live/catch-up-context.ts';
import type { ForgetDescription } from '../../system/modules/types.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { MemoryChangeConfirmation } from './memory-change-confirmation.tsx';
import { buildMockMemoryItem } from './test-utils/build-mock-memory-item.ts';

test('it lets you forget an item only once it has said what else goes', async () => {
  const answer = Promise.withResolvers<ForgetDescription>();

  const rendered = render(
    <MemoryChangeConfirmation
      change="forget"
      item={buildMockMemoryItem()}
      onClosed={() => {}}
      onForgotten={() => {}}
      version={1}
    />,
    {
      nixie: buildStubNixie({}).nixie,
      modules: [{ name: 'shed', describeForget: () => answer.promise }],
    },
  );

  const button = rendered.getByRole('button', { name: 'Forget for good' });

  const early = {
    isOff: button.hasAttribute('disabled'),
    says: rendered.getByRole('status').textContent,
  };

  answer.resolve({ lines: [{ sentence: '2 notes cite it, and stay:', items: [] }] });

  await rendered.findByText('2 notes cite it, and stay:');

  expect({ early, isOff: button.hasAttribute('disabled') }).toStrictEqual({
    early: { isOff: true, says: 'Checking what else this touches…' },
    isOff: false,
  });
});

test('it says before a forget that the model provider keeps what nixie sent it', () => {
  const rendered = render(
    <MemoryChangeConfirmation
      change="forget"
      item={buildMockMemoryItem()}
      onClosed={() => {}}
      onForgotten={() => {}}
      version={1}
    />,
    { nixie: buildStubNixie({}).nixie },
  );

  expect(rendered.getByText(/^Forget this item for good\?/u)).toHaveTextContent(
    'The model provider keeps anything nixie already sent it.',
  );
});

test('it names a feature that can not say what else goes, and still lets you forget', async () => {
  const rendered = render(
    <MemoryChangeConfirmation
      change="forget"
      item={buildMockMemoryItem()}
      onClosed={() => {}}
      onForgotten={() => {}}
      version={1}
    />,
    {
      nixie: buildStubNixie({}).nixie,
      modules: [
        { name: 'shed', describeForget: () => Promise.reject(new Error('the shed is locked')) },
      ],
    },
  );

  await rendered.findByText(/couldn't check shed for what else this touches/u);

  expect(rendered.getByRole('button', { name: 'Forget for good' })).toBeEnabled();
});

test('it does not let you forget an item while the page catches up', async () => {
  const rendered = render(
    <CatchUpContext value={{ late: ['memory.recall'], addWait: () => () => {}, isWaiting: true }}>
      <MemoryChangeConfirmation
        change="forget"
        item={buildMockMemoryItem()}
        onClosed={() => {}}
        onForgotten={() => {}}
        version={1}
      />
    </CatchUpContext>,
    {
      nixie: buildStubNixie({}).nixie,
      modules: [
        {
          name: 'shed',
          describeForget: () =>
            Promise.resolve({ lines: [{ sentence: '2 notes cite it, and stay:', items: [] }] }),
        },
      ],
    },
  );

  // the button also waits for this, so an earlier look proves nothing of the catch-up
  await rendered.findByText('2 notes cite it, and stay:');

  expect(rendered.getByRole('button', { name: 'Forget for good' })).toBeDisabled();
});
