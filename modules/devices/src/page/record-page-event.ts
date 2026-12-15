import type { Clock } from '@heynixie/clock';
import type { PageData } from '@heynixie/contract';
import type { Definitions, Log, RecordInput, WriteTransaction } from '@heynixie/log/records';
import { withWriteTransaction } from '@heynixie/log/records';
import { readDeviceByShortID } from '../device/read-device-by-short-id';
import { readLayout } from '../layout/read-layout';
import { devicePageEventCodec } from '../record/device-page-event-codec';
import type { DeviceStreams } from '../stream/create-device-streams';
import type { Device } from '../types';
import { validateWidgetEvent } from '../widget/validate-widget-event';
import { probeWakeRoom } from './probe-wake-room';

export interface PageEventSink {
  readonly log: Log;
  readonly definitions: () => Definitions;
  readonly clock: Clock;
  readonly streams: Pick<DeviceStreams, 'eventLimits'>;

  // the thread of the conversation, which every page event goes to
  readonly thread: string;

  // writes the record as the conversation's inbox takes it, which wakes the model when the record
  // asks for it
  readonly writeEvent: (tx: WriteTransaction, input: RecordInput) => Promise<void>;

  // called with the reason, once for each event that a limit dropped
  readonly onDrop: (
    reason: 'region_rate' | 'unknown_region' | 'invalid_event',
    region: string,
  ) => void;
}

export interface PageEventReport {
  readonly region: string;
  readonly shown: string;
  readonly name: string;
  readonly data?: PageData;
  readonly wake: boolean;
}

// Keeps an event that a page sent. It is stale when the screen is off or the region shows other
// content, and dropped when the region sent too many; neither keeps anything. A wake past the hourly
// limit is written with no wake. Every check runs in the write's transaction.
export async function recordPageEvent(
  sink: PageEventSink,
  device: Device,
  report: PageEventReport,
): Promise<'recorded' | 'stale' | 'dropped'> {
  const outcome = await withWriteTransaction(sink.log.writer, async (tx) => {
    const inTransaction = { ...sink.log, writer: { ...sink.log.writer, db: tx } };
    const nowMs = sink.clock.now();

    const current = await readDeviceByShortID(tx, device.deviceID);

    if (current === null || !current.capabilities.screen) {
      return 'stale';
    }

    const layout = await readLayout(inTransaction, device.deviceID, nowMs);

    const region = layout?.regions.find((candidate) => candidate.name === report.region);

    if (region?.shown?.shownID !== report.shown || region.shown.content.kind !== 'html') {
      return 'stale';
    }

    if (!sink.streams.eventLimits.admit(device.deviceID, report.region, nowMs)) {
      return 'dropped';
    }

    const widget = region.shown.content.widget;

    if (
      widget !== undefined &&
      validateWidgetEvent(widget.events, report.name, report.data ?? null).length > 0
    ) {
      return 'invalid_event';
    }

    const hasRoom = report.wake
      ? await probeWakeRoom(inTransaction, device.deviceID, nowMs)
      : false;

    await sink.writeEvent(tx, {
      kind: devicePageEventCodec.kind,
      definitions: sink.definitions(),
      thread: sink.thread,
      contentSource: 'untrusted',
      payload: devicePageEventCodec.encode({
        device: device.deviceID,
        deviceName: current.name,
        region: report.region,
        shown: report.shown,
        ...(widget === undefined ? {} : { instance: widget.instance, revision: widget.revision }),
        name: report.name,
        wake: report.wake && hasRoom,
      }),
      erasable: { data: report.data ?? null },
    });

    return 'recorded';
  });

  if (outcome === 'invalid_event') {
    sink.onDrop('invalid_event', report.region);

    return 'dropped';
  }

  if (outcome === 'dropped') {
    sink.onDrop('region_rate', report.region);
  }

  return outcome;
}
