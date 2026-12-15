import type { DirectResult } from '@heynixie/tools/definition';

const messages: Readonly<Record<string, string>> = {
  UNKNOWN_DEVICE: 'No device of yours has this ID. device.list names them.',
  SCREEN_OFF: 'The screen of this device is off. Only the device itself switches it on.',
  UNKNOWN_IMAGE: 'No image has this ID.',
  IMAGE_FORGOTTEN: 'This image was forgotten, so it cannot be shown.',
  OFFLINE: 'The device has no open connection, so nothing can reach its screen now.',
  BAD_LAYOUT: 'The layout is not a grid of regions that fit.',
  NO_LAYOUT: 'The device holds no layout, so there is nothing to save. device.layout sets one.',
  UNKNOWN_REGION:
    'The device has no layout with a region of this name. device.list shows the layout.',
  UNKNOWN_PACKAGE:
    'No approved package matches. device.add_package asks for the approval of one, and the page names it as name@version.',
  TOO_BIG: 'The package holds more than 5 MiB once unpacked.',
  PACKAGE_KNOWN: 'This version of the package is already approved.',
  INTEGRITY_CHANGED:
    'The registry now lists another hash for this version than the one that was approved, so nothing was installed.',
  PACKAGE_DETAILS_GONE:
    'The package details that were recorded when this call was prepared are gone, so nothing was installed. Make the call again.',
  BAD_PACKAGE: 'The package was refused, so nothing of it was installed.',
  REGISTRY_UNAVAILABLE: 'The package registry did not answer, so nothing was installed.',
  PACKAGES_UNAVAILABLE: 'This nixie has no fetch sandbox, so it can install no package.',
  FETCHES_UNAVAILABLE: 'This nixie has no fetch sandbox, so a page can declare no fetch.',
  BAD_FETCH:
    'A declared fetch is not a public https URL, or two of them name the same URL. Each URL needs a host that is no address of a private network.',
  PLACEMENT_CHANGED: 'The layout or widget changed. Read the region and try again.',
  WIDGET_CHANGED: 'The widget changed. Check its publication with widget.read before placing it.',
  NOT_A_PAGE: 'This region does not show a page. Use device.region to place a widget.',
};

// A refusal that changed nothing: the code, and a sentence that says why. A detail replaces the
// code's own sentence.
export function refuseDevice(code: string, detail?: string): DirectResult {
  return {
    result: { refused: code, message: detail ?? messages[code] ?? code },
    refusalCode: code,
  };
}
