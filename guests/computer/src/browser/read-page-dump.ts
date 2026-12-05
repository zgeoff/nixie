import type { FillReport, PageDump } from '@heynixie/wire/computer';
import type { Frame } from 'playwright-core';
import type { Tab } from './types';

const textLimitChars = 2_000_000;

export interface DumpOptions {
  readonly isShot: boolean;
}

// The dump of a tab for a developer. It never changes the page: each frame's DOM comes from a
// detached copy whose inputs read as dots, and the server dots out each secret it knows. A card look
// or a tab that holds a filled card takes no screenshot, which would show the number.
export async function readPageDump(
  tab: Tab,
  report: FillReport,
  options: DumpOptions,
): Promise<PageDump> {
  const frames = tab.page.frames();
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
    const html = await readDottedHTML(frame);
    const tree = await readAriaTree(frame);

    add(`frame-${String(index)}.html`, html);
    add(`frame-${String(index)}.aria.txt`, tree);
  }

  const picture = options.isShot ? await readScreenshot(tab) : null;

  if (picture !== null) {
    files.push({ name: 'screenshot.png', base64: picture });
  }

  return { files };
}

// The snapshot goes through the protocol, which adds nothing to the page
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

const dots = '••••••••';

// A detached document takes the copy, so the page's observers and custom elements never see it
const dottedHTMLScript = `(() => {
  const copy = document.implementation.createHTMLDocument('');
  const root = copy.importNode(document.documentElement, true);
  for (const el of root.querySelectorAll('input, textarea')) {
    if (el.type === 'checkbox' || el.type === 'radio') continue;
    if (el.tagName === 'TEXTAREA') el.textContent = ${JSON.stringify(dots)};
    else el.setAttribute('value', ${JSON.stringify(dots)});
  }
  const doctype = document.doctype ? new XMLSerializer().serializeToString(document.doctype) : '';
  return doctype + root.outerHTML;
})()`;

async function readDottedHTML(frame: Frame): Promise<string> {
  const html: unknown = await frame.evaluate(dottedHTMLScript).catch(() => '');

  return typeof html === 'string' ? html : '';
}

const valueLine =
  /^(?<head>\s*- (?:textbox|searchbox|combobox|spinbutton)(?: "(?:[^"\\]|\\.)*")?(?: \[[^\]]*\])*):.*$/gmu;

// The accessibility tree shows the value of a text control after a colon, which the dump dots out
async function readAriaTree(frame: Frame): Promise<string> {
  const tree = await frame
    .locator('body')
    .ariaSnapshot({ timeout: 5000 })
    .catch(() => '');

  return tree.replaceAll(valueLine, `$<head>: ${dots}`);
}

// The screenshot call of the browser library adds a style element to the page, so this one goes
// through the protocol
async function readScreenshot(tab: Tab): Promise<string | null> {
  const session = await tab.page.context().newCDPSession(tab.page);

  try {
    const shot = await session.send('Page.captureScreenshot', { format: 'png' });

    return shot.data;
  } catch {
    return null;
  } finally {
    await session.detach().catch(() => null);
  }
}
