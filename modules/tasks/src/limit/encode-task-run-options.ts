import type { JSONObject } from '@heynixie/log/records';
import { JSON_OBJECT_SCHEMA } from '@heynixie/log/records';
import { z } from 'zod';
import type { TaskRunOptions } from '../types';
import { taskRunOptionsSchema } from './task-run-options-schema';

const encoder: z.ZodType = taskRunOptionsSchema;

// The options as the log stores them: a limit that a task run lacks takes the number that records
// hold in its place.
export function encodeTaskRunOptions(options: TaskRunOptions): JSONObject {
  return JSON_OBJECT_SCHEMA.parse(z.encode(encoder, options));
}
