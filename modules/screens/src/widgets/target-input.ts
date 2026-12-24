import { invalid } from '@heynixie/kernel';
import type { InvalidInput, SubjectRef } from '@heynixie/kernel';
import { INSTANCE_TYPE, WIDGET_TYPE } from '../constants.ts';
import { instanceIDField, widgetIDField } from '../operations/constants.ts';

export const targetInput = {
  widgetID: widgetIDField.optional(),
  instanceID: instanceIDField.describe('An instance, in place of a widget.').optional(),
} as const;

export interface Target {
  readonly widgetID?: string | undefined;
  readonly instanceID?: string | undefined;
}

export function findTargetIssue(target: Target): InvalidInput | undefined {
  return (target.widgetID === undefined) === (target.instanceID === undefined)
    ? invalid([], 'give widgetID or instanceID, and not both')
    : undefined;
}

export function toTargetSubject(target: Target): SubjectRef {
  return target.widgetID === undefined
    ? { type: INSTANCE_TYPE, id: target.instanceID ?? '' }
    : { type: WIDGET_TYPE, id: target.widgetID };
}
