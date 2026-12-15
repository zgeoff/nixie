import { expect, test } from 'bun:test';
import type { RegionEventContent, ScreenContent } from '@heynixie/contract';
import { render } from '@testing-library/react';
import { PreviewSurface } from './preview-surface';

function setupTest() {
  const data = {
    images: { k8pq327yba: 'images/0' },
    nowMs: Date.parse('2026-11-21T08:05:09.000Z'),
    timeZone: 'Australia/Sydney',
  };

  return {
    blocks: (blocks: ScreenContent[]) =>
      render(<PreviewSurface {...data} surface={{ kind: 'blocks', blocks }} />),
    region: (content: RegionEventContent | { kind: 'unsupported' }) =>
      render(
        <PreviewSurface
          {...data}
          surface={{
            kind: 'layout',
            layout: {
              columns: ['1fr', '2fr'],
              rows: ['1fr'],
              regions: [
                {
                  name: 'garden',
                  column: 2,
                  row: 1,
                  columnSpan: 1,
                  rowSpan: 1,
                  background: 'yellow',
                  content,
                  shown: 'r24zrm523d',
                  until: null,
                },
              ],
            },
          }}
        />,
      ),
  };
}

test('it keeps a long relative entry path separate from the frame ticket', () => {
  const ctx = setupTest();
  const entry = `gallery/${'d'.repeat(120)} report.html`;

  const rendered = ctx.region({
    kind: 'html',
    frame: '/rpc/device/frames/example',
    entry,
    images: [],
    inputs: {},
  });

  expect(rendered.getByTestId('page-garden')).toHaveAttribute(
    'src',
    `/rpc/device/frames/example/gallery/${'d'.repeat(120)}%20report.html`,
  );
});

test('it leaves unsupported regions blank without a live device feed', () => {
  const ctx = setupTest();
  const rendered = ctx.region({ kind: 'unsupported' });

  expect(
    rendered.getByTestId('layout').querySelector('[data-region="garden"]'),
  ).toBeEmptyDOMElement();
});

test('it keeps raw HTML as text and styles a link without a destination', () => {
  const ctx = setupTest();

  const rendered = ctx.blocks([
    { kind: 'markdown', text: '<img src=x> [Journal](https://journal.test/) **April**' },
  ]);

  expect(rendered.container).toHaveTextContent('<img src=x>');
  expect(rendered.queryByRole('img')).toBeNull();
  expect(rendered.getByText('Journal').tagName).toBe('A');
  expect(rendered.container.querySelector('[href]')).toBeNull();
  expect(rendered.getByText('April').tagName).toBe('STRONG');
});

test.each([
  {
    title: 'an image with a label',
    markdown: '![Moon map](https://charts.test/moon.png)',
    label: 'image: Moon map',
  },
  {
    title: 'an image with no label',
    markdown: '![](https://charts.test/moon.png)',
    label: 'image:',
  },
  {
    title: 'a linked image',
    markdown: '[![Moon map](https://charts.test/moon.png)](https://charts.test/)',
    label: 'image: Moon map',
  },
])('it shows $title as a single inactive link', (row) => {
  const ctx = setupTest();
  const rendered = ctx.blocks([{ kind: 'markdown', text: row.markdown }]);

  expect(rendered.getByText(row.label).tagName).toBe('A');
  expect(rendered.container.querySelectorAll('a')).toHaveLength(1);
  expect(rendered.container.querySelector('img, [href]')).toBeNull();
});

test('it fits a heading into a pale grid cell with dark text', () => {
  const ctx = setupTest();
  const rendered = ctx.region({ kind: 'markdown', markdown: '# Sunflowers' });
  const grid = rendered.getByTestId('layout');
  const heading = rendered.getByRole('heading', { name: 'Sunflowers' });

  expect(grid.style.gridTemplateColumns).toBe('minmax(0, 1fr) minmax(0, 2fr)');
  expect(grid.style.gridTemplateRows).toBe('minmax(0, 1fr)');
  expect(heading.closest('[data-fit="box"]')).not.toBeNull();

  expect(heading.closest('[data-region="garden"]')).toHaveStyle({
    backgroundColor: 'yellow',
    color: 'black',
    gridColumn: '2 / span 1',
    gridRow: '1 / span 1',
  });
});

test('it shows a clock at the recorded time in the device time zone', () => {
  const ctx = setupTest();
  const rendered = ctx.region({ kind: 'live', live: 'clock', format: 'HH:mm:ss' });

  expect(rendered.getByText('19:05:09')).toBeVisible();
});

test('it counts down from the recorded time', () => {
  const ctx = setupTest();

  const rendered = ctx.region({
    kind: 'live',
    live: 'countdown',
    to: '2026-11-21T09:30:09.000Z',
    label: 'Train',
  });

  expect(rendered.getByText('Train')).toBeVisible();
  expect(rendered.getByText('1:25:00')).toBeVisible();
});

test('it displays local images and omits missing ones', () => {
  const ctx = setupTest();

  const rendered = ctx.blocks([
    { kind: 'image', image: 'k8pq327yba', fit: 'whole' },
    { kind: 'image', image: 'missing', fit: 'fill' },
  ]);

  const image = rendered.getByRole('img');

  expect(image).toHaveAttribute('src', 'images/0');
  expect(image).toHaveAttribute('data-fit', 'whole');
});

test('it fills a region with a local picture', () => {
  const ctx = setupTest();
  const rendered = ctx.region({ kind: 'image', image: 'k8pq327yba', fit: 'fill' });
  const image = rendered.getByRole('img');

  expect(image).toHaveAttribute('src', 'images/0');
  expect(image).toHaveAttribute('data-fit', 'fill');
});

test('it frames the local page for a region without a live client', () => {
  const ctx = setupTest();
  const rendered = ctx.region({ kind: 'html', frame: 'pages/0.html', images: [] });
  const frame = rendered.getByTitle('Page garden');

  expect(frame).toHaveAttribute('src', 'pages/0.html');
  expect(frame).toHaveAttribute('sandbox', 'allow-scripts');
  expect(frame).toHaveAttribute('referrerpolicy', 'no-referrer');
});
