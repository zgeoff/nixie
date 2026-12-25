import { toSettledResult } from '@zgeoff/std';
import type { ElementHandle, Frame } from 'playwright-core';
import type { TabReply } from '../browser/build-stop.ts';
import { buildStop } from '../browser/build-stop.ts';
import type { Tab } from '../browser/types.ts';

// The page a tab shows as one HTML file, with each frame's page inside it. It holds no value of any
// input and no script. The page itself stays as it is.
export async function readSavedPage(tab: Tab, page: number): Promise<TabReply> {
  if (tab.documents !== page) {
    return buildStop('changed');
  }

  const html = await readHTML(tab.page.mainFrame());

  // the tab may have moved while its page was read
  if (html === null || tab.documents !== page) {
    const reason = tab.page.isClosed() ? 'gone' : 'changed';

    return buildStop(reason);
  }

  return { kind: 'file', base64: Buffer.from(html).toString('base64') };
}

// Null for a frame that closed or can't be read.
async function readHTML(frame: Frame): Promise<string | null> {
  const inner: { element: ElementHandle; html: string }[] = [];

  for (const child of frame.childFrames()) {
    const element = await toSettledResult(child.frameElement());
    const html = await readHTML(child);

    if (element.status === 'fulfilled' && html !== null) {
      inner.push({ element: element.value, html });
    }
  }

  const read = await toSettledResult(runCopy(frame, inner));

  return read.status === 'fulfilled' ? String(read.value) : null;
}

type CopyPage = (inner: unknown) => unknown;

// A document that no window shows takes the copy, so the page's own code never sees it.
const COPY_FUNCTION = `(inner) => {
  const copy = document.implementation.createHTMLDocument('');
  const root = copy.importNode(document.documentElement, true);
  const frames = 'iframe, frame';
  const own = [...document.documentElement.querySelectorAll(frames)];
  [...root.querySelectorAll(frames)].forEach((frame, index) => {
    const found = inner.find((one) => one.element === own[index]);
    frame.removeAttribute('src');
    frame.removeAttribute('srcdoc');
    if (found) frame.setAttribute('srcdoc', found.html);
  });
  for (const el of root.querySelectorAll('script, noscript')) el.remove();
  for (const el of root.querySelectorAll('input')) {
    el.removeAttribute('value');
  }
  for (const el of root.querySelectorAll('textarea')) el.textContent = '';
  for (const el of root.querySelectorAll('option')) el.removeAttribute('selected');
  if (!root.querySelector('base')) {
    const base = copy.createElement('base');
    base.setAttribute('href', document.baseURI);
    const head = root.querySelector('head');
    if (head) head.prepend(base);
  }
  const doctype = document.doctype ? new XMLSerializer().serializeToString(document.doctype) : '';
  return doctype + root.outerHTML;
}`;

async function runCopy(
  frame: Frame,
  inner: readonly { readonly element: ElementHandle; readonly html: string }[],
): Promise<unknown> {
  const made = await frame.evaluateHandle<CopyPage>(COPY_FUNCTION);

  try {
    return await made.evaluate((copy, held) => copy(held), [...inner]);
  } finally {
    await made.dispose();
  }
}
