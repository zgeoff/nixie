import type { RegionContent } from '@heynixie/contract';
import type { CheckedTables } from '@heynixie/db/migration';
import type { JSONObject, Log } from '@heynixie/log/records';
import type { ProjectStore } from '@heynixie/projects';
import type { ToolImage } from '@heynixie/tools/definition';
import type { z } from 'zod';
import type { DeviceToolOptions } from '../tool/device-tool-options';
import type { bundleSchema, instanceSchema, manifestSchema } from './schema/manifest-schema';

export type WidgetLog = Pick<Log, 'writer' | 'deploymentKey'>;

export type WidgetPage = Extract<RegionContent, { kind: 'html' }>;

export type Manifest = z.output<typeof manifestSchema>;

export type InstanceState = z.output<typeof instanceSchema>;

export type Bundle = z.output<typeof bundleSchema>;

export interface WidgetRow {
  widget_id: string;
  draft: string;
  name: Uint8Array<ArrayBuffer>;
  published: string | null;
  bundle: Uint8Array<ArrayBuffer> | null;
  call_sequence: number | null;
  retired: number;
}

export interface InstanceRow {
  instance_id: string;
  widget_id: string;
  state: Uint8Array<ArrayBuffer>;
  retired: number;
}

export type WidgetTables = CheckedTables<{
  device_widgets: WidgetRow;
  widget_instances: InstanceRow;
  project_copies: { project_id: string; sequence: number };
}>;

export interface WidgetContext {
  readonly options: DeviceToolOptions;
  readonly projects: ProjectStore;
  readonly thread: string;
  readonly callSequence: number;
}

export interface WidgetResult {
  readonly refusalCode?: string;
  readonly result: JSONObject;
  readonly images?: readonly ToolImage[];
  readonly copies?: readonly string[];
}

export interface WidgetRefusal {
  readonly refusalCode: string;
  readonly result: JSONObject;
}
