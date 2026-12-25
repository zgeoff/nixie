import { expect, test } from 'bun:test';
import { listPageProblems } from './list-page-problems.ts';

test.each([
  ['a file beside the page', '<img src="./icon.png">', ['icon.png']],
  ['a file in a folder, by a coded path', '<img src="art/tide%20one.png">', ['art/tide one.png']],
  ['a picture inside the page', '<img src="data:image/png;base64,AQID">', []],
  [
    'a file that a style names',
    '<style>body { background: url("icon.png") }</style>',
    ['icon.png'],
  ],
  ['a part of the page', '<style>path { fill: url(#shade) }</style>', []],
  ['a module', '<script type="module">import "./draw.js";</script>', ['draw.js']],
])('it finds no problem in a page that loads %s', (_what, html, paths) => {
  expect(
    listPageProblems({
      entry: 'index.html',
      html,
      files: paths.map((path) => ({ path, text: null })),
      packages: new Map(),
    }),
  ).toStrictEqual([]);
});

test.each([
  ['outside the widget', '../outside.js'],
  ['outside the widget by a coded path', '%2e%2e/%2e%2e/outside.js'],
  ['on another site', 'https://outside.example/draw.js'],
  ['on another site with no scheme', '//outside.example/draw.js'],
  ['at the root of nixie', '/rpc/session/current'],
  ['that is not there', './absent.js'],
])('it names a script %s', (_what, path) => {
  expect(
    listPageProblems({
      entry: 'index.html',
      html: `<script src="${path}"></script>`,
      files: [],
      packages: new Map(),
    }),
  ).toStrictEqual([`index.html: the widget has no file ${path}`]);
});

test('it reads each file relative to its own folder, through the imports of a script', () => {
  expect(
    listPageProblems({
      entry: 'pages/index.html',
      html: '<script type="module" src="../panel.mjs"></script>',
      files: [
        { path: 'panel.mjs', text: "import './missing.js'" },
        { path: 'pages/tide.css', text: 'body { background: url("../icon.png") }' },
        { path: 'icon.png', text: null },
      ],
      packages: new Map(),
    }),
  ).toStrictEqual(['panel.mjs: the widget has no file ./missing.js']);
});

test('it takes a file of a declared package, and names one that the package lacks', () => {
  const brushes = new Set(['brush.js']);

  expect(
    listPageProblems({
      entry: 'index.html',
      html: '<script src="packages/ink@1.2.3/brush.js"></script><script src="packages/ink@1.2.3/none.js"></script>',
      files: [],
      packages: new Map([['ink@1.2.3', brushes]]),
    }),
  ).toStrictEqual(['index.html: the widget has no file packages/ink@1.2.3/none.js']);
});

test('it names a file of a package that the widget does not declare', () => {
  expect(
    listPageProblems({
      entry: 'index.html',
      html: '<script src="packages/ink@1.2.3/brush.js"></script>',
      files: [],
      packages: new Map(),
    }),
  ).toStrictEqual(['index.html: the widget has no file packages/ink@1.2.3/brush.js']);
});

test('it names an import by a bare name', () => {
  expect(
    listPageProblems({
      entry: 'index.html',
      html: '<script type="module">import ink from "ink";</script>',
      files: [],
      packages: new Map(),
    }),
  ).toStrictEqual(['index.html: the widget has no file ink']);
});

test.each(['link', 'IFRAME', 'frame', 'object', 'embed', 'base'])(
  'it names the tag %s, which a page may not have',
  (tag) => {
    expect(
      listPageProblems({
        entry: 'index.html',
        html: `<${tag} href="x"><p>Tides</p>`,
        files: [],
        packages: new Map(),
      }),
    ).toStrictEqual([`index.html: a page can't have the tag ${tag.toLowerCase()}`]);
  },
);

test('it names a script that does not parse', () => {
  expect(
    listPageProblems({
      entry: 'index.html',
      html: '<script>const = ;</script>',
      files: [],
      packages: new Map(),
    }),
  ).toStrictEqual(['index.html: a script does not parse']);
});

test('it leaves data that is no script alone', () => {
  expect(
    listPageProblems({
      entry: 'index.html',
      html: '<script type="application/json">{"import": "nothing"}</script>',
      files: [],
      packages: new Map(),
    }),
  ).toStrictEqual([]);
});

test('it names a page longer than 200,000 characters', () => {
  expect(
    listPageProblems({
      entry: 'index.html',
      html: 'a'.repeat(200_001),
      files: [],
      packages: new Map(),
    }),
  ).toStrictEqual(['index.html: the page is longer than 200,000 characters']);
});
