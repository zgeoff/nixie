import { expect, onTestFinished, test } from 'bun:test';
import { join } from 'node:path';
import invariant from 'tiny-invariant';

async function setupTest() {
  const built = await Bun.build({
    entrypoints: [join(import.meta.dir, 'call-audio.ts')],
    target: 'browser',
  });

  const [script] = built.outputs;

  invariant(script !== undefined, 'the worklet builds to one script');

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request) =>
      new URL(request.url).pathname === '/call-audio.js'
        ? new Response(script)
        : new Response('<p>A page</p>', { headers: { 'content-type': 'text/html' } }),
  });

  onTestFinished(() => server.stop(true));

  const view = new Bun.WebView({ backend: 'chrome', width: 400, height: 300 });

  onTestFinished(() => {
    view.close();
  });

  await view.navigate(`http://localhost:${String(server.port)}/`);

  return {
    run: (code: string): Promise<unknown> => view.evaluate(`(async () => { ${code} })()`),
  };
}

test('it hears the room when the microphone gives no sound yet', async () => {
  const ctx = await setupTest();

  const news = await ctx.run(`
    const audio = new OfflineAudioContext(1, 24000, 24000);

    await audio.audioWorklet.addModule('/call-audio.js');

    const node = new AudioWorkletNode(audio, 'call-audio', { outputChannelCount: [1] });
    const heard = [];

    node.port.onmessage = (event) => heard.push(event.data);
    node.connect(audio.destination);

    await audio.startRendering();

    // the port gives its messages in later tasks
    await new Promise((resolve) => setTimeout(resolve, 100));

    return heard;
  `);

  expect(news).toStrictEqual(['calibrated']);
});
