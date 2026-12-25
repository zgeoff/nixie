import type { Driver } from '@wringer/core';
import { addPageScript } from '../page/add-page-script.ts';

const microphoneStub = `(() => {
  if (navigator.mediaDevices === undefined) return;
  navigator.mediaDevices.getUserMedia = async () =>
    new AudioContext().createMediaStreamDestination().stream;
})()`;

// Gives the driver's browser a microphone that hears a quiet room, and that you always allow. The
// words of a call come from the stand-in for the speech service, as a check scripts them.
export function addStandInMicrophone<Name extends string, Client, ConfigInput>(
  driver: Driver<Name, Client, ConfigInput>,
): Driver<Name, Client, ConfigInput> {
  return addPageScript(driver, microphoneStub);
}
