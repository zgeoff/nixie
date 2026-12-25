import { DRAW_GUEST, buildPackageBundle, drawRequest } from '@heynixie/screen-page';
import type { DrawReply, UnpackReply } from '@heynixie/screen-page';
import { drawPicture } from './draw-picture.ts';
import { parsePackageTarball } from './parse-package-tarball.ts';

// Runs one command of nixie's: draw takes a picture of the page that nixie sent, and unpack turns the
// tarball of a package into one bundle. The answer is a file, and so is what goes with it.
export async function runDrawGuest(command: string | undefined): Promise<number> {
  if (command !== 'draw' && command !== 'unpack') {
    return 2;
  }

  const reply = await (command === 'draw' ? runDraw() : runUnpack());

  await Bun.write(DRAW_GUEST.reply, JSON.stringify(reply));

  return 0;
}

async function runDraw(): Promise<DrawReply> {
  const text: unknown = await Bun.file(DRAW_GUEST.request).json();

  const drawn = await drawPicture(drawRequest.parse(text), {
    readBytes: (path) => Bun.file(`${DRAW_GUEST.folder}/${path}`).bytes(),
  });

  if (drawn.kind === 'failed') {
    return drawn;
  }

  await Bun.write(DRAW_GUEST.picture, drawn.png);

  return { kind: 'drawn', errors: [...drawn.errors] };
}

async function runUnpack(): Promise<UnpackReply> {
  const tarball = await Bun.file(DRAW_GUEST.tarball).bytes();

  const parsed = parsePackageTarball(tarball);

  if (parsed.kind === 'refused') {
    return parsed;
  }

  await Bun.write(DRAW_GUEST.bundle, buildPackageBundle(parsed.files));

  return { kind: 'unpacked' };
}
