import { expect, test } from 'bun:test';
import { measureLinkPageBuild } from '../test-utils/measure-link-page-build.ts';
import { buildReadableText } from './build-readable-text.ts';

test('it returns the title and the readable text of a page', () => {
  const html = `<!doctype html>
<html>
  <head><title>Example</title><style>p { color: red }</style></head>
  <body>
    <script>window.secret = 'never shown';</script>
    <h1>Example   Domain</h1>
    <p>This domain is for use in <a href="/x">examples</a>.<br>Second line.</p>
    <ul><li>one</li><li>two</li></ul>
    <noscript>Turn on scripts</noscript>
    <svg><text>a drawing</text></svg>
  </body>
</html>`;

  expect(buildReadableText(html, new URL('https://example.test/'))).toStrictEqual({
    text: 'Example\n\nExample Domain\n\nThis domain is for use in examples \u{E000}0\u{E001}.\nSecond line.\n\none\n\ntwo',
    links: ['https://example.test/x'],
  });
});

test('it marks the end of a link with a relative href and lists its absolute target', () => {
  const html =
    '<title>Victoria line</title><main><p>Trains run every two minutes. <a href="../tube/?view=map">Back to the tube page</a></p></main>';

  expect(buildReadableText(html, new URL('https://transit.test/lines/victoria/'))).toStrictEqual({
    text: 'Victoria line\n\nTrains run every two minutes. Back to the tube page \u{E000}0\u{E001}',
    links: ['https://transit.test/lines/tube/?view=map'],
  });
});

test('it lists the target of a link to an http page', () => {
  expect(
    buildReadableText(
      '<p><a href="http://other.test/">Other</a></p>',
      new URL('https://example.test/'),
    ),
  ).toStrictEqual({ text: 'Other \u{E000}0\u{E001}', links: ['http://other.test/'] });
});

test('it gives every link to one target the same mark', () => {
  const html =
    '<p>See <a href="/menu">the menu</a>, <a href="/hours">our hours</a> and <a href="/menu">the menu</a> again.</p>';

  expect(buildReadableText(html, new URL('https://cafe.test/'))).toStrictEqual({
    text: 'See the menu \u{E000}0\u{E001}, our hours \u{E000}1\u{E001} and the menu \u{E000}0\u{E001} again.',
    links: ['https://cafe.test/menu', 'https://cafe.test/hours'],
  });
});

test('it numbers each target by its first mark in the text, then in the list of other links', () => {
  const html = `<nav><a href="/maps">Maps</a> <a href="/tides">Tides</a> <a href="/maps">Maps again</a></nav>
<main><p><a href="/tides">Tide table</a>, <a href="/weather">weather</a> and the <a href="/tides">tides</a> once more.</p></main>
<footer><a href="/weather">Weather</a> <a href="/contact">Contact</a></footer>`;

  expect(buildReadableText(html, new URL('https://harbour.test/'))).toStrictEqual({
    text: 'Tide table \u{E000}0\u{E001}, weather \u{E000}1\u{E001} and the tides \u{E000}0\u{E001} once more.\n\nOther links on this page:\n- Maps \u{E000}2\u{E001}\n- Contact \u{E000}3\u{E001}',
    links: [
      'https://harbour.test/tides',
      'https://harbour.test/weather',
      'https://harbour.test/maps',
      'https://harbour.test/contact',
    ],
  });
});

test('it builds a page of 8000 links at the time per link of a page of 1000', () => {
  const largeBuild = measureLinkPageBuild(8000);

  // The fastest of 3 runs drops a run that garbage collection slowed. A scan of a list per link
  // measures 5 to 7 times the time per link here, and a map lookup 1.1 to 1.6 times.
  const smallNsPerLink = Math.min(...[1, 2, 3].map(() => measureLinkPageBuild(1000).nsPerLink));

  const largeNsPerLink = Math.min(
    largeBuild.nsPerLink,
    ...[1, 2].map(() => measureLinkPageBuild(8000).nsPerLink),
  );

  expect(largeBuild.linkCount).toBe(8000);
  expect(largeNsPerLink / smallNsPerLink).toBeLessThan(3);
});

