import { expect, test } from 'bun:test';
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
