import { expect, onTestFinished, test } from 'bun:test';
import { DRAWN_PAGE_POLICY } from '@heynixie/screen-page';
import invariant from 'tiny-invariant';
import { drawPicture } from './draw-picture.ts';
import { requireTestBrowser } from './test-utils/require-test-browser.ts';

interface TestFile {
  readonly text: string;
  readonly mediaType?: string;
  readonly isFrame?: boolean;
}

interface TestSize {
  readonly width: number;
  readonly height: number;
  readonly pixelRatio: number;
}

function setupTest() {
  const executablePath = requireTestBrowser();

  return {
    draw: (files: Readonly<Record<string, TestFile>>, size: Partial<TestSize> = {}) =>
      drawPicture(
        {
          width: 300,
          height: 200,
          pixelRatio: 1,
          ...size,
          zone: 'Australia/Sydney',
          files: Object.entries(files).map(([address, one]) => ({
            address,
            file: address,
            mediaType: one.mediaType ?? 'text/html',
            policy: one.isFrame === true ? DRAWN_PAGE_POLICY : null,
          })),
        },
        {
          executablePath,
          readyMs: 1500,
          readBytes: (path) => Promise.resolve(new TextEncoder().encode(files[path]?.text)),
        },
      ),
  };
}

test.each([
  { width: 1872, height: 1404, pixelRatio: 2 },
  { width: 1873, height: 1404, pixelRatio: 2 },
  { width: 1233, height: 1251, pixelRatio: 2.5 },
])('it takes a picture of $width by $height pixels at ratio $pixelRatio', async (size) => {
  const ctx = setupTest();

  const drawn = await ctx.draw(
    { '/index.html': { text: '<script>pageErrors = []; isDrawn = true;</script>' } },
    size,
  );

  invariant(drawn.kind === 'drawn', JSON.stringify(drawn));

  const head = new DataView(drawn.png.buffer, drawn.png.byteOffset);

  expect([head.getUint32(16), head.getUint32(20)]).toStrictEqual([size.width, size.height]);
});

test('it gives back what the pages reported, and the time zone of the screen', async () => {
  const ctx = setupTest();

  const drawn = await ctx.draw({
    '/index.html': {
      text: `<script>
        const message = Intl.DateTimeFormat().resolvedOptions().timeZone;
        pageErrors = [{ shownID: 'shown-1', message }];
        isDrawn = true;
      </script>`,
    },
  });

  expect(drawn).toMatchObject({
    kind: 'drawn',
    errors: [{ shownID: 'shown-1', message: 'Australia/Sydney' }],
  });
});

test('it says why a page never got ready', async () => {
  const ctx = setupTest();

  const drawn = await ctx.draw({
    '/index.html': { text: '<script>throw new Error("The chart has no rows.");</script>' },
  });

  expect(drawn).toStrictEqual({ kind: 'failed', reason: 'The chart has no rows.' });
});

test('it loads the files of a package in a frame, and lets the frame reach nothing else', async () => {
  const ctx = setupTest();
  const hits: string[] = [];

  const answerRequest = (request: Request): Response => {
    hits.push(request.url);

    return new Response('found');
  };

  const server = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: answerRequest });

  onTestFinished(() => server.stop(true));

  const outside = `http://127.0.0.1:${String(server.port)}/`;

  const drawn = await ctx.draw({
    '/index.html': {
      text: `<iframe sandbox="allow-scripts" src="/w/index.html"></iframe><script>
        pageErrors = [];
        addEventListener('message', (event) => {
          pageErrors.push({ shownID: 'w', message: event.data });
          isDrawn = true;
        });
      </script>`,
    },
    '/w/index.html': {
      isFrame: true,
      text: `<script src="packages/ink@1.0.0/ink.js"></script><script>
        const tries = [
          fetch('${outside}'),
          new Promise((resolve, reject) => {
            const image = new Image();
            image.onload = resolve;
            image.onerror = reject;
            image.src = '${outside}';
          }),
        ];
        Promise.allSettled(tries).then((ends) => {
          parent.postMessage([ink, ...ends.map((end) => end.status)].join(' '), '*');
        });
      </script>`,
    },
    '/w/packages/ink@1.0.0/ink.js': { mediaType: 'text/javascript', text: 'var ink = "blue";' },
  });

  expect({ drawn, hits }).toMatchObject({
    drawn: { kind: 'drawn', errors: [{ message: 'blue rejected rejected' }] },
    hits: [],
  });
});
