import type { JSONObject } from '@heynixie/log/records';
import type { WidgetRefusal } from './types';

export function refuseWidget(
  code: string,
  message: string,
  details: JSONObject = {},
): WidgetRefusal {
  return { refusalCode: code, result: { refused: code, message, ...details } };
}
