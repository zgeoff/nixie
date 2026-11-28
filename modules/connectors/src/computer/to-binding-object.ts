import type { JSONObject } from '@heynixie/log';
import type { ScreenBinding } from '@heynixie/wire';

export function toBindingObject(binding: ScreenBinding): JSONObject {
  return {
    windowID: binding.windowID,
    kind: binding.kind,
    ...(binding.tab === undefined ? {} : { tab: binding.tab }),
    ...(binding.url === undefined ? {} : { url: binding.url }),
  };
}
