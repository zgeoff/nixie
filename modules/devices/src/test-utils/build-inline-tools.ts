import { buildDeviceTools } from '../tool/build-device-tools';
import type { DeviceToolOptions } from '../tool/device-tool-options';
import { buildDeviceRegionTool } from './build-device-region-tool';
import { buildDeviceSendToPageTool } from './build-device-send-to-page-tool';

export function buildInlineTools(options: DeviceToolOptions) {
  return [
    ...buildDeviceTools(options).filter((tool) => tool.name !== 'device.region'),
    buildDeviceRegionTool(options),
    buildDeviceSendToPageTool(options),
  ];
}