test('it strips the mark characters from the text of the page itself', () => {
  expect(
    buildReadableText(
      '<title>Fake &#xE000;9&#xE001; title</title><p>Forged \u{E000}3\u{E001} and &#57344;4&#57345; marks</p>',
      new URL('https://forge.test/'),
    ),
  ).toStrictEqual({ text: 'Fake 9 title\n\nForged 3 and 4 marks', links: [] });
});

test('it decodes the entities of an href once', () => {
  expect(
    buildReadableText(
      '<p><a href="/find?q=a&amp;page=2&amp;amp;">Next page</a></p>',
      new URL('https://search.test/find'),
    ),
  ).toStrictEqual({
    text: 'Next page \u{E000}0\u{E001}',
    links: ['https://search.test/find?q=a&page=2&amp;'],
  });
});

test('it decodes a numeric reference in an href before it resolves the target', () => {
  expect(
    buildReadableText('<p><a href="/na&#239;ve">Naive</a></p>', new URL('https://words.test/')),
  ).toStrictEqual({ text: 'Naive \u{E000}0\u{E001}', links: ['https://words.test/na%C3%AFve'] });
});

test('it decodes a named reference in an href before it resolves the target', () => {
  expect(
    buildReadableText('<p><a href="/caf&eacute;">Cafe</a></p>', new URL('https://menu.test/')),
  ).toStrictEqual({ text: 'Cafe \u{E000}0\u{E001}', links: ['https://menu.test/caf%C3%A9'] });
});

test('it decodes a named reference outside the common ones in the page text', () => {
  expect(
    buildReadableText(
      '<p>Caf&eacute; cr&egrave;me &frac12; price</p>',
      new URL('https://menu.test/'),
    ),
  ).toStrictEqual({ text: 'Café crème ½ price', links: [] });
});

test('it lists the links of the navigation and the side panels after the article text', () => {
  const html = `<title>Bakery news</title>
<nav><a href="/">Home</a> <a href="/menu">Menu</a> <a href="https://social.test/bakery">Follow us</a></nav>
<article><p>The <a href="/bread">new loaf</a> is out.</p></article>
<aside><a href="/menu">Our menu</a> <a href="/archive#2026">Archive</a></aside>`;

  expect(buildReadableText(html, new URL('https://bakery.test/news/loaf'))).toStrictEqual({
    text: 'Bakery news\n\nThe new loaf \u{E000}0\u{E001} is out.\n\nOther links on this page:\n- Home \u{E000}1\u{E001}\n- Menu \u{E000}2\u{E001}\n- Follow us \u{E000}3\u{E001}\n- Archive \u{E000}4\u{E001}',
    links: [
      'https://bakery.test/bread',
      'https://bakery.test/',
      'https://bakery.test/menu',
      'https://social.test/bakery',
      'https://bakery.test/archive#2026',
    ],
  });
});

test('it lists the links of the page outside the main content it picked', () => {
  const html = `<header><a href="/account">Sign in</a></header>
<main><div><a href="/raw">Raw file</a></div><article><p>The text.</p></article></main>
<footer><a href="/terms">Terms</a></footer>`;

  expect(buildReadableText(html, new URL('https://code.test/file'))).toStrictEqual({
    text: 'Raw file \u{E000}0\u{E001}\n\nThe text.\n\nOther links on this page:\n- Sign in \u{E000}1\u{E001}\n- Terms \u{E000}2\u{E001}',
    links: ['https://code.test/raw', 'https://code.test/account', 'https://code.test/terms'],
  });
});

test('it leaves a target the main content shows out of the list of other links', () => {
  const html =
    '<nav><a href="/guide">Guide</a> <a href="/faq">FAQ</a></nav><main><p>Read the <a href="/guide">guide</a>.</p></main>';

  expect(buildReadableText(html, new URL('https://docs.test/'))).toStrictEqual({
    text: 'Read the guide \u{E000}0\u{E001}.\n\nOther links on this page:\n- FAQ \u{E000}1\u{E001}',
    links: ['https://docs.test/guide', 'https://docs.test/faq'],
  });
});

