import type { AttemptContext, ReadTx } from '@heynixie/kernel';
import { SendRefusedError } from '@heynixie/kernel';
import { z } from 'zod';
import { convertToPNG } from '../pictures/convert-to-png.ts';
import { formatImageSize } from '../pictures/format-image-size.ts';
import { padPNG } from '../pictures/pad-png.ts';
import { parseImageSize } from '../pictures/parse-image-size.ts';
import type { ImagesParts, ImagesScope } from '../types.ts';
import type { DrawIntent } from './draw-intent.ts';
import { runDrawTries } from './run-draw-tries.ts';
import type { FinalReply } from './run-draw-tries.ts';

const drawnPicture = z.object({ kind: z.literal('drawn'), staged: z.string(), size: z.string() });

export type SentDraw = { readonly reportedDollars?: number } & (
  | z.infer<typeof drawnPicture>
  | {
      readonly kind: 'refused' | 'failed';
      readonly message: string;
      readonly isBilled: boolean;
    }
);

// Sends the draw to its provider and stages the picture that comes back.
export async function runDrawAttempt(
  parts: ImagesParts,
  intent: DrawIntent,
  context: AttemptContext<ImagesScope>,
): Promise<SentDraw> {
  const provider = parts.options.providers.find((candidate) => candidate.id === intent.provider);

  const keyRef = await context.read((tx) => readKeyRef(tx, intent.provider));

  // A provider that is connected again has another key, and this draw was for the one before.
  if (provider === undefined || keyRef !== intent.keyRef) {
    throw new SendRefusedError('the provider was disconnected before the draw left', {
      changed: 'nothing',
    });
  }

  const source =
    intent.source === null ? null : await readPicture(parts, intent.source.fileID, context);

  // One at a time, because each picture can hold 8 MiB.
  const references: Uint8Array<ArrayBuffer>[] = [];

  for (const reference of intent.references) {
    const picture = await readPicture(parts, reference.fileID, context);

    references.push(picture);
  }

  const isSourceReady = source === null || intent.source?.needsPadding !== true;

  const request = {
    model: intent.model,
    prompt: intent.prompt,
    size: intent.size,
    ...(intent.format === undefined ? {} : { format: intent.format }),
    source: isSourceReady ? source : await padPNG(source, parseImageSize(intent.size)),
    references,
  };

  const reply = await runDrawTries(
    () =>
      provider.draw(request, {
        network: context.network,
        secret: parts.keys.seal(intent.keyRef),
        signal: context.signal,
      }),
    parts.options.clock,
    context.signal,
  );

  if (reply.kind !== 'image') {
    return reply;
  }

  const staged = await stageDrawn(parts, reply, context);

  return reply.reportedDollars === undefined
    ? staged
    : { ...staged, reportedDollars: reply.reportedDollars };
}

async function readKeyRef(
  tx: Pick<ReadTx<ImagesScope>, 'db'>,
  provider: string,
): Promise<string | null> {
  const row = await tx.db
    .selectFrom('images_keys')
    .select('ref')
    .where('provider', '=', provider)
    .executeTakeFirst();

  return row?.ref ?? null;
}

async function readPicture(
  parts: ImagesParts,
  fileID: string,
  context: AttemptContext<ImagesScope>,
): Promise<Uint8Array<ArrayBuffer>> {
  const read = await parts.files.readOwn(context, fileID);

  if (read.kind !== 'read') {
    throw new SendRefusedError('a picture that the draw starts from is gone', {
      changed: 'nothing',
    });
  }

  return read.bytes;
}

// The provider answered with a picture, so its charge stands even when nixie can't keep it.
async function stageDrawn(
  parts: ImagesParts,
  reply: Extract<FinalReply, { kind: 'image' }>,
  context: AttemptContext<ImagesScope>,
): Promise<SentDraw> {
  const png = await convertToPNG(reply.bytes, { longEdge: Infinity });

  if (png.kind === 'unreadable') {
    return buildUnkept(png.reason);
  }

  const staged = await parts.files.stage(
    { name: 'picture.png', mediaType: 'image/png', bytes: png.bytes },
    context,
  );

  return { kind: 'drawn', staged: staged.staged, size: formatImageSize(png.size) };
}

function buildUnkept(reason: string): SentDraw {
  return {
    kind: 'failed',
    message: `The provider sent a picture that nixie can't keep: ${reason}.`,
    isBilled: true,
  };
}
