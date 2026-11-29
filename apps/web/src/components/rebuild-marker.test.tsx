import { expect, test } from 'bun:test';
import { render } from '../test-utils/render';
import { RebuildMarker } from './rebuild-marker';

test('it marks where the session was rebuilt from the log', () => {
  const rendered = render(<RebuildMarker rebuild={{ reason: 'lost', sequence: 21 }} />);

  expect(rendered.getByRole('note', { name: 'rebuild' })).toHaveTextContent(
    'session rebuilt from the log · the earlier session could not be resumed',
  );
});