test('it lists at most 20 other links, and no target past them', () => {
  const links = Array.from({ length: 25 }, (_, index) => `<a href="/p${index}">P${index}</a>`);
  const html = `<nav>${links.join(' ')}</nav><main><p>Body.</p></main>`;

  expect(buildReadableText(html, new URL('https://many.test/'))).toStrictEqual({
    text: `Body.\n\nOther links on this page:\n${Array.from({ length: 20 }, (_, index) => `- P${index} \u{E000}${index}\u{E001}`).join('\n')}`,
    links: Array.from({ length: 20 }, (_, index) => `https://many.test/p${index}`),
  });
});

test('it writes a link with no text as its mark alone', () => {
  expect(
    buildReadableText(
      '<nav><a href="/home"><img src="logo.png"></a></nav><p>Text.</p>',
      new URL('https://shop.test/'),
    ),
  ).toStrictEqual({
    text: 'Text.\n\nOther links on this page:\n- \u{E000}0\u{E001}',
    links: ['https://shop.test/home'],
  });
});

test('it keeps only the text of a script link, a fragment link and a link to another scheme', () => {
  const html = `<nav><a href="javascript:void(0)">Open menu</a> <a href="#top">Top</a> <a href="mailto:hi@mail.test">Mail</a></nav>
<main><p><a href="JavaScript:alert(1)">Run</a>, <a href=" #part-2 ">jump</a> and <a href="/page#intro">intro</a>.</p></main>`;

  expect(buildReadableText(html, new URL('https://plain.test/page'))).toStrictEqual({
    text: 'Run, jump and intro.',
    links: [],
  });
});

test('it returns the title and the main text of a page with a nav, a header and a footer', () => {
  const html = `<html>
  <head><title>Release notes</title></head>
  <body>
    <header><a href="/#content">Skip to content</a><p>Platform Solutions Pricing</p></header>
    <nav><ul><li>Home</li><li>Blog</li></ul></nav>
    <main><h1>Version 2</h1><p>The new release reads pages faster.</p></main>
    <footer><p>© 2026 Example</p></footer>
  </body>
</html>`;

  expect(buildReadableText(html, new URL('https://example.test/'))).toStrictEqual({
    text: 'Release notes\n\nVersion 2\n\nThe new release reads pages faster.',
    links: [],
  });
});

test.each([
  ['the main element holds both', '<main>', '</main>'],
  ['the page has no main element', '<div>', '</div>'],
])('it reads the text around an article when %s', (_where, open, close) => {
  const html = `<title>Lamp</title>
${open}<h1>Brass lamp</h1><p>Price: $49. In stock.</p><article><p>Great lamp.</p></article>${close}`;

  expect(buildReadableText(html, new URL('https://shop.test/lamp'))).toStrictEqual({
    text: 'Lamp\n\nBrass lamp\n\nPrice: $49. In stock.\n\nGreat lamp.',
    links: [],
  });
});

test('it keeps the header and the footer inside an article', () => {
  const html = `<title>Post</title>
<header>Site banner</header>
<article><header><h1>The headline</h1></header><p>Body text.</p><footer>By the author</footer></article>`;

  expect(buildReadableText(html, new URL('https://example.test/'))).toStrictEqual({
    text: 'Post\n\nThe headline\n\nBody text.\n\nBy the author',
    links: [],
  });
});

test('it keeps adjacent articles that hold direct text apart', () => {
  expect(
    buildReadableText(
      '<article>First post.</article><article>Second post.</article>',
      new URL('https://example.test/'),
    ),
  ).toStrictEqual({ text: 'First post.\n\nSecond post.', links: [] });
});

test('it keeps the header and the footer inside the main element', () => {
  const html = `<title>Guide</title>
<header>Site banner</header>
<main><header><h1>Getting started</h1></header><p>Install the tool.</p><footer>Last edited today</footer></main>`;

  expect(buildReadableText(html, new URL('https://example.test/'))).toStrictEqual({
    text: 'Guide\n\nGetting started\n\nInstall the tool.\n\nLast edited today',
    links: [],
  });
});

test('it reads every article on a page', () => {
  const html =
    '<title>Index</title><article><p>First post.</p></article><article><p>Second post.</p></article>';

  expect(buildReadableText(html, new URL('https://example.test/'))).toStrictEqual({
    text: 'Index\n\nFirst post.\n\nSecond post.',
    links: [],
  });
});

