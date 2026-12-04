import type { FillReport, PageDump } from '@heynixie/wire/computer';
import type { Frame } from 'playwright-core';
import type { Tab } from './types';

const textLimitChars = 2_000_000;

// The dump of a tab for a developer. It reads the page while every input, textarea and select shows
// dots in place of its value, and gives the values back at the end.
export async function takePageDump(tab: Tab, report: FillReport): Promise<PageDump> {
  const frames = tab.page.frames();

  await Promise.all(frames.map((frame) => dotValues(frame)));

  try {
    const files: PageDump['files'] = [];

    const add = (name: string, text: string) => {
      files.push({ name, base64: Buffer.from(text.slice(0, textLimitChars)).toString('base64') });
    };

    const snapshot = await readSnapshot(tab);

    add('report.json', JSON.stringify(report, null, 2));
    add('requests.txt', tab.requests.join('\n'));
    add('console.txt', tab.consoleLines.join('\n'));
    add('page.mhtml', snapshot);

    for (const [index, frame] of frames.entries()) {
      const html = await frame.content().catch(() => '');
      const tree = await readAriaTree(frame);

      add(`frame-${String(index)}.html`, html);
      add(`frame-${String(index)}.aria.txt`, tree);
    }

    const picture = await tab.page.screenshot({ type: 'png' }).catch(() => null);

    if (picture !== null) {
      files.push({ name: 'screenshot.png', base64: picture.toString('base64') });
    }

    return { files };
  } finally {
    await Promise.all(frames.map((frame) => restoreValues(frame)));
  }
}

const dots = '••••••••';

const dotScript = `(() => {
  const saved = [];
  for (const el of document.querySelectorAll('input, textarea, select')) {
    saved.push([el, el.value, el.getAttribute('value')]);
    if (el.tagName === 'SELECT') continue;
    if (el.type === 'checkbox' || el.type === 'radio') continue;
    el.value = ${JSON.stringify(dots)};
    el.setAttribute('value', ${JSON.stringify(dots)});
  }
  window.__nixieDumpSaved = saved;
})()`;

async function dotValues(frame: Frame): Promise<void> {
  await frame.evaluate(dotScript).catch(() => null);
}

async function readSnapshot(tab: Tab): Promise<string> {
  const session = await tab.page.context().newCDPSession(tab.page);

  try {
    const snapshot = await session.send('Page.captureSnapshot', { format: 'mhtml' });

    return snapshot.data;
  } catch {
    return '';
  } finally {
    await session.detach().catch(() => null);
  }
}

function readAriaTree(frame: Frame): Promise<string> {
  return frame
    .locator('body')
    .ariaSnapshot({ timeout: 5000 })
    .catch(() => '');
}

const restoreScript = `(() => {
  for (const [el, value, attribute] of window.__nixieDumpSaved || []) {
    if (el.tagName === 'SELECT' || el.type === 'checkbox' || el.type === 'radio') continue;
    el.value = value;
    if (attribute === null) el.removeAttribute('value'); else el.setAttribute('value', attribute);
  }
  delete window.__nixieDumpSaved;
})()`;

async function restoreValues(frame: Frame): Promise<void> {
  await frame.evaluate(restoreScript).catch(() => null);
}
