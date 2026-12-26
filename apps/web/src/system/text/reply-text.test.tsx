import { expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { ReplyText } from './reply-text.tsx';

test('it draws the bold words, lists, tables and code of a reply', () => {
  const rendered = render(
    <ReplyText
      text={[
        'Water the **ferns** first.',
        '',
        '1. North bed',
        '2. South bed',
        '',
        '| Bed | Litres |',
        '| --- | --- |',
        '| North | 4 |',
        '',
        '```',
        'open valve 3',
        '```',
      ].join('\n')}
    />,
  );

  expect({
    bold: rendered.getByText('ferns').tagName,
    items: rendered.getAllByRole('listitem').map((item) => item.textContent),
    cells: rendered.getAllByRole('cell').map((cell) => cell.textContent),
    code: rendered.getByText('open valve 3').parentElement?.tagName,
  }).toStrictEqual({
    bold: 'STRONG',
    items: ['North bed', 'South bed'],
    cells: ['North', '4'],
    code: 'PRE',
  });
});

test('it opens a link of a reply in a new tab that learns nothing of nixie', () => {
  const rendered = render(<ReplyText text="Read [the seed list](https://seeds.example/list)." />);
  const link = rendered.getByRole('link', { name: 'the seed list' });

  expect(['href', 'target', 'rel'].map((name) => link.getAttribute(name))).toStrictEqual([
    'https://seeds.example/list',
    '_blank',
    'noopener noreferrer',
  ]);
});

test('it never turns the HTML that a reply quotes into a part of the page', () => {
  const rendered = render(
    <ReplyText
      text={[
        'The page says:',
        '',
        '<iframe src="https://pest.example/"></iframe>',
        '',
        'Press <button onclick="steal()">here</button> <img src="https://pest.example/dot.gif">',
      ].join('\n')}
    />,
  );

  expect(rendered.container).toHaveTextContent(/^The page says:.*Press.*here/u);
  expect(rendered.container.querySelector('iframe, button, img, [onclick]')).toBeNull();
});

test.each([
  // oxlint-disable-next-line no-script-url -- the address that a reply must not link to
  ['javascript:steal()'],
  ['java&#115;cript:steal()'],
  ['data:text/html,<b>pest</b>'],
])('it shows the words of a link to %s, and no link', (address) => {
  const rendered = render(<ReplyText text={`Open [the shed](${address}) now.`} />);

  expect(rendered.getByText('the shed')).toBeInTheDocument();
  expect(rendered.queryByRole('link')).toBeNull();
});

test('it links to an image of a reply, and loads nothing from its address', () => {
  const rendered = render(<ReplyText text="![the north bed](https://pest.example/bed.png)" />);

  expect(rendered.getByRole('link', { name: 'image: the north bed' })).toHaveAttribute(
    'href',
    'https://pest.example/bed.png',
  );

  expect(rendered.container.querySelector('img')).toBeNull();
});

test('it takes you from a footnote mark to its note and back, on the same page', () => {
  const rendered = render(<ReplyText text={'Sow in March[^1].\n\n[^1]: The seed packet.'} />);
  const mark = rendered.getByRole('link', { name: '1' });
  const back = rendered.getByRole('link', { name: 'Back to reference 1' });

  const findTarget = (link: HTMLElement) =>
    rendered.container.querySelector(link.getAttribute('href') ?? 'none');

  expect({
    note: findTarget(mark)?.textContent,
    isBackAtMark: findTarget(back) === mark,
    opensTab: mark.hasAttribute('target') || back.hasAttribute('target'),
  }).toStrictEqual({
    note: expect.stringContaining('The seed packet.'),
    isBackAtMark: true,
    opensTab: false,
  });
});
