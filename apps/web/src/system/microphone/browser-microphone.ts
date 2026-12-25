import type { Microphone, MicrophonePermission, MicrophoneStream } from './types.ts';

export const browserMicrophone: Microphone = {
  hasMediaDevices: () => 'mediaDevices' in globalThis.navigator,
  queryPermission: queryBrowserPermission,
  openMedia: openBrowserMedia,
};

async function queryBrowserPermission(): Promise<MicrophonePermission | null> {
  if (!('permissions' in globalThis.navigator)) {
    return null;
  }

  try {
    return await globalThis.navigator.permissions.query({ name: 'microphone' });
  } catch {
    // Some browsers refuse a query for the microphone permission with a TypeError.
    return null;
  }
}

function openBrowserMedia(constraints: MediaStreamConstraints): Promise<MicrophoneStream> {
  return globalThis.navigator.mediaDevices.getUserMedia(constraints);
}
