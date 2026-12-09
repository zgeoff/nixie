import { createShortID } from '@heynixie/db/database';
import { ToolResultRefusedError, defineTool, forbidKeys } from '@heynixie/tools/definition';
import type {
  ConnectorFailure,
  ToolDefinition,
  ToolOutcome,
  ToolRun,
} from '@heynixie/tools/definition';
import { z } from 'zod';
import type { DrawReply, ImageProvider } from '../types';
import { getPageSession } from '../utils/get-page-session';
import { probeSessionEnded } from '../web/probe-session-ended';
import { buildImageOutput } from './build-image-output';
import { buildListedRefusal } from './build-listed-refusal';
import { collectImageProfiles } from './collect-image-profiles';
import { convertToPng } from './convert-to-png';
import { drawArguments } from './draw-arguments';
import { imageIDInput } from './image-id-input';
import { imageLimits } from './image-limits';
import { formatImageSize, imageSizes } from './image-size';
import type { ImageSize } from './image-size';
import type { ImagesConfig } from './images-config-schema';
import { noteDeclaration } from './note-declaration';
import { padPng } from './pad-png';
import { pickImageProfile } from './pick-image-profile';
import type { PickedProfile } from './pick-image-profile';
import { pickRoomLeft } from './pick-room-left';
import { readDrawSources } from './read-draw-sources';
import type { DrawSources } from './read-draw-sources';
import { readPhotoImageIDs } from './read-photo-image-ids';
import { refuseImage } from './refuse-image';
import { showImage } from './show-image';
import type { ImageToolOptions } from './types';
import { writeImageRow } from './write-image-row';

const nestedItemSchema = z.strictObject({
  prompt: z
    .string()
    .min(1)
    .max(imageLimits.maxPromptLength)
    .describe(
      'What to draw, such as "a lighthouse at dusk in watercolour". With from, the one change ' +
        'to make, such as "make the sky stormy".',
    ),
  size: z
    .enum([...imageSizes])
    .exactOptional()
    .describe(
      "The new picture's size in pixels. Leave it out for 1024x1024, and always with from, " +
        "because an edit takes the size nearest its source's, and pads the source to fit.",
    ),
  from: imageIDInput
    .exactOptional()
    .describe(
      'The ID of the stored image to edit, such as k3v9q2m7xa, from any conversation. Leave ' +
        'it out to draw a new picture.',
    ),
  profile: z
    .string()
    .min(1)
    .exactOptional()
    .describe(
      "The profile to draw with, from the profiles at the end of the tool's description. Leave " +
        'it out for the default profile.',
    ),
  references: z
    .array(z.string().min(1))
    .max(imageLimits.maxReferences)
    .exactOptional()
    .describe(
      'Up to 4 image IDs the provider sees beside the prompt, so a person or a thing looks the ' +
        'same across pictures. Leave it out for none.',
    ),
});

const drawInput = forbidKeys(nestedItemSchema, ['from', 'size']);

const drawOutput = buildImageOutput([
  'image',
  'from',
  'profile',
  'model',
  'size',
  'isShown',
  'roomLeft',
  'prompt',
  'refused',
  'profiles',
]);

export function buildImageDrawTool(options: ImageToolOptions): ToolDefinition {
  return defineTool({
    name: 'image.draw',
    description: formatDrawDescription(options.images),
    input: drawInput,
    output: drawOutput.output,
    declaration: { ...noteDeclaration, effects: ['fetch'], results: drawOutput.results },
    execution: 'direct',

    // The endpoint retries a rate limit, or a failure the provider never billed, within one
    // budget. A draw outlasts that budget, so it keeps its own timeout and ignores the signal.
    reachesProvider: true,
    paid: {
      priceMicros: async (input) => {
        const sources = await readDrawSources(options, drawArguments.parse(input));

        return sources.kind === 'ready' ? sources.priceMicros : 1;
      },
      check: async (input, context) => {
        const sources = await readDrawSources(options, drawArguments.parse(input));

        const refusal =
          sources.kind === 'refused'
            ? sources.refusal
            : holdRoomOrRefuse(context.run, context.callID);

        return refusal === null ? null : buildListedRefusal(options.images, refusal);
      },
      release: (context) => {
        context.run.session?.releaseImageRoom?.(context.callID);
      },
    },
    prepare: (input) => prepareDraw(options, input),
    run: async (call, context) => {
      try {
        const sources = await readDrawSources(options, {
          ...call.input,
          references: call.input.references ?? [],
        });

        return sources.kind === 'refused'
          ? { status: 'ok', ...buildListedRefusal(options.images, sources.refusal) }
          : await runDraw(options, sources, { run: context.run, callID: call.callID });
      } finally {
        context.run.session?.releaseImageRoom?.(call.callID);
      }
    },
  });
}

