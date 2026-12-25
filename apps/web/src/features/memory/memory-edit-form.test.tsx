import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { MemoryEditForm } from './memory-edit-form.tsx';
import { buildMockMemoryItem } from './test-utils/build-mock-memory-item.ts';

test('it cuts a gist and a topic that you type at their limit, and counts an emoji as one character', async () => {
  const user = userEvent.setup();

  const rendered = render(
    <MemoryEditForm item={buildMockMemoryItem({ gist: '🌧'.repeat(79), topic: '🏠'.repeat(39) })} />,
    { nixie: buildStubNixie({}).nixie },
  );

  const gist = rendered.getByLabelText('In one line');
  const topic = rendered.getByLabelText('Topic');

  await user.type(gist, 'ab');
  await user.type(topic, 'ab');

  expect([gist, topic]).toMatchObject([
    { value: `${'🌧'.repeat(79)}a` },
    { value: `${'🏠'.repeat(39)}a` },
  ]);
});
