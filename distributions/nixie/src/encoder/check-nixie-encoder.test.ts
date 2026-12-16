import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkNixieEncoder } from './check-nixie-encoder.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-encoder-check-'));
  const lines: string[] = [];

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  return {
    folder,
    lines,
    print: (line: string) => {
      lines.push(line);
    },
  };
}

test('it refuses a folder that holds no model, and exits 1', async () => {
  const ctx = setupTest();

  const code = await checkNixieEncoder(ctx.folder, ctx.print);

  expect({ code, lines: ctx.lines }).toMatchObject({
    code: 1,
    lines: [
      expect.stringMatching(
        new RegExp(`^refused encoder: Error: the encoder model in ${ctx.folder}`, 'u'),
      ),
    ],
  });
});

// The model files never download in a test; this runs only where NIXIE_ENCODER_DIR holds them.
test.skipIf(process.env['NIXIE_ENCODER_DIR'] === undefined)(
  'it matches a question to the note it means, with the real encoder',
  async () => {
    const ctx = setupTest();
    const encoderDir = process.env['NIXIE_ENCODER_DIR'] ?? '';

    const code = await checkNixieEncoder(encoderDir, ctx.print);

    expect({ code, lines: ctx.lines }).toStrictEqual({
      code: 0,
      lines: [
        `the encoder in ${encoderDir} encoded a query as 768 numbers and matched it by meaning`,
      ],
    });
  },
);