const drawDescription =
  'Draws a new picture from a prompt, or edits a stored image one change at a time, and ' +
  'returns the new image with its ID. The picture comes back to you alone. Use it when ' +
  '{{ owner.name }} asks for a picture, or a change to one. To edit, name the image in from, because each edit starts from the stored ' +
  "picture and never from your memory of it. To bring in a photo or a code run's picture " +
  'first, use image.import, and to show a picture in the chat, use file.send. ' +
  '{{ owner.nameAtSentenceStart }} sees a picture in the chat only when you send it. When a provider refuses a prompt or a draw fails, the result lists the profiles, ' +
  'and you decide whether to try another. A draw from a photo of {{ owner.name }} sends it to ' +
  'the provider.';

function formatDrawDescription(images: ImagesConfig): string {
  const lines = collectImageProfiles(images).map((entry) => `${entry.profile}: ${entry.model}`);

  return `${drawDescription}\n\nProfiles, each with its model (${images.default} is the default):\n${lines.join('\n')}`;
}

// Takes the room for the picture now, so a draw beside this one cannot pass on the same room. The
// hold lasts until the call reserves its picture or ends.
function holdRoomOrRefuse(run: ToolRun, callID: string) {
  if (run.session?.holdImageRoom?.(callID) === true) {
    return null;
  }

  return refuseImage(
    'IMAGE_CAPS_FULL',
    'This session holds as many images as it can take, so nothing was drawn or charged. The next ' +
      'turn opens a rebuilt session, where earlier pictures show as markers and image.read ' +
      'brings any one back.',
    { rest: { roomLeft: 0 } },
  );
}

// A draw that names a photo is a send to the provider, and a rule can allow it.
async function prepareDraw(options: ImageToolOptions, input: unknown) {
  const args = drawArguments.safeParse(input);

  if (!args.success) {
    return { destinations: [] };
  }

  const picked = pickImageProfile(options, args.data.profile);
  const named = args.data.from === undefined ? [] : [args.data.from];

  const hasPhoto = await probeHasPhoto(options, [...named, ...args.data.references]);

  if (picked === null || !hasPhoto) {
    return { destinations: [] };
  }

  return { destinations: [picked.profile.provider], effects: ['fetch', 'send'] as const };
}

async function probeHasPhoto(options: ImageToolOptions, ids: readonly string[]): Promise<boolean> {
  const photos = await readPhotoImageIDs(options.log, ids);

  return photos.length > 0;
}

interface DrawCall {
  readonly run: ToolRun;
  readonly callID: string;
}

async function runDraw(
  options: ImageToolOptions,
  sources: Extract<DrawSources, { kind: 'ready' }>,
  call: DrawCall,
): Promise<ToolOutcome> {
  const source = await readDrawSource(sources);

  const signal = AbortSignal.timeout(options.drawTimeoutMs ?? imageLimits.drawTimeoutMs);

  const references = sources.references.map((reference) => ({
    mediaType: 'image/png',
    bytes: reference.bytes,
  }));

  const sourceFields = source === null ? {} : { source };

  const reply = await callProvider(sources.picked, signal, {
    model: sources.picked.profile.model,
    prompt: sources.args.prompt,
    size: sources.size,
    ...sourceFields,
    references,
    signal,
  });

  if (reply.kind !== 'image') {
    const failed = failReply(reply);

    return buildDrawFailure(failed.failure, failed.isBilled);
  }

  return writeDraw(options, sources, { ...call, reply });
}

async function readDrawSource(sources: Extract<DrawSources, { kind: 'ready' }>) {
  if (sources.source === null) {
    return null;
  }

  const padded = sources.isSizeNative
    ? null
    : await padPng(sources.source.bytes, parseDimensions(sources.size));

  const bytes = padded ?? sources.source.bytes;

  return { mediaType: 'image/png', bytes };
}

function parseDimensions(size: ImageSize) {
  const [width = 0, height = 0] = size.split('x').map(Number);

  return { width, height };
}

