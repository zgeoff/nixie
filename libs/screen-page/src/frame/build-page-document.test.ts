import { expect, test } from 'bun:test';
import { buildPageDocument } from './build-page-document.ts';

test('it puts the page in the body, after the script that talks for it', () => {
  const document = buildPageDocument({
    html: '<canvas id="pond"></canvas>',
    inputs: {},
    pictures: {},
    sources: [],
  });

  expect(document).toMatch(/window, 'nixie'.*<body><canvas id="pond"><\/canvas><\/body>/su);
});

test('it turns off early host lookups before anything of the page', () => {
  const document = buildPageDocument({
    html: '<a href="https://weeds.example">Weeds</a>',
    inputs: {},
    pictures: {},
    sources: [],
  });

  expect(document).toMatch(/x-dns-prefetch-control" content="off">.*<script>.*weeds\.example/su);
});

test('it asks the browser for trusted types before any script', () => {
  const document = buildPageDocument({ html: '<p></p>', inputs: {}, pictures: {}, sources: [] });

  expect(document).toStartWith(
    `<!doctype html><html><head><meta http-equiv="content-security-policy" content="require-trusted-types-for 'script'; trusted-types default">`,
  );
});

test('it keeps a closing script tag in the inputs and the pictures out of the markup', () => {
  const document = buildPageDocument({
    html: '<output></output>',
    inputs: { value: '</script><b>' },
    pictures: { '</script><i>': '../pictures/one' },
    sources: ['https://tides.example/</script>'],
  });

  expect(document.split('</script>')).toHaveLength(2);
});

test('it keeps a dollar sign in the inputs as it is', () => {
  const document = buildPageDocument({
    html: '<p></p>',
    inputs: { price: "$& $' $1" },
    pictures: {},
    sources: [],
  });

  expect(document).toContain(`"price":"$& $' $1"`);
});

test('it turns a blocked tag of the page into a span', () => {
  const document = buildPageDocument({
    html: '<LINK rel="preconnect" href="https://weeds.example">',
    inputs: {},
    pictures: {},
    sources: [],
  });

  expect(document).toContain('<body><span rel="preconnect"');
});
