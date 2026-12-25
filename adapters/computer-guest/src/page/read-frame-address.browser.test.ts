import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { readShownPage, startTestBrowser } from '../test-utils/start-test-browser.ts';

// A shop whose page holds one frame, which another site may fill.
async function setupTest() {
  const browser = await startTestBrowser({
    pages: {
      '/': '<h1>Shop</h1><iframe name="held"></iframe>',
      '/blob':
        "<script>location = URL.createObjectURL(new Blob(['<button>Go</button>'], { type: 'text/html' }))</script>",
      '/data': "<script>location = 'data:text/html,<button>Go</button>'</script>",
      '/ad': '<button>Go</button>',

      // The inner frame sits in the ad, which fills it once the frame has sent itself to a blank page.
      '/blank': `<iframe name="inner" src="/leaves"></iframe><script>
        const timer = setInterval(() => {
          if (frames.inner.location.href !== 'about:blank' || !frames.inner.document.body) return;
          if (!window.hasLeft) return;
          frames.inner.document.body.innerHTML = '<button>Go</button>';
          clearInterval(timer);
        }, 20);
      </script>`,
      '/leaves': "<script>parent.hasLeft = true; location = 'about:blank'</script>",
    },
  });

  await browser.open('/');

  const tab = browser.state.tabs.get('t1');

  return {
    ...browser,
    ad: `https://ad.example:${String(browser.site.port)}`,

    // sets each attribute of the frame in turn
    fillFrame: async (attributes: readonly (readonly [name: string, value: string])[]) => {
      await tab?.page.evaluate(`(() => {
        const frame = document.querySelector('iframe');
        for (const [name, value] of ${JSON.stringify(attributes)}) frame.setAttribute(name, value);
      })()`);
    },

    // the frame of the one control, once the page shows it
    readFrame: async () => {
      const found = { frame: '' };

      await waitFor(async () => {
        const reply = await browser.answer({ kind: 'read', tab: 't1', withPicture: false });

        const [control] = readShownPage(reply).controls;

        expect(control?.name).toBe('Go');

        found.frame = control?.frame ?? '';
      });

      return found.frame;
    },
  };
}

test.each(['/blob', '/blank'])(
  'it gives a frame of another site that sends itself to a page with no web address its own site: %s',
  async (path) => {
    const ctx = await setupTest();

    await ctx.fillFrame([['src', `${ctx.ad}${path}`]]);

    const frame = await ctx.readFrame();

    expect(new URL(frame).origin).toBe(ctx.ad);
  },
);

test.each([
  {
    title: 'that another site sent to a data address',
    toAttributes: (ad: string) => [['src', `${ad}/data`]] as const,
  },
  {
    title: 'that the page sandboxed',

    // a sandbox holds from the next load on
    toAttributes: () =>
      [
        ['sandbox', 'allow-scripts'],
        ['srcdoc', '<button>Go</button>'],
      ] as const,
  },
])('it names no site for a frame $title', async (row) => {
  const ctx = await setupTest();

  await ctx.fillFrame(row.toAttributes(ctx.ad));

  const frame = await ctx.readFrame();

  expect(frame).toBe('null');
});

test('it gives a frame that the page wrote the address of the page', async () => {
  const ctx = await setupTest();

  await ctx.fillFrame([['srcdoc', '<button>Go</button>']]);

  const frame = await ctx.readFrame();

  expect(frame).toBe(`${ctx.shop}/`);
});

test('it gives a frame with a web address that address', async () => {
  const ctx = await setupTest();

  await ctx.fillFrame([['src', `${ctx.ad}/ad`]]);

  const frame = await ctx.readFrame();

  expect(frame).toBe(`${ctx.ad}/ad`);
});

test('it presses a control of a frame at a blob address, which the page can see has not changed', async () => {
  const ctx = await setupTest();

  await ctx.fillFrame([['src', `${ctx.ad}/blob`]]);
  await ctx.readFrame();

  const read = await ctx.answer({ kind: 'read', tab: 't1', withPicture: false });

  const page = readShownPage(read);
  const [control] = page.controls;

  const reply = await ctx.answer({
    kind: 'click',
    tab: page.tab,
    page: page.page,
    control: control?.control ?? '',
    expect: {
      role: control?.role ?? '',
      name: control?.name ?? '',
      address: control?.address ?? null,
      isPlainLink: control?.isPlainLink ?? false,
      frame: control?.frame ?? '',
      pageAddress: page.address,
    },
    withPicture: false,
  });

  expect(reply.kind).toBe('page');
});
