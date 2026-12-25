import type { FrameAnswer } from '@heynixie/http-surface';
import {
  DRAWN_FILE_POLICY,
  DRAWN_PAGE_POLICY,
  DRAW_GUEST,
  SCREEN_FILES_PATH,
  drawReply,
} from '@heynixie/screen-page';
import type { DrawRequest, Drawing, DrawnPageError } from '@heynixie/screen-page';
import { MIB } from '../constants.ts';
import type { PageData } from '../data/create-page-data.ts';
import { buildDrawingDocument } from './build-drawing-document.ts';
import { runGuest } from './run-guest.ts';
import type { DrawingParts, SceneToDraw } from './types.ts';

export type DrawnScene =
  | {
      readonly kind: 'drawn';
      readonly png: Uint8Array<ArrayBuffer>;

      // what its pages reported while they were drawn
      readonly errors: readonly DrawnPageError[];
    }
  | { readonly kind: 'none'; readonly reason: string };

const MAX_BYTES = 64 * MIB;

// Takes a picture of a scene with the live screen's own components and what nixie fetched already.
// Nothing in it makes a request.
export async function drawScene(
  drawing: DrawingParts | null,
  data: Pick<PageData, 'read'>,
  toDraw: SceneToDraw,
  signal: AbortSignal,
): Promise<DrawnScene> {
  const page = drawing === null ? null : await drawing.readPage();

  if (drawing === null || page === null) {
    return { kind: 'none', reason: 'This nixie has no renderer, so it can draw no picture.' };
  }

  const shown = {
    scene: toDraw.scene,
    theme: toDraw.size.theme,
    data: collectData(data, toDraw.scene),
  };

  const files = [
    toOwnFile('/index.html', 'text/html', buildDrawingDocument(shown)),
    toOwnFile('/drawing.js', 'text/javascript', page.script),
    toOwnFile('/drawing.css', 'text/css', page.styles),
    ...toDraw.files.map((file) => toShownFile(`${SCREEN_FILES_PATH}${file.path}`, file.answer)),
  ];

  if (files.reduce((sum, file) => sum + file.bytes.byteLength, 0) > MAX_BYTES) {
    return { kind: 'none', reason: 'Its pages and packages are too large to draw together.' };
  }

  const request: DrawRequest = {
    width: toDraw.size.width,
    height: toDraw.size.height,
    pixelRatio: toDraw.size.pixelRatio,
    zone: toDraw.size.zone,
    files: files.map((file, index) => ({
      address: file.address,
      file: String(index),
      mediaType: file.mediaType,
      policy: file.policy,
    })),
  };

  const run = await runGuest(
    drawing,
    {
      command: 'draw',
      files: [
        { path: DRAW_GUEST.request, content: toBytes(JSON.stringify(request)) },
        ...files.map((file, index) => ({
          path: `${DRAW_GUEST.folder}/${String(index)}`,
          content: file.bytes,
        })),
      ],
      reply: drawReply,
      pickOutput: (reply) => (reply.kind === 'drawn' ? DRAW_GUEST.picture : null),
    },
    signal,
  );

  if (run.kind === 'failed') {
    return { kind: 'none', reason: 'The renderer did not finish. Try the preview again.' };
  }

  if (run.reply.kind === 'failed') {
    return { kind: 'none', reason: run.reply.reason };
  }

  return run.output !== null && isPNG(run.output)
    ? { kind: 'drawn', png: run.output, errors: run.reply.errors }
    : { kind: 'none', reason: 'The renderer gave no picture. Try the preview again.' };
}

function collectData(data: Pick<PageData, 'read'>, scene: SceneToDraw['scene']): Drawing['data'] {
  const pages = (scene.layout?.regions ?? []).flatMap((region) => region.page ?? []);

  return pages.flatMap((page) =>
    page.sources.flatMap((url) => {
      const reply = data.read(page.shownID, url);

      return reply?.kind === 'whole'
        ? [
            {
              shownID: page.shownID,
              url,
              status: reply.status,
              type: reply.type,
              body: reply.body,
              fetchedAt: new Date(reply.fetchedAtMs).toISOString(),
            },
          ]
        : [];
    }),
  );
}

interface SentFile {
  readonly address: string;
  readonly mediaType: string;
  readonly policy: string | null;
  readonly bytes: Uint8Array<ArrayBuffer>;
}

function toOwnFile(address: string, mediaType: string, text: string): SentFile {
  return { address, mediaType, policy: null, bytes: toBytes(text) };
}

function toBytes(body: string | Uint8Array): Uint8Array<ArrayBuffer> {
  return typeof body === 'string' ? new TextEncoder().encode(body) : new Uint8Array(body);
}

// A file that the screen shows. Only the page of a widget may do anything when a frame opens it.
function toShownFile(address: string, answer: FrameAnswer): SentFile {
  return {
    address,
    mediaType: answer.mediaType,
    policy: answer.policy === undefined ? DRAWN_FILE_POLICY : DRAWN_PAGE_POLICY,
    bytes: toBytes(answer.body),
  };
}

const PNG_START = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function isPNG(bytes: Uint8Array): boolean {
  return PNG_START.every((byte, index) => bytes[index] === byte);
}
