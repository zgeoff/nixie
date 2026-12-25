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

test('it keeps the forget off when a feature can not say what else goes, and says so', async () => {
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

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent(
    "nixie couldn't check shed for what else this touches, so you can't forget it yet. Close this and try again.",
  );

  expect(rendered.getByRole('button', { name: 'Forget for good' })).toBeDisabled();
  expect(rendered.getByRole('button', { name: 'Keep it as it is' })).toBeEnabled();
});

test('it does not let you forget an item while the page catches up', () => {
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
    { nixie: buildStubNixie({}).nixie },
  );

  expect(rendered.getByRole('button', { name: 'Forget for good' })).toBeDisabled();
});
