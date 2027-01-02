import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { registerTestCleanup, waitFor } from '@zgeoff/testing';
import { build, preview } from 'vite';

async function setupTest() {
  const configFile = join(import.meta.dirname, 'vite.config.ts');

  const outDir = await mkdtemp(join(tmpdir(), 'gallery-'));

  registerTestCleanup(() => rm(outDir, { force: true, recursive: true }));

  // The development server can draw the page before its styles arrive, and load it a second time.
  await build({
    build: { emptyOutDir: true, minify: false, outDir },
    configFile,
    logLevel: 'error',
  });

  const server = await preview({
    build: { outDir },
    configFile,
    logLevel: 'error',
    preview: { host: '127.0.0.1', port: 0 },
  });

  registerTestCleanup(() => server.close());

  const view = new Bun.WebView({ backend: 'chrome', width: 1440, height: 900 });

  registerTestCleanup(() => {
    view.close();
  });

  await view.navigate('about:blank');

  return {
    view,
    openPhone: async (path: string) => {
      await view.cdp('Emulation.setTouchEmulationEnabled', { enabled: true });

      await view.cdp('Emulation.setDeviceMetricsOverride', {
        deviceScaleFactor: 1,
        height: 700,
        mobile: true,
        width: 320,
      });

      await view.navigate(`${String(server.resolvedUrls?.local[0])}${path}`);

      await waitFor(async () => {
        const isDrawn = await view.evaluate<boolean>(
          "document.querySelector('[data-part]') !== null",
        );

        expect(isDrawn).toBe(true);
      });
    },
  };
}

test('it fits every part in a window 320 px wide, with no stripe down a left edge', async () => {
  const ctx = await setupTest();

  await ctx.openPhone('');

  const faults = await ctx.view.evaluate(`(() => {
    const wide = [];
    const striped = [];
    for (const part of document.querySelectorAll('[data-part]')) {
      for (const theme of part.querySelectorAll(':scope > [data-theme]')) {
        if (theme.scrollWidth > innerWidth) wide.push(part.id);
      }
      for (const element of part.querySelectorAll('*')) {
        const style = getComputedStyle(element);
        const left = parseFloat(style.borderLeftWidth);
        if (left > 1 && left > parseFloat(style.borderRightWidth)) striped.push(part.id);
      }
    }
    return { pageWidth: document.documentElement.scrollWidth, striped, wide };
  })()`);

  expect(faults).toStrictEqual({ pageWidth: 320, striped: [], wide: [] });
});

// The message box is left out: its words are one line tall inside a box that is taller. So is a link
// inside a sentence, which takes the height of its line.
test('it gives a finger 44 px on every control', async () => {
  const ctx = await setupTest();

  await ctx.openPhone('');

  const small = await ctx.view.evaluate(`(() => {
    const small = [];
    for (const part of document.querySelectorAll('[data-part]:not(#message-box, #text-link, #note)')) {
      const controls = part.querySelectorAll(
        '[data-theme=light] :is(a, button, input, select, summary, textarea)',
      );
      for (const control of controls) {
        control.scrollIntoView({ block: 'center' });
        const box = control.getBoundingClientRect();
        if (box.width === 0 || control.closest('[inert]') !== null) continue;
        const middle = box.top + box.height / 2;
        const x = box.left + Math.min(box.width / 2, 60);
        const isHit = (offset) => {
          const hit = document.elementFromPoint(x, middle + offset);
          return hit !== null && control.contains(hit);
        };
        let height = 0;
        for (let offset = 0; offset < 44 && isHit(offset); offset += 1) height += 1;
        for (let offset = -1; offset > -44 && isHit(offset); offset -= 1) height += 1;
        if (height < 43) small.push(part.id + ': ' + (control.getAttribute('aria-label') ?? control.textContent) + ' ' + height);
      }
    }
    return small;
  })()`);

  expect(small).toStrictEqual([]);
});

test("it opens a row's link from anywhere on the row but its own controls", async () => {
  const ctx = await setupTest();

  await ctx.openPhone('?part=row');

  const hits = await ctx.view.evaluate(`(() => {
    const row = document.querySelector('li');
    const readHit = (element) => {
      const box = element.getBoundingClientRect();
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return hit?.closest('a, button')?.tagName;
    };
    const facts = [...row.querySelectorAll('div')].findLast((part) => part.textContent.startsWith('Tomatoes'));
    return { facts: readHit(facts), menu: readHit(row.querySelector('button')) };
  })()`);

  expect(hits).toStrictEqual({ facts: 'A', menu: 'BUTTON' });
});

test('it keeps a sticky search in view while its list scrolls', async () => {
  const ctx = await setupTest();

  await ctx.openPhone('?part=search-toolbar');

  const top = await ctx.view.evaluate<number>(`(() => {
    const toolbar = document.querySelector('form[role=search]').parentElement.parentElement;
    toolbar.nextElementSibling.style.height = '2000px';
    scrollTo(0, 800);
    return toolbar.getBoundingClientRect().top;
  })()`);

  expect(top).toBe(0);
});

test('it keeps four short options on one line on a small phone', async () => {
  const ctx = await setupTest();

  await ctx.openPhone('?part=segmented-control');

  const lines = await ctx.view.evaluate(`(() => {
    const options = document.querySelectorAll('[data-theme=light] [aria-label="Beds to show"] button');
    return new Set([...options].map((option) => option.getBoundingClientRect().top)).size;
  })()`);

  expect(lines).toBe(1);
});

test('it keeps the label of a disclosure on one line, and moves its detail below', async () => {
  const ctx = await setupTest();

  await ctx.openPhone('?part=disclosure');

  const isWhole = await ctx.view.evaluate(`(() => {
    const words = [...document.querySelectorAll('summary span')].find((span) => span.textContent === 'Seeds, tools and the cost');
    return words.getClientRects().length === 1 && words.getBoundingClientRect().height < 30;
  })()`);

  expect(isWhole).toBe(true);
});

test('it gives an empty text area that grows the height of its rows', async () => {
  const ctx = await setupTest();

  await ctx.openPhone('?part=text-area');

  const rows = await ctx.view.evaluate(`(() => {
    const area = document.querySelector('textarea[placeholder="One on each line"]');
    const style = getComputedStyle(area);
    const room = area.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    return Math.round(room / parseFloat(style.lineHeight));
  })()`);

  expect(rows).toBe(4);
});

test('it draws one line under a row that ends in a list', async () => {
  const ctx = await setupTest();

  await ctx.openPhone('?part=row');

  const lines = await ctx.view.evaluate(`(() => {
    const inner = [...document.querySelectorAll('[aria-label="Tools on the rack"] > li')];
    return inner.slice(0, 2).map((row) => getComputedStyle(row).borderBottomWidth);
  })()`);

  expect(lines).toStrictEqual(['1px', '0px']);
});

test('it starts a page header at its title when its way back draws nothing', async () => {
  const ctx = await setupTest();

  await ctx.openPhone('?part=page-header');

  const gap = await ctx.view.evaluate(`(() => {
    const title = [...document.querySelectorAll('h1')].find((heading) => heading.textContent === 'Garden on a wide screen');
    return title.getBoundingClientRect().top - title.closest('header').getBoundingClientRect().top;
  })()`);

  expect(gap).toBe(0);
});
