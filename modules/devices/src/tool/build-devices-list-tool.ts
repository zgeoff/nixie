import type { JSONObject, Log } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import { ownerMessageCodec } from '@heynixie/tasks/inbox';
import { conversationTaskID } from '@heynixie/tasks/task';
import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { pickDeviceSurface } from '@heynixie/wire/render';
import { z } from 'zod';
import { readDeviceWake } from '../device/read-device-wake';
import { readDevices } from '../device/read-devices';
import { readLayout } from '../layout/read-layout';
import { readScreenState } from '../screen/read-screen-state';
import type { Device, LayoutView, ScreenState } from '../types';
import { deviceDeclaration } from './device-declaration';
import type { DeviceToolOptions } from './device-tool-options';

const listInput = z.strictObject({});
const listOutput = z.strictObject({ devices: z.array(z.looseObject({})).exactOptional() });

export function buildDevicesListTool(options: DeviceToolOptions): ToolDefinition {
  return defineTool({
    name: 'device.list',
    description:
      "Lists {{ owner.name }}'s devices, and returns each with its shortID, which every " +
      'other device tool takes, and its name. Use it before any other device tool, to pick ' +
      'a screen and see its state. deviceKind is client for a browser or app ' +
      '{{ owner.name }} signs in on, and screen for a display enrolled with a code. onCall ' +
      'is true for the device that carries a live call. In the conversation, sentLastMessage ' +
      'marks the client that sent the last message from {{ owner.name }}, when known. ' +
      'Each also shows whether its screen ' +
      'and camera are on, whether it is online, since when it has been offline, which ' +
      'changes wake you, its size in pixels and what it shows now. The size and what it ' +
      'shows are null while it is offline. layout is the grid it holds, online or not, with ' +
      "each region's name, kind, end time and content ID, and a blank region has no kind.",
    input: listInput,
    output: listOutput,
    declaration: { ...deviceDeclaration, effects: ['read'], results: { devices: 'owner_data' } },
    execution: 'direct',
    run: async (_call, context) => {
      const devices = await readDevices(options.log.writer.db);
      const callSession = await options.readCallSession();

      const sender =
        context.run.thread === conversationTaskID
          ? await readLastSender(options.log, context.callSequence)
          : null;

      const client = devices.find(
        (device) => device.deviceKind === 'client' && device.identityID === sender,
      );

      const listed = await Promise.all(
        devices.map((device) => readListedDevice(options, device, callSession, client)),
      );

      return { status: 'ok', result: { devices: listed } };
    },
  });
}

async function readLastSender(log: Log, beforeSequence: number): Promise<string | null> {
  const [latest] = await readRecords(log, {
    thread: conversationTaskID,
    kinds: [ownerMessageCodec.kind],
    afterSequence: 0,
    beforeSequence,
    order: 'newest',
    limit: 1,
  });

  if (latest?.record.erasable.status !== 'readable') {
    return null;
  }

  return ownerMessageCodec.tryDecodePartial(latest.record.payload)?.identityID ?? null;
}

async function readListedDevice(
  options: DeviceToolOptions,
  device: Device,
  callSession: string | null,
  sender: Device | undefined,
): Promise<JSONObject> {
  const isOnline = options.streams.isOnline(device.deviceID);
  const pixels = options.streams.readPixels(device.deviceID);
  const nowMs = options.clock.now();
  const state = isOnline ? await readScreenState(options.log, device, nowMs) : null;

  const layout = await readLayout(options.log, device.deviceID, nowMs);
  const wake = await readDeviceWake(options.log, device.deviceID);

  const offlineSinceMs = options.streams.readOfflineSinceMs(device.deviceID);

  return {
    shortID: device.deviceID,
    name: device.name,
    deviceKind: device.deviceKind,
    onCall: callSession !== null && callSession === device.identityID,
    ...(sender === undefined ? {} : { sentLastMessage: sender.deviceID === device.deviceID }),
    screen: device.capabilities.screen ? 'on' : 'off',
    camera: device.capabilities.camera ? 'on' : 'off',
    online: isOnline,
    ...(offlineSinceMs === null ? {} : { offlineSinceMs }),
    wake: [...wake],
    pixels:
      pixels === null
        ? null
        : { width: pixels.width, height: pixels.height, pixelRatio: pixels.pixelRatio },
    showing: state === null ? null : toShowing(state, layout),
    layout: toListedLayout(layout),
  };
}

// What the screen draws, in the order the device draws it: a show, the layout while a region shows
// content or has a background, then the idle scene.
function toShowing(state: ScreenState, layout: LayoutView | null): JSONObject {
  if (state.kind === 'idle') {
    const surface = pickDeviceSurface(state, layout);

    return { kind: surface.kind === 'layout' ? 'layout' : 'idle' };
  }

  return state.content.kind === 'image'
    ? { kind: 'image', image: state.content.image, until: state.until }
    : { kind: 'markdown', until: state.until };
}

// The saved layout without any content: each region's kind, end and ID, and the packages and fetch
// URLs of a page, never its text or markup.
function toListedLayout(layout: LayoutView | null): JSONObject | null {
  if (layout === null) {
    return null;
  }

  return {
    layout: layout.layoutID,
    columns: [...layout.columns],
    rows: [...layout.rows],
    regions: layout.regions.map((region) => {
      const untilMs = region.shown?.untilMs ?? null;
      const content = region.shown?.content;

      return {
        name: region.name,
        column: region.column,
        row: region.row,
        columnSpan: region.columnSpan,
        rowSpan: region.rowSpan,
        background: region.background,
        kind: region.shown?.content.kind ?? null,
        until: untilMs === null ? null : new Date(untilMs).toISOString(),
        shown: region.shown?.shownID ?? null,
        ...(content?.kind === 'html' && content.packages !== undefined
          ? { packages: [...content.packages] }
          : {}),
        ...(content?.kind === 'html' && content.fetches !== undefined
          ? { fetches: content.fetches.map((fetch) => fetch.url) }
          : {}),
      };
    }),
  };
}
