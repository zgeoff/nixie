import type { SubjectRef } from '@heynixie/kernel';
import { INSTANCE_TYPE, WIDGET_TYPE } from '../constants.ts';
import type { Target } from './target-input.ts';

export function toTargetSubject(target: Target): SubjectRef {
  return target.widgetID === undefined
    ? { type: INSTANCE_TYPE, id: target.instanceID ?? '' }
    : { type: WIDGET_TYPE, id: target.widgetID };
}
