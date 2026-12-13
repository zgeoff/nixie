import type { APIContext } from '@heynixie/api';
import { readImageRow } from '@heynixie/connectors/image';
import { readErasureFinishedSequence } from '@heynixie/log/erasure';
import { defineTool } from '@heynixie/tools/definition';
import { z } from 'zod';
import type { LogForget } from './build-log-forget-tool';

const input = z.strictObject({
  image: z.string().min(1).describe('The ID from image.draw or image.list.'),
});

const unknownDrawing =
  'Choose an image you drew with image.draw. Imported images and photos stay in the gallery.';

export function buildImageForgetTool(context: APIContext): LogForget {
  return {
    tool: defineTool({
      name: 'image.forget',
      description:
        'Permanently erases a picture you drew, including its drawing request, result and records ' +
        'that quote its name or prompt. Use it to remove a drawing you no longer want. ' +
        'It cannot erase imported files or photos. You cannot undo it.',
      input,
      output: z.strictObject({ forgotten: z.string() }),
      declaration: {
        effects: ['delete'],
        destinations: [],
        amount: null,
        content: [],
        results: { forgotten: 'owner_data' },
      },
      execution: 'queued',
      resolvePolicyFacts: async (args, toolContext) => {
        const drawing = await readDrawing(context, input.parse(args).image);

        if (drawing === null) {
          return { status: 'error', message: unknownDrawing };
        }

        return { status: 'ok', sources: toolContext.run.session?.policy?.sources ?? [], args };
      },
      run: () => Promise.resolve({ status: 'error', message: 'image.forget runs only queued' }),
    }),
    connector: {
      reconcile: { kind: 'check', tool: 'image.forget', onNotFound: 'retry' },
      run: async (attempt) => {
        const image = input.parse(attempt.arguments).image;

        const drawing = await readDrawing(context, image);

        if (drawing === null) {
          return { kind: 'refused', reason: unknownDrawing };
        }

        const handle = context.readForgets?.()?.image;

        if (handle === undefined) {
          return { kind: 'refused_retryable', reason: 'Image erasure is unavailable.' };
        }

        const begun = await handle.begin({ image: drawing.uuid }, { by: 'assistant' });

        if (begun.status === 'refused' && begun.reason !== 'already_begun') {
          return {
            kind: 'refused',
            reason:
              begun.reason === 'action_not_finished'
                ? 'A queued action still uses the image. Wait for it to finish or cancel it.'
                : unknownDrawing,
          };
        }

        await handle.finish(drawing.uuid);

        return { kind: 'success', result: { forgotten: image } };
      },
      check: async (attempt) => {
        const image = input.parse(attempt.arguments).image;

        const drawing = await readDrawing(context, image);

        if (drawing === null) {
          return { kind: 'inconclusive' };
        }

        const finished = await readErasureFinishedSequence(context.log, 'image', drawing.uuid);

        return finished === null
          ? { kind: 'not_found' }
          : { kind: 'found', result: { forgotten: image } };
      },
    },
  };
}

// Only drawings belong to this tool. The gallery can forget other images too.
async function readDrawing(context: APIContext, image: string) {
  const row = await readImageRow(context.log, image);

  return row?.source === 'draw' && row.image_id === image ? row : null;
}
