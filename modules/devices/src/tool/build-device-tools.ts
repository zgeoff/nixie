import type { ToolDefinition } from '@heynixie/tools/definition';
import { buildDeviceAddPackageTool } from './build-device-add-package-tool';
import { buildDeviceLayoutRemoveTool } from './build-device-layout-remove-tool';
import { buildDeviceLayoutRestoreTool } from './build-device-layout-restore-tool';
import { buildDeviceLayoutSaveTool } from './build-device-layout-save-tool';
import { buildDeviceLayoutTool } from './build-device-layout-tool';
import { buildDeviceLayoutsTool } from './build-device-layouts-tool';
import { buildDevicePreviewTool } from './build-device-preview-tool';
import { buildDeviceReadTool } from './build-device-read-tool';
import { buildDeviceRegionTool } from './build-device-region-tool';
import { buildDeviceSendToPageTool } from './build-device-send-to-page-tool';
import { buildDeviceSetIdleTool } from './build-device-set-idle-tool';
import { buildDeviceShowTool } from './build-device-show-tool';
import { buildDeviceWatchTool } from './build-device-watch-tool';
import { buildDevicesListTool } from './build-devices-list-tool';
import type { DeviceToolOptions } from './device-tool-options';

export function buildDeviceTools(options: DeviceToolOptions): readonly ToolDefinition[] {
  return [
    buildDevicesListTool(options),
    buildDeviceWatchTool(options),
    buildDeviceShowTool(options),
    buildDeviceSetIdleTool(options),
    buildDeviceLayoutTool(options),
    buildDeviceRegionTool(options),
    buildDeviceReadTool(options),
    buildDeviceLayoutSaveTool(options),
    buildDeviceLayoutRestoreTool(options),
    buildDeviceLayoutsTool(options),
    buildDeviceLayoutRemoveTool(options),
    buildDevicePreviewTool(options),
    buildDeviceSendToPageTool(options),
    buildDeviceAddPackageTool(options),
  ];
}
