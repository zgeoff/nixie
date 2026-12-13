import { imageLimits } from '@heynixie/contract';
import type { ToolImage } from '@heynixie/tools/definition';
import { pickDeviceSurface } from '@heynixie/wire/render';
import { collectShownIDs } from '../layout/collect-shown-ids';
import { readLayout } from '../layout/read-layout';
import { readScreenState } from '../screen/read-screen-state';
import type { PageError } from '../stream/create-page-errors';
import { probePageMessageForgotten } from '../stream/probe-page-message-forgotten';
import type { DevicePreviewOptions, DeviceToolOptions } from '../tool/device-tool-options';
import type { Device, LayoutView, ScreenPixels } from '../types';
import { buildFetchReplies } from './build-fetch-replies';
import { buildPreviewPage } from './build-preview-page';
import { collectPagePackages } from './collect-page-packages';
import { collectSurfaceImages } from './collect-surface-images';
import { readPreviewImages } from './read-preview-images';
import { readPreviewPackages } from './read-preview-packages';

interface PreviewPicture extends ToolImage {
  readonly sources: readonly number[];
  readonly imageUUIDs: readonly string[];
  readonly hasPhoto: boolean;
}

export interface DevicePreview {
  // null while the device is offline, which holds no size
  readonly pixels: ScreenPixels | null;
  readonly errors: readonly PageError[];

  // null when the preview has no picture, whatever the reason
  readonly picture: PreviewPicture | null;
}

// What the device's screen looks like now, and the errors its regions reported. The picture comes
// from the render sandbox, which draws the layout at the device's size, and a render that cannot
// run or fails leaves it null.
export async function runDevicePreview(
  options: DeviceToolOptions,
  device: Device,
): Promise<DevicePreview> {
  const nowMs = options.clock.now();

  const layout = await readLayout(options.log, device.deviceID, nowMs);

  const pixels = options.streams.readPixels(device.deviceID);
  const errors = options.streams.errors.read(device.deviceID, collectShownIDs(layout));

  if (options.preview === undefined || pixels === null) {
    return { pixels, errors, picture: null };
  }

  return {
    pixels,
    errors,
    picture: await drawPicture(options, options.preview, device, { layout, pixels, nowMs }),
  };
}

interface PictureInputs {
  readonly layout: LayoutView | null;
  readonly pixels: ScreenPixels;
  readonly nowMs: number;
}

async function drawPicture(
  options: DeviceToolOptions,
  preview: DevicePreviewOptions,
  device: Device,
  inputs: PictureInputs,
): Promise<PreviewPicture | null> {
  const state = await readScreenState(options.log, device, inputs.nowMs);

  const surface = pickDeviceSurface(state, inputs.layout);

  const images = await readPreviewImages(options.log, collectSurfaceImages(surface));

  const messages = options.streams.messages.readRetained(
    device.deviceID,
    collectShownIDs(inputs.layout),
  );

  const forgotten = await Promise.all(
    messages.map((message) => probePageMessageForgotten(options.log, message)),
  );

  const retainedMessages = messages.filter((_message, index) => forgotten[index] === false);

  const retained = new Map(retainedMessages.map((message) => [message.region, message.data]));

  const packages = await readPreviewPackages(options.log, collectPagePackages(inputs.layout));

  const fetchReplies = buildFetchReplies(
    options.streams.fetches.readAll(device.deviceID, collectShownIDs(inputs.layout)),
  );

  const outcome = await preview.draw({
    width: inputs.pixels.width,
    height: inputs.pixels.height,
    pixelRatio: inputs.pixels.pixelRatio,
    files: buildPreviewPage({
      assets: preview.assets,
      surface,
      images: images.files,
      retained,
      packages,
      fetchReplies,
      nowMs: inputs.nowMs,
      timeZone: inputs.pixels.timeZone ?? preview.timeZone,
      theme: inputs.pixels.theme ?? 'light',
    }),
  });

  if (outcome.kind === 'failed') {
    return null;
  }

  // The picture keeps the device's exact size. One past the byte limit that the model takes has no
  // room, so the preview has no picture.
  if (outcome.png.byteLength > imageLimits.bytes) {
    return null;
  }

  const sources = images.sources;

  if (surface.kind === 'layout') {
    for (const region of surface.layout.regions) {
      if (region.shown !== null) {
        sources.push(region.shown.sequence);

        if (region.shown.callSequence !== null && region.shown.callSequence !== undefined) {
          sources.push(region.shown.callSequence);
        }
      }
    }

    for (const message of retainedMessages) {
      if (message.callSequence !== undefined) {
        sources.push(message.callSequence);
      }
    }
  } else if (surface.blocks.length > 0) {
    const sequence = state.kind === 'show' ? device.shownSequence : device.idleSequence;

    if (sequence !== null) {
      sources.push(sequence);
    }
  }

  return {
    mediaType: 'image/png',
    bytes: outcome.png,
    sources,
    hasPhoto: images.hasPhoto,
    imageUUIDs: images.uuids,
  };
}
