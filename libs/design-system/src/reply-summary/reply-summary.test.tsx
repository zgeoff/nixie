import { expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { ReplySummary } from './reply-summary.tsx';

test.each([
  {
    title: 'what worked',
    items: ['context', 'file', 'action'],
    fills: ['bright.blank', 'bg.raised', 'border.ground'],
  },
  {
    title: 'what went wrong, still runs or waits for you',
    items: ['failed', 'running', 'waiting'],
    fills: ['bright.yellow', 'bright.sky', 'bright.pink', 'border.ground'],
  },
] as const)('it draws $title in $fills', (row) => {
  const rendered = render(<ReplySummary items={row.items} words="Three things" />);

  // each shape is drawn once for light and once for dark
  const shapes = [...rendered.getByRole('button').querySelectorAll('rect')];

  const fills = new Set(
    shapes.map(
      (shape) => /fill_(?<fill>\S+)/u.exec(shape.getAttribute('class') ?? '')?.groups?.['fill'],
    ),
  );

  expect([...fills]).toStrictEqual([...row.fills]);
});
