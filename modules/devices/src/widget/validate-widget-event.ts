import { validateWidgetValue } from './schema/validate-widget-value';

export function validateWidgetEvent(
  events: Readonly<Record<string, unknown>> | undefined,
  name: string,
  data: unknown,
): string[] {
  if (events === undefined) {
    return [];
  }

  if (!Object.hasOwn(events, name)) {
    return [`Event ${name} is not declared.`];
  }

  return validateWidgetValue(events[name], data, name);
}
