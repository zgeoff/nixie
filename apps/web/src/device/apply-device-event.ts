import type { DeviceEvent } from '@heynixie/contract';
import type { DeviceEvents, PageDelivery } from './types';

// the most refresh notices the device keeps, which a page that hears them all has read
const noticeLimit = 100;
const messageLimit = 200;

export function applyDeviceEvent(current: DeviceEvents, event: DeviceEvent): DeviceEvents {
  if (event.kind === 'layout') {
    return {
      ...current,
      layout: event.layout,
      messages: keepShownMessages(current, event.layout),
      notices: current.notices.filter(
        (notice) =>
          event.layout?.regions.some(
            (region) => region.name === notice.region && region.shown === notice.shown,
          ) === true,
      ),
    };
  }

  if (event.kind === 'message') {
    const id = current.lastMessageID + 1;

    return {
      ...current,
      lastMessageID: id,
      messages: [...current.messages, { ...event, id }].slice(-messageLimit),
    };
  }

  if (event.kind === 'data') {
    const id = current.lastNoticeID + 1;

    return {
      ...current,
      lastNoticeID: id,
      notices: [...current.notices, { ...event, id }].slice(-noticeLimit),
    };
  }

  return { ...current, event };
}

// A region that shows other content has lost the page's state, which the server dropped, so no
// message of that page may reach a frame that the same content gets later, such as the page that
// a temporary replacement gave back.
function keepShownMessages(
  current: DeviceEvents,
  layout: DeviceEvents['layout'],
): readonly PageDelivery[] {
  return current.messages.filter(
    (message) =>
      layout?.regions.some(
        (region) => region.name === message.region && region.shown === message.shown,
      ) === true,
  );
}
