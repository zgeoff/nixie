import type { ReadAct, SubjectRef } from '../../system/modules/types.ts';

// A screen, a widget or an instance by its name, or null for one that is gone.
export async function nameScreenSubject(
  subject: SubjectRef,
  read: ReadAct,
): Promise<string | null> {
  if (subject.type === 'screens.screen') {
    const screens = await read('screens.list', {});

    const screen = screens.find((candidate) => candidate.screenID === subject.id);

    return screen === undefined ? null : `the screen “${screen.name}”`;
  }

  const widgets = await read('screens.list-widgets', { includeRetired: true });

  if (subject.type === 'screens.widget') {
    const widget = widgets.find((candidate) => candidate.widgetID === subject.id);

    return widget === undefined ? null : `the widget “${widget.name}”`;
  }

  const instance = widgets
    .flatMap((widget) => widget.instances)
    .find((candidate) => candidate.instanceID === subject.id);

  return instance === undefined ? null : `the widget “${instance.name}”`;
}
