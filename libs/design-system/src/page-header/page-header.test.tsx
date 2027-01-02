import { expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { createRef } from 'react';
import { PageHeader } from './page-header.tsx';

test('it lets the title take the focus, for a dialog whose opener is gone', () => {
  const title = createRef<HTMLHeadingElement>();
  const rendered = render(<PageHeader title="Garden" titleRef={title} />);

  title.current?.focus();
  expect(rendered.getByRole('heading', { level: 1, name: 'Garden' })).toHaveFocus();
});

test('it puts the way back before the title, and the actions after it', () => {
  const rendered = render(
    <PageHeader
      actions={<button type="button">Add a bed</button>}
      back={<a href="/beds">All beds</a>}
      title="Herbs"
    />,
  );

  expect(rendered.getByRole('banner')).toHaveTextContent('All bedsHerbsAdd a bed');
});
