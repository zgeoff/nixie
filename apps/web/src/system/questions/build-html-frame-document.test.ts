import { expect, test } from 'bun:test';
import { buildHTMLFrameDocument } from './build-html-frame-document.ts';

test('it keeps markup that closes the attribute inside the sandboxed frame', async () => {
  const hostile = `"></iframe><script>top.location='https://bad.example'</script><iframe srcdoc="`;
  const found: string[] = [];
  const frames: { srcdoc: string | null; sandbox: string | null }[] = [];

  const rewriter = new HTMLRewriter()
    .on('*', {
      element: (element) => {
        found.push(element.tagName);
      },
    })
    .on('iframe', {
      element: (element) => {
        frames.push({
          srcdoc: element.getAttribute('srcdoc'),
          sandbox: element.getAttribute('sandbox'),
        });
      },
    });

  await rewriter.transform(new Response(buildHTMLFrameDocument(hostile))).text();

  expect({ found, frames }).toStrictEqual({
    found: ['meta', 'iframe'],
    frames: [{ srcdoc: expect.stringContaining('<script>'), sandbox: '' }],
  });
});
