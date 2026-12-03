import { layoutLimits, regionBackgroundNames } from '@heynixie/contract';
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

const layoutInput = {
  type: 'object',
  properties: {
    device: deviceInput,
    columns: {
      type: 'array',
      items: { type: 'string' },
      description: `The width of each column, 1 to ${String(layoutLimits.columns)} columns, each a share from 1fr to 12fr, such as ["1fr", "2fr"]. Needed unless clear is true.`,
    },
    rows: {
      type: 'array',
      items: { type: 'string' },
      description: `The height of each row, 1 to ${String(layoutLimits.rows)} rows, in the same form as columns, such as ["1fr", "1fr"]. Needed unless clear is true.`,
    },
    regions: {
      type: 'array',
      items: {
        type: 'object',
        description: 'One named region of the grid.',
        properties: {
          name: {
            type: 'string',
            description:
              'The name of the region, 1 to 32 characters of a-z, 0-9 and hyphens, such as ' +
              'bin-day. A region that keeps its name keeps its content.',
          },
          column: { type: 'integer', description: 'The first column it covers, from 1.' },
          row: { type: 'integer', description: 'The first row it covers, from 1.' },
          columnSpan: {
            type: 'integer',
            description: 'How many columns it covers, such as 2. Leave it out for 1.',
          },
          rowSpan: {
            type: 'integer',
            description: 'How many rows it covers, such as 2. Leave it out for 1.',
          },
          background: {
            type: 'string',
            description: `The colour behind its content: ${regionBackgroundNames.join(', ')}, or #rrggbb, such as #1a2b3c. Leave it out for none.`,
          },
        },
        required: ['name', 'column', 'row'],
        additionalProperties: false,
      },
      description: `Up to ${String(layoutLimits.regions)} regions, inside the grid and with none overlapping. Leave it out for a grid with no regions.`,
    },
    clear: {
      type: 'boolean',
      description:
        'true to remove the layout, with no columns, rows or regions. Leave it out to set one.',
    },
  },
  required: ['device'],
  additionalProperties: false,
};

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

const layoutOutput = {
  type: 'object',
  properties: {
    device: { type: 'string' },
    regions: { type: 'array', items: { type: 'string' } },
    refused: { type: 'string', description: 'the code of the refusal' },
    message: { type: 'string' },
  },
  additionalProperties: false,
};

export function buildDeviceLayoutTool(options: DeviceToolOptions): ToolDefinition {
  return {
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
      const parsed = layoutArguments.safeParse(call.input);

      if (!parsed.success) {
        return { status: 'error', message: z.prettifyError(parsed.error) };
      }

      const input = parsed.data;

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
  };
}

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
