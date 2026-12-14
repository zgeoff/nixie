import { expect, test } from 'bun:test';
import { validateWidgetAssets } from './validate-widget-assets';

test('it rejects a missing file inside an approved package', () => {
  const errors = validateWidgetAssets(
    {
      kind: 'html',
      html: '<script type="module">import "/rpc/device/packages/ink@1.2.3/missing.mjs";</script>',
      packages: ['ink@1.2.3'],
      widget: { entry: 'index.html', instance: 'paint', revision: 'blue', inputs: {}, files: [] },
    },
    new Map([['ink@1.2.3', ['brush.mjs']]]),
  );

  expect(errors).toStrictEqual([expect.stringContaining('missing.mjs')]);
});

test('it checks module imports relative to their files, including nested imports', () => {
  const errors = validateWidgetAssets({
    kind: 'html',
    html: '<script type="module" src="../panel.mjs"></script>',
    widget: {
      entry: 'pages/index.html',
      instance: 'panel',
      revision: 'blue',
      inputs: {},
      files: [
        {
          path: 'panel.mjs',
          mediaType: 'text/javascript',
          base64: Buffer.from("import './missing.js'").toString('base64'),
        },
      ],
    },
  });

  expect(errors).toStrictEqual([expect.stringContaining('missing.js')]);
});

test('it resolves local images and styles relative to each file', () => {
  const errors = validateWidgetAssets({
    kind: 'html',
    html: '<style>@import url("./style.css");</style><img src="../icon.png">',
    widget: {
      entry: 'pages/index.html',
      instance: 'panel',
      revision: 'blue',
      inputs: {},
      files: [
        {
          path: 'pages/style.css',
          mediaType: 'text/css',
          base64: Buffer.from('body { background:url("../icon.png") }').toString('base64'),
        },
        { path: 'icon.png', mediaType: 'image/png', base64: 'AQID' },
      ],
    },
  });

  expect(errors).toStrictEqual([]);
});

test.each(['../outside.js', 'https://outside.test/unsafe.js', '/outer.js', './absent.js'])(
  'it rejects an unresolved script at %s',
  (path) => {
    const errors = validateWidgetAssets({
      kind: 'html',
      html: `<script type="module">import '${path}';</script>`,
      widget: { entry: 'index.html', instance: 'panel', revision: 'blue', inputs: {}, files: [] },
    });

    expect(errors).toStrictEqual([expect.stringContaining(path)]);
  },
);
