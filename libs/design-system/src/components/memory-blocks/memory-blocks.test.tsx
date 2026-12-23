import { expect, mock, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { MemoryBlocks } from './memory-blocks.tsx';

test('it opens the memory whose block is pressed', async () => {
  const user = userEvent.setup();
  const handleOpen = mock<(id: string) => void>();

  const rendered = render(
    <MemoryBlocks
      maxRows={2}
      memories={[
        { id: 'fern', name: 'Ferns in the shade' },
        { id: 'rose', name: 'Roses by the wall' },
      ]}
      onOpen={handleOpen}
    />,
  );

  await user.click(rendered.getByRole('button', { name: 'Roses by the wall' }));

  expect(handleOpen.mock.calls).toStrictEqual([['rose']]);
});

test('it says how much room is left', () => {
  const rendered = render(
    <MemoryBlocks
      maxRows={2}
      memories={[{ id: 'fern', name: 'Ferns in the shade' }]}
      onOpen={() => {}}
      roomLeft={7}
    />,
  );

  expect(rendered.queryByText('Room for 7')).not.toBeNull();
});
