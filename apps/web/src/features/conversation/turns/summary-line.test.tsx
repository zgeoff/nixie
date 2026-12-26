import { expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { SummaryLine } from './summary-line.tsx';

test('it starts closed, with its sizes showing, and opens to the summary', async () => {
  const user = userEvent.setup();

  const rendered = render(
    <SummaryLine
      entry={{
        key: 'turn-1/summary',
        atMs: 1000,
        kind: 'summary',
        compaction: { cause: 'threshold', tokensBefore: 165_000, tokensAfter: 1200 },
        text: 'Open threads: the gauge report.',
      }}
    />,
  );

  const line = rendered.getByRole('note', { name: 'summary' });
  const wasOpen = line.hasAttribute('open');

  await user.click(rendered.getByText(/165k → 1\.2k tokens$/u));

  expect(wasOpen).toBeFalse();
  expect(line).toHaveAttribute('open');
  expect(rendered.getByText('Open threads: the gauge report.')).toBeVisible();
});

test('it shows a summary whose words are gone with its sizes, and nothing to open', () => {
  const rendered = render(
    <SummaryLine
      entry={{
        key: 'turn-1/summary',
        atMs: 1000,
        kind: 'summary',
        compaction: { cause: 'threshold', tokensBefore: 165_000, tokensAfter: 1200 },
        text: null,
      }}
    />,
  );

  expect(rendered.getByRole('note', { name: 'summary' })).toHaveTextContent(
    'A summary replaced the older messages for the model, which was nearly full · 165k → 1.2k tokens',
  );

  expect(rendered.queryByText('▸')).toBeNull();
});
