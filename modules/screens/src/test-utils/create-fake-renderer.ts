import { createFakeRuntime } from '@heynixie/sandboxes/test-utils';
import type { FakeRuntime } from '@heynixie/sandboxes/test-utils';
import { DRAW_GUEST, drawRequest, drawing } from '@heynixie/screen-page';
import type { DrawReply, DrawRequest, Drawing, UnpackReply } from '@heynixie/screen-page';
import invariant from 'tiny-invariant';

type Bytes = Uint8Array<ArrayBuffer>;

type Guest = Awaited<ReturnType<FakeRuntime['runtime']['create']>>;

// The start of a PNG, which is all that nixie looks at.
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);

interface SentDrawing {
  readonly request: DrawRequest;
  readonly drawing: Drawing;

  // the text of a file by its address, or null for one that nixie didn't send
  readonly pickText: (address: string) => string | null;
}

export interface FakeRenderer {
  readonly runtime: FakeRuntime['runtime'];
  readonly specs: Parameters<FakeRuntime['runtime']['create']>[1][];

  // every sandbox there is now
  readonly held: FakeRuntime['held'];

  // each picture that nixie asked for, in order
  readonly sent: SentDrawing[];

  // each command that ran, with the account it ran as
  readonly commands: string[][];

  // what a draw answers, which a test may change, or make fail or hang
  draw: (signal: AbortSignal | undefined) => Promise<DrawReply>;
  picture: Bytes;

  // what an unpack answers, with the bundle it writes
  unpack: (tarball: Bytes) => { readonly reply: UnpackReply; readonly bundle?: Bytes };
}

// A sandbox runtime whose guests stand in for the program that draws and unpacks.
export function createFakeRenderer(): FakeRenderer {
  const fake = createFakeRuntime();
  const answerExec = fake.exec;

  const buildGuest = (guest: Guest): Guest => {
    const disk = new Map<string, Bytes>();

    const writeReply = (reply: DrawReply | UnpackReply) => {
      disk.set(DRAW_GUEST.reply, new TextEncoder().encode(JSON.stringify(reply)));
    };

    const runDraw = async (signal: AbortSignal | undefined) => {
      renderer.sent.push(parseSent(disk));

      const reply = await renderer.draw(signal);

      writeReply(reply);

      disk.set(DRAW_GUEST.picture, renderer.picture);
    };

    const runUnpack = () => {
      const tarball = disk.get(DRAW_GUEST.tarball);

      invariant(tarball, 'nixie sent the tarball');

      const made = renderer.unpack(tarball);

      writeReply(made.reply);

      if (made.bundle !== undefined) {
        disk.set(DRAW_GUEST.bundle, made.bundle);
      }
    };

    return {
      ...guest,
      copyIn: async (files) => {
        await guest.copyIn(files);

        for (const file of files) {
          disk.set(file.path, new Uint8Array(file.content));
        }
      },
      copyOut: (paths) =>
        Promise.resolve(
          paths.map((path) => ({ path, content: disk.get(path) ?? new Uint8Array(0) })),
        ),
      exec: async (command, signal) => {
        renderer.commands.push([...command.argv]);

        const job = command.argv.at(-1);

        if (job === 'draw') {
          await runDraw(signal);
        } else if (job === 'unpack') {
          runUnpack();
        }

        return answerExec(command, new Map(), signal);
      },
    };
  };

  const renderer: FakeRenderer = {
    specs: [],
    held: fake.held,
    sent: [],
    commands: [],
    draw: () => Promise.resolve({ kind: 'drawn', errors: [] }),
    picture: PNG,
    unpack: () => ({ reply: { kind: 'refused', reason: 'not-a-tarball' } }),
    runtime: {
      ...fake.runtime,
      create: async (...args) => {
        const guest = await fake.runtime.create(...args);

        renderer.specs.push(args[1]);

        return buildGuest(guest);
      },
    },
  };

  return renderer;
}

function parseSent(disk: ReadonlyMap<string, Bytes>): SentDrawing {
  const decode = (path: string) => new TextDecoder().decode(disk.get(path));
  const text: unknown = JSON.parse(decode(DRAW_GUEST.request));
  const request = drawRequest.parse(text);

  const pickText = (address: string) => {
    const found = request.files.find((one) => one.address === address);

    return found === undefined ? null : decode(`${DRAW_GUEST.folder}/${found.file}`);
  };

  const held = /<script[^>]* id="drawing">(?<json>.*?)<\/script>/su.exec(
    pickText('/index.html') ?? '',
  );

  const shown: unknown = JSON.parse(held?.groups?.['json'] ?? 'null');

  return { request, drawing: drawing.parse(shown), pickText };
}
