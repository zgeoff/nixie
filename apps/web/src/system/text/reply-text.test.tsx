import { expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { ReplyText } from './reply-text.tsx';
import { SourceCode } from './source-code.tsx';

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

test('it names the box of each task by the words of its item', () => {
  const rendered = render(
    <ReplyText
      text={[
        '- [x] Water the **ferns**',
        '- [ ] Sow the beds',
        '  - [ ] Rake the north bed',
        '- [ ] Oil the `gate`',
      ].join('\n')}
    />,
  );

  const listNames = (isDone: boolean) =>
    rendered
      .getAllByRole('checkbox', { checked: isDone })
      .map((box) => box.getAttribute('aria-label'));

  expect({ done: listNames(true), left: listNames(false) }).toStrictEqual({
    done: ['Water the ferns'],
    left: ['Sow the beds', 'Rake the north bed', 'Oil the gate'],
  });
});

test.each(['[edition]: https://print.example', '[^note]: Read the proof again.'])(
  'it keeps your message visible when only a definition was sent: %s',
  (source) => {
    const rendered = render(<ReplyText text={source} preserveLines />);

    expect(rendered.container.textContent).toBe(source);
  },
);

test('it keeps soft and hard breaks in sent prose without changing code', () => {
  const text = 'First\nSecond  \nThird\n\n```\none\ntwo\n```';
  const rendered = render(<ReplyText text={text} preserveLines />);

  expect({
    breaks: rendered.container.querySelectorAll('p br').length,
    source: rendered.container.querySelector('code')?.textContent,
  }).toStrictEqual({ breaks: 2, source: 'one\ntwo\n' });
});

test('it colours fenced code without turning the quoted text into elements', () => {
  const source = 'const title = "<button>Label</button>";\n\nreturn title;';
  const rendered = render(<ReplyText text={['```ts', source, '```'].join('\n')} />);
  const code = rendered.container.querySelector('pre code');

  expect({
    source: code?.textContent,
    keywords: [...rendered.container.querySelectorAll('[data-token="keyword"]')].map(
      (word) => word.textContent,
    ),
    button: rendered.queryByRole('button'),
  }).toStrictEqual({ source: `${source}\n`, keywords: ['const', 'return'], button: null });
});

test('it keeps tabs, blank lines and the original line endings when it colours a script', () => {
  const text = 'const sheets = 4;\r\n\r\n\treturn sheets;\r\n';
  const rendered = render(<SourceCode text={text} language="js" />);

  expect(rendered.container.textContent).toBe(text);
});

test('it leaves inline code and unfamiliar languages literal', () => {
  const rendered = render(<ReplyText text={'`const`\n\n```orchard\nreturn pear;\n```'} />);

  expect(
    [...rendered.container.querySelectorAll('code')].map((element) => [
      element.textContent,
      element.childElementCount,
    ]),
  ).toStrictEqual([
    ['const', 0],
    ['return pear;\n', 0],
  ]);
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

  expect({
    text: rendered.container.textContent,
    part: rendered.container.querySelector('iframe, button, img, [onclick]'),
  }).toStrictEqual({ text: expect.stringMatching(/^The page says:.*Press.*here/su), part: null });
});

test.each([
  // oxlint-disable-next-line no-script-url -- the address that a reply must not link to
  ['javascript:steal()'],
  ['java&#115;cript:steal()'],
  ['data:text/html,<b>pest</b>'],
])('it shows the words of a link to %s, and no link', (address) => {
  const rendered = render(<ReplyText text={`Open [the shed](${address}) now.`} />);

  expect({
    text: rendered.container.textContent.trim(),
    link: rendered.queryByRole('link'),
  }).toStrictEqual({ text: 'Open the shed now.', link: null });
});

test('it links to an image of a reply, and loads nothing from its address', () => {
  const rendered = render(<ReplyText text="![the north bed](https://pest.example/bed.png)" />);

  expect({
    address: rendered.getByRole('link', { name: 'image: the north bed' }).getAttribute('href'),
    image: rendered.container.querySelector('img'),
  }).toStrictEqual({ address: 'https://pest.example/bed.png', image: null });
});

test('it keeps identically named footnotes in separate messages', () => {
  const rendered = render(
    <>
      <ReplyText text={'First[^1].\n\n[^1]: First edition.'} />
      <ReplyText text={'Second[^1].\n\n[^1]: Second edition.'} />
    </>,
  );

  const targets = rendered.getAllByRole('link', { name: '1' }).map((mark) => {
    const target = mark.getAttribute('href') ?? 'none';

    return rendered.container.querySelector(target)?.textContent;
  });

  expect(targets).toStrictEqual([
    expect.stringContaining('First edition.'),
    expect.stringContaining('Second edition.'),
  ]);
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
