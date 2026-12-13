import { buildStoredImage, convertToPng } from '@heynixie/connectors/image';
import { defineTool, wholeNumber } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { readDeviceByShortID } from '../device/read-device-by-short-id';
import { runDevicePreview } from '../preview/run-device-preview';
import { writeDeviceCopy } from '../record/write-device-copy';
import { deviceInput } from './device-input';
import type { DeviceToolOptions } from './device-tool-options';
import { noteDeclaration } from './note-declaration';
import { refuseDevice } from './refuse-device';

const errorsSchema = z
  .array(z.strictObject({ region: z.string(), at: z.string(), message: z.string() }))
  .exactOptional();

const outputSchema = z.strictObject({
  device: z.string().exactOptional(),
  width: wholeNumber().nullable().exactOptional(),
  height: wholeNumber().nullable().exactOptional(),
  pixelRatio: z.number().nullable().exactOptional(),
  errors: errorsSchema,
  picture: z.enum(['shown', 'unavailable']).exactOptional(),
  image: z.string().exactOptional(),
  refused: z.string().exactOptional().describe('the code of the refusal'),
  message: z.string().exactOptional(),
});

export function buildDevicePreviewTool(options: DeviceToolOptions): ToolDefinition {
  return defineTool({
    name: 'device.preview',
    description:
      "Shows a picture of what a device's screen shows, with its size in pixels and the last " +
      "20 errors that each region's content reported, such as a page's script error or a " +
      'refused fetch. Use it after device.region or device.layout to check your work. The ' +
      "picture is a render of the same screen at the device's size, made apart from the " +
      'device, so fonts can differ and it proves nothing about the device itself. picture ' +
      'is unavailable when the device is offline or the render fails, and an offline device ' +
      'still returns its errors. It refuses a device whose screen is off. Set save to true ' +
      'to keep a rendered picture and get its image ID for file.send.',
    input: z.strictObject({
      device: deviceInput,
      save: z
        .boolean()
        .exactOptional()
        .describe('Set true to store the picture in the gallery. Leave it out to preview only.'),
    }),
    output: outputSchema,
    declaration: {
      ...noteDeclaration,
      results: {
        device: 'owner_data',
        width: 'owner_data',
        height: 'owner_data',
        pixelRatio: 'owner_data',
        errors: 'untrusted',
        picture: 'untrusted',
        image: 'owner_data',
        refused: 'owner_data',
        message: 'owner_data',
      },
    },
    execution: 'direct',
    run: async (call, context) => {
      const input = call.input;

      const device = await readDeviceByShortID(options.log.writer.db, input.device);

      if (device === null) {
        return { status: 'ok', ...refuseDevice('UNKNOWN_DEVICE') };
      }

      if (!device.capabilities.screen) {
        return { status: 'ok', ...refuseDevice('SCREEN_OFF') };
      }

      if (input.save === true && options.preview?.canSaveImages === false) {
        return { status: 'ok', ...refuseDevice('IMAGES_OFF', 'Turn on images to save a preview.') };
      }

      const preview = await runDevicePreview(options, device);

      const rendered = preview.picture;

      const png =
        input.save === true && rendered !== null
          ? await convertToPng(rendered.bytes, { longEdge: null })
          : null;

      if (png?.kind === 'unreadable') {
        return {
          status: 'ok',
          ...refuseDevice('SAVE_FAILED', 'The preview could not be stored as a PNG.'),
        };
      }

      const stored =
        png === null
          ? null
          : buildStoredImage(options.clock, context.run, {
              png,
              source: rendered?.hasPhoto === true ? 'photo' : 'file',
              sourceSequence: null,
            });

      const image =
        rendered === null ? null : { mediaType: rendered.mediaType, bytes: rendered.bytes };

      const picture =
        image !== null && (context.run.session?.reserveImages?.([image]) ?? true) ? image : null;

      return {
        status: 'ok',
        result: {
          device: device.deviceID,
          width: preview.pixels?.width ?? null,
          height: preview.pixels?.height ?? null,
          pixelRatio: preview.pixels?.pixelRatio ?? null,
          errors: preview.errors.map((error) => ({
            region: error.region,
            at: new Date(error.atMs).toISOString(),
            message: error.message,
          })),
          picture: picture === null ? 'unavailable' : 'shown',
          ...(stored === null ? {} : { image: stored.image }),
        },
        images: picture === null ? [] : [picture],
        ...(stored === null || rendered === null
          ? {}
          : {
              ...stored.storage,
              writeBeside: async (tx, result) => {
                await writeDeviceCopy(tx, options.log, result, rendered);

                await stored.storage.writeBeside(tx, result);
              },
            }),
      };
    },
  });
}
