import { match } from 'ts-pattern';
import type { ListedScreen, ListedWidget } from './types.ts';

// What the page says a screen shows, such as: Shows Tides at the pier and Porch lamp
export function formatShowing(
  screen: Pick<ListedScreen, 'isOn' | 'showing' | 'layout'>,
  widgets: readonly Pick<ListedWidget, 'instances'>[],
): string {
  if (!screen.isOn) {
    return 'Off';
  }

  return match(screen.showing)
    .with(null, () => 'Shows nothing')
    .with({ kind: 'show' }, (show) =>
      show.fileID === null ? 'Shows a message' : 'Shows a picture',
    )
    .with({ kind: 'idle' }, () => 'Shows its idle scene')
    .with({ kind: 'layout' }, () => {
      const names = listInstanceNames(screen.layout, widgets);

      return names.length === 0
        ? 'Shows a layout with no widget'
        : `Shows ${new Intl.ListFormat('en').format(names)}`;
    })
    .exhaustive();
}

function listInstanceNames(
  layout: ListedScreen['layout'],
  widgets: readonly Pick<ListedWidget, 'instances'>[],
): readonly string[] {
  const names = new Map(
    widgets
      .flatMap((widget) => widget.instances)
      .map((instance) => [instance.instanceID, instance.name]),
  );

  return (layout?.regions ?? []).flatMap((region) =>
    region.instanceID === null ? [] : [names.get(region.instanceID) ?? 'a widget'],
  );
}