test('it drops a nav and an aside inside the main element', () => {
  const html = `<title>Guide</title>
<main><nav>On this page: Setup Usage</nav><p>Install the tool.</p><aside>Related: other guides</aside></main>`;

  expect(buildReadableText(html, new URL('https://example.test/'))).toStrictEqual({
    text: 'Guide\n\nInstall the tool.',
    links: [],
  });
});

test('it drops the nav, header, footer and aside of a page with no main or article', () => {
  const html = `<title>Plain page</title>
<header>Banner</header>
<nav>Menu</nav>
<div><p>The page text.</p><aside>Sidebar</aside><p>More text.</p></div>
<footer>Footer links</footer>`;

  expect(buildReadableText(html, new URL('https://example.test/'))).toStrictEqual({
    text: 'Plain page\n\nThe page text.\n\nMore text.',
    links: [],
  });
});

test('it reads the rest of the page when the main element holds no text', () => {
  const html =
    '<title>App</title><nav>Menu</nav><main><div id="root"></div></main><p>Loading the app.</p>';

  expect(buildReadableText(html, new URL('https://example.test/'))).toStrictEqual({
    text: 'App\n\nLoading the app.',
    links: [],
  });
});

test('it decodes numeric and common named entities', () => {
  expect(
    buildReadableText(
      '<p>a &amp; b &lt;c&gt; &#169; &#x2014; &rsquo;</p>',
      new URL('https://example.test/'),
    ),
  ).toStrictEqual({ text: 'a & b <c> © — ’', links: [] });
});

test('it keeps a named reference it does not know as written', () => {
  expect(buildReadableText('<p>&unknownx;</p>', new URL('https://example.test/'))).toStrictEqual({
    text: '&unknownx;',
    links: [],
  });
});

test('it reads the text of a page cut off inside a tag', () => {
  expect(
    buildReadableText('<p>first</p><p>second <scr', new URL('https://example.test/')),
  ).toStrictEqual({ text: 'first\n\nsecond', links: [] });
});

test('it reads past a self-closing svg or math element', () => {
  expect(
    buildReadableText('<p>a<svg/>b</p><math/><p>visible</p>', new URL('https://example.test/')),
  ).toStrictEqual({ text: 'ab\n\nvisible', links: [] });
});

test('it reads the body of a page that leaves out the end of its head', () => {
  expect(
    buildReadableText(
      '<head><title>t</title><body><p>body text</p>',
      new URL('https://example.test/'),
    ),
  ).toStrictEqual({ text: 't\n\nbody text', links: [] });
});

test('it decodes a reference to a lone surrogate as the replacement character', () => {
  expect(buildReadableText('<p>&#xD800;</p>', new URL('https://example.test/'))).toStrictEqual({
    text: '�',
    links: [],
  });
});

test('it returns no text from a script left open', () => {
  expect(
    buildReadableText('<p>shown</p><script>var a = "hidden', new URL('https://example.test/')),
  ).toStrictEqual({ text: 'shown', links: [] });
});

test('it resolves a relative link against the href of the first base element', () => {
  const html =
    '<head><base href="//wiki.test/wiki/"><base href="https://other.test/"></head><body><main><p>See <a href="./Tide_(disambiguation)">tides</a>.</p></main></body>';

  expect(buildReadableText(html, new URL('https://wiki.test/api/page/Tide/html'))).toStrictEqual({
    text: 'See tides \u{E000}0\u{E001}.',
    links: ['https://wiki.test/wiki/Tide_(disambiguation)'],
  });
});

test('it resolves links against the page URL when the base href is no http URL', () => {
  const html =
    '<head><base href="data:text/plain,x"></head><body><main><p><a href="next">next</a></p></main></body>';

  expect(buildReadableText(html, new URL('https://wiki.test/a/b'))).toStrictEqual({
    text: 'next \u{E000}0\u{E001}',
    links: ['https://wiki.test/a/next'],
  });
});

test('it resolves a link that comes before the base element against the base href', () => {
  const html = '<main><a href="next">next</a></main><base href="https://wiki.test/wiki/">';

  expect(
    buildReadableText(html, new URL('https://wiki.test/api/page/Tide/html')).links,
  ).toStrictEqual(['https://wiki.test/wiki/next']);
});
