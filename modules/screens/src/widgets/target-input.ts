import { instanceIDField, widgetIDField } from '../operations/constants.ts';

export const targetInput = {
  widgetID: widgetIDField.optional(),
  instanceID: instanceIDField.describe('An instance, in place of a widget.').optional(),
} as const;

export interface Target {
  readonly widgetID?: string | undefined;
  readonly instanceID?: string | undefined;
}
