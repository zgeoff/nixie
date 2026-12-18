import { expect, test } from 'bun:test';
import { buildHTMLFrameDocument } from './build-html-frame-document.ts';

test('it keeps markup that closes the attribute inside the sandboxed frame', async () => {
  const hostile = `"></iframe><script>top.location='https://bad.example'</script><iframe srcdoc="`;
  const found: string[] = [];
  const held: string[] = [];

  const rewriter = new HTMLRewriter()
    .on('*', {
      element: (element) => {
        found.push(element.tagName);
      },
    })
    .on('iframe', {
      element: (element) => {
        held.push(element.getAttribute('srcdoc') ?? '', element.getAttribute('sandbox') ?? 'none');
      },
    });

  await rewriter.transform(new Response(buildHTMLFrameDocument(hostile))).text();

  expect({
    found,
    isHeld: held[0]?.includes('&lt;script') === true || held[0]?.includes('<script') === true,
    sandbox: held[1],
  }).toStrictEqual({
    found: ['meta', 'iframe'],
    isHeld: true,
    sandbox: '',
  });
});
