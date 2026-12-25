import { expect, test } from 'bun:test';
import { collectPageNeeds } from './collect-page-needs.ts';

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
    collectPageNeeds({
      entry: 'index.html',
      html,
      files: paths.map((path) => ({ path, text: null })),
    }),
  ).toStrictEqual({ problems: [], packageFiles: [] });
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
    collectPageNeeds({
      entry: 'index.html',
      html: `<script src="${path}"></script>`,
      files: [],
    }),
  ).toStrictEqual({ problems: [`index.html: the widget has no file ${path}`], packageFiles: [] });
});

test('it reads each file relative to its own folder, through the imports of a script', () => {
  expect(
    collectPageNeeds({
      entry: 'pages/index.html',
      html: '<script type="module" src="../panel.mjs"></script>',
      files: [
        { path: 'panel.mjs', text: "import './missing.js'" },
        { path: 'pages/tide.css', text: 'body { background: url("../icon.png") }' },
        { path: 'icon.png', text: null },
      ],
    }),
  ).toStrictEqual({
    problems: ['panel.mjs: the widget has no file ./missing.js'],
    packageFiles: [],
  });
});

test('it gives each file that the page loads from a package, once', () => {
  expect(
    collectPageNeeds({
      entry: 'pages/index.html',
      html: '<script src="../packages/ink@1.2.3/brush.js"></script><script src="../packages/ink@1.2.3/brush.js"></script>',
      files: [],
    }),
  ).toStrictEqual({
    problems: [],
    packageFiles: [
      {
        from: 'pages/index.html',
        path: '../packages/ink@1.2.3/brush.js',
        opened: 'packages/ink@1.2.3/brush.js',
      },
    ],
  });
});

test('it names an import by a bare name', () => {
  expect(
    collectPageNeeds({
      entry: 'index.html',
      html: '<script type="module">import ink from "ink";</script>',
      files: [],
    }),
  ).toStrictEqual({ problems: ['index.html: the widget has no file ink'], packageFiles: [] });
});

test.each(['link', 'IFRAME', 'frame', 'object', 'embed', 'base'])(
  'it names the tag %s, which a page may not have',
  (tag) => {
    expect(
      collectPageNeeds({
        entry: 'index.html',
        html: `<${tag} href="x"><p>Tides</p>`,
        files: [],
      }),
    ).toStrictEqual({
      problems: [`index.html: a page can't have the tag ${tag.toLowerCase()}`],
      packageFiles: [],
    });
  },
);

test('it names a script that does not parse', () => {
  expect(
    collectPageNeeds({
      entry: 'index.html',
      html: '<script>const = ;</script>',
      files: [],
    }),
  ).toStrictEqual({ problems: ['index.html: a script does not parse'], packageFiles: [] });
});

test('it leaves data that is no script alone', () => {
  expect(
    collectPageNeeds({
      entry: 'index.html',
      html: '<script type="application/json">{"import": "nothing"}</script>',
      files: [],
    }),
  ).toStrictEqual({ problems: [], packageFiles: [] });
});

test('it names a page longer than 200,000 characters', () => {
  expect(
    collectPageNeeds({
      entry: 'index.html',
      html: 'a'.repeat(200_001),
      files: [],
    }),
  ).toStrictEqual({
    problems: ['index.html: the page is longer than 200,000 characters'],
    packageFiles: [],
  });
});