type CalledReply = DrawReply | { readonly kind: 'timeout' } | { readonly kind: 'threw' };

async function callProvider(
  picked: PickedProfile,
  signal: AbortSignal,
  request: Parameters<ImageProvider['draw']>[0],
): Promise<CalledReply> {
  try {
    return await picked.provider.draw(request);
  } catch {
    // the error's text can quote the request, so it is never kept
    return signal.aborted ? { kind: 'timeout' } : { kind: 'threw' };
  }
}

// What a provider's reply that holds no image means for the call. The provider's own words reach
// the model only as the failure's detail, and a charge the provider billed stands.
function failReply(reply: Exclude<CalledReply, { kind: 'image' }>): {
  readonly failure: ConnectorFailure;
  readonly isBilled: boolean;
} {
  if (reply.kind === 'refused') {
    return {
      failure: { code: 'refused', detail: reply.message },
      isBilled: reply.isBilled,
    };
  }

  if (reply.kind === 'rate_limited') {
    return {
      failure: {
        code: 'rate_limited',
        status: 429,
        ...(reply.retryAfterMs === null ? {} : { retryAfterMs: reply.retryAfterMs }),
        detail: reply.reason,
      },
      isBilled: reply.isBilled,
    };
  }

  if (reply.kind === 'failed') {
    return { failure: { code: 'failed', detail: reply.reason }, isBilled: reply.isBilled };
  }

  // The call may have drawn the image before the time ran out, or the reply threw after it was
  // billed, so the charge stands.
  return { failure: { code: 'no_answer' }, isBilled: true };
}

function buildDrawFailure(failure: ConnectorFailure, isBilled: boolean): ToolOutcome {
  return {
    status: 'error',
    message: failure.detail ?? failure.code,
    failure,
    ...(isBilled ? { billed: true as const } : {}),
  };
}

interface StoredDraw extends DrawCall {
  readonly reply: Extract<DrawReply, { kind: 'image' }>;
}

async function writeDraw(
  options: ImageToolOptions,
  sources: Extract<DrawSources, { kind: 'ready' }>,
  drawn: StoredDraw,
): Promise<ToolOutcome> {
  if (drawn.reply.bytes.byteLength > imageLimits.maxStoredBytes) {
    return buildDrawFailure(
      { code: 'failed', detail: 'The reply is longer than the 8 MiB that nixie stores.' },
      true,
    );
  }

  const png = await convertToPng(drawn.reply.bytes, { longEdge: null });

  if (png.kind === 'unreadable') {
    return buildDrawFailure(
      { code: 'failed', detail: `The reply is no picture that decodes: ${png.reason}` },
      true,
    );
  }

  const image = createShortID();
  const uuid = crypto.randomUUID();

  // the hold gives its room back in the step that reserves the picture, so the picture takes it
  const shown = await showImage(drawn.run, png.bytes, options.imageLongEdge, drawn.callID);

  const size = formatImageSize(png);
  const roomLeft = pickRoomLeft(drawn.run.session?.readImageRoom?.());
  const from = sources.sourceRow?.image_id ?? null;

  const result = {
    image,
    from,
    profile: sources.picked.key,
    model: sources.picked.profile.model,
    size,
    isShown: shown.image !== null,
    roomLeft,
  };

  return {
    status: 'ok',
    result,
    record: {
      ...result,
      prompt: sources.args.prompt,
      references: sources.references.map((reference) => reference.row.image_id),
    },
    images: shown.image === null ? [] : [shown.image],
    attachments: [png.bytes],
    hidden: {
      costUSD: sources.priceMicros / 1_000_000,
      model: sources.picked.profile.model,
      uuids: { [image]: uuid },
    },
    writeBeside: async (tx, resultSequence) => {
      const hasEnded = await probeSessionEnded(tx, getPageSession(drawn.run));

      if (hasEnded) {
        throw new ToolResultRefusedError(
          'the session ended while the image was drawn, so the call keeps no image',
        );
      }

      await writeImageRow(tx, {
        image_id: image,
        uuid,
        sequence: resultSequence,
        position: 0,
        parent_id: from,
        source: 'draw',
        source_seq: null,
        is_pinned: 0,
        profile: sources.picked.key,
        model: sources.picked.profile.model,
        media_type: 'image/png',
        size,
        byte_count: png.bytes.byteLength,
        created_at: options.clock.now(),
      });
    },
  };
}
