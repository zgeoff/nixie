import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { encodeFrame, frameHeaderBytes } from '@heynixie/wire/guest';
import { decodeRenderReply, encodeRenderMessage } from '@heynixie/wire/render';
import { buildMockRenderRequest, readPNGSize } from '@heynixie/wire/test-utils';

test('it writes one complete reply when the picture exceeds the output pipe buffer', async () => {
  const request = buildMockRenderRequest({
    width: 1280,
    height: 720,
    script: `
      document.body.style.height = '100vh';
      document.body.style.background = 'linear-gradient(42deg, #223355, #335566)';
      window.__nixieReady = true;
    `,
  });

  const frame = encodeFrame(encodeRenderMessage(request));
  const guest = join(import.meta.dir, 'main.ts');

  // A shell pipeline gives the guest a Unix pipe like the one it writes to in its sandbox.
  const child = Bun.spawn(
    ['bash', '-o', 'pipefail', '-c', '"$0" "$1" | cat', process.execPath, guest],
    {
      stdin: new Blob([frame]),
      stdout: 'pipe',
      stderr: 'inherit',
    },
  );

  const [bytes, exitCode] = await Promise.all([child.stdout.bytes(), child.exited]);

  const sizeBytes = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0);

  expect(exitCode).toBe(0);
  expect(sizeBytes).toBeGreaterThan(64 * 1024);
  expect(bytes.length).toBe(frameHeaderBytes + sizeBytes);

  const reply = decodeRenderReply(bytes.slice(frameHeaderBytes));

  const dimensions =
    reply.kind === 'picture' ? readPNGSize(Buffer.from(reply.base64, 'base64')) : reply;

  expect(dimensions).toStrictEqual({ width: 1280, height: 720 });
});
