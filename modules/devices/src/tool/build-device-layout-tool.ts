import { layoutLimits, regionBackgroundNames } from '@heynixie/contract';
import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { readDeviceByShortID } from '../device/read-device-by-short-id';
import type { ParsedLayout } from '../layout/parse-layout';
import { parseLayout } from '../layout/parse-layout';
import { deviceInput } from './device-input';
import type { DeviceToolOptions } from './device-tool-options';
import { noteDeclaration } from './note-declaration';
import { pickLayoutRefusal } from './pick-layout-refusal';
import { refuseDevice } from './refuse-device';
import { writeLayout } from './write-layout';

const nestedItemSchema = z
  .strictObject({
    name: z
      .string()
      .describe(
        'The name of the region, 1 to 32 characters of a-z, 0-9 and hyphens, such as ' +
          'bin-day. A region that keeps its name keeps its content.',
      ),
    column: z.int().describe('The first column it covers, from 1.'),
    row: z.int().describe('The first row it covers, from 1.'),
    columnSpan: z
      .int()
      .exactOptional()
      .describe('How many columns it covers, such as 2. Leave it out for 1.'),
    rowSpan: z
      .int()
      .exactOptional()
      .describe('How many rows it covers, such as 2. Leave it out for 1.'),
    background: z
      .string()
      .exactOptional()
      .describe(
        `The colour behind its content: ${regionBackgroundNames.join(', ')}, or #rrggbb, such as #1a2b3c. Leave it out for none.`,
      ),
  })
  .describe('One named region of the grid.');

const regionsSchema = z
  .array(nestedItemSchema)
  .exactOptional()
  .describe(
    `Up to ${String(layoutLimits.regions)} regions, inside the grid and with none overlapping. Leave it out for a grid with no regions.`,
  );

const layoutInput = z.strictObject({
  device: deviceInput,
  columns: z
    .array(z.string())
    .exactOptional()
    .describe(
      `The width of each column, 1 to ${String(layoutLimits.columns)} columns, each a share from 1fr to 12fr, such as ["1fr", "2fr"]. Needed unless clear is true.`,
    ),
  rows: z
    .array(z.string())
    .exactOptional()
    .describe(
      `The height of each row, 1 to ${String(layoutLimits.rows)} rows, in the same form as columns, such as ["1fr", "1fr"]. Needed unless clear is true.`,
    ),
  regions: regionsSchema,
  clear: z
    .boolean()
    .exactOptional()
    .describe(
      'true to remove the layout, with no columns, rows or regions. Leave it out to set one.',
    ),
});

const layoutOutput = z.strictObject({
  device: z.string().exactOptional(),
  regions: z.array(z.string()).exactOptional(),
  refused: z.string().exactOptional().describe('the code of the refusal'),
  message: z.string().exactOptional(),
});

export function buildDeviceLayoutTool(options: DeviceToolOptions): ToolDefinition {
  return defineTool({
    name: 'device.layout',
    description:
      "Sets a device's layout, a grid of columns and rows with named regions, and returns " +
      'the region names. Use it to split a screen into parts that you fill one at a time ' +
      'with device.region, such as a clock beside a to-do list. A new layout keeps the ' +
      'content of each region whose name it keeps, and blanks the rest. The screen shows ' +
      'its idle scene until a region has content or a background, and a show from ' +
      'device.show covers the ' +
      'layout while it lasts. The layout stays until you change or clear it. It refuses a ' +
      'device that is offline or has its screen off.',
    input: layoutInput,
    output: layoutOutput,
    declaration: {
      ...noteDeclaration,
      results: {
        device: 'owner_data',
        regions: 'owner_data',
        refused: 'owner_data',
        message: 'owner_data',
      },
    },
    execution: 'direct',
    run: async (call, context) => {
      const input = call.input;

      const device = await readDeviceByShortID(options.log.writer.db, input.device);

      const layout = pickLayout(input);

      const refusal = pickLayoutRefusal({
        device,
        parsed: layout,
        isOnline: options.streams.isOnline(input.device),
      });

      if (refusal !== null || device === null) {
        return {
          status: 'ok',
          ...refuseDevice(refusal?.code ?? 'UNKNOWN_DEVICE', refusal?.detail),
        };
      }

      await writeLayout(options, {
        deviceID: device.deviceID,
        thread: context.run.thread,
        layout: layout?.status === 'ok' ? layout.layout : null,
      });

      return {
        status: 'ok',
        result: {
          device: device.deviceID,
          regions:
            layout?.status === 'ok' ? layout.layout.regions.map((region) => region.name) : [],
        },
      };
    },
  });
}

const regionArguments = z.object({
  name: z.string(),
  column: z.int(),
  row: z.int(),
  columnSpan: z.int().optional(),
  rowSpan: z.int().optional(),
  background: z.string().optional(),
});

const layoutArguments = z.object({
  device: z.string(),
  columns: z.array(z.string()).optional(),
  rows: z.array(z.string()).optional(),
  regions: z.array(regionArguments).optional(),
  clear: z.boolean().optional(),
});

type LayoutArguments = z.output<typeof layoutArguments>;

// The grid a call sets, or null for a call that clears the layout. A clear that also sets a grid is
// a bad layout.
function pickLayout(input: LayoutArguments): ParsedLayout | null {
  if (input.clear !== true) {
    return parseLayout(input);
  }

  const isGridSet =
    input.columns !== undefined || input.rows !== undefined || input.regions !== undefined;

  return isGridSet ? { status: 'bad', reason: 'a clear takes no columns, rows or regions' } : null;
}
