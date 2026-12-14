import { regionContentSchema } from '@heynixie/contract';
import { refuseWidget } from '../refuse-widget';
import type { Bundle, InstanceState, WidgetPage, WidgetRefusal } from '../types';

export function buildWidgetPage(
  bundle: Bundle,
  revision: string,
  instance: string,
  inputs: InstanceState['inputs'],
): WidgetPage | WidgetRefusal {
  const manifest = bundle.manifest;

  const parsed = regionContentSchema.safeParse({
    kind: 'html',
    html: bundle.html,
    images: manifest.images,
    packages: manifest.packages,
    fetches: manifest.sources,
    widget: {
      entry: manifest.entry ?? 'index.html',
      files: bundle.files,
      instance,
      revision,
      inputs,
      events: manifest.events,
    },
  });

  if (!parsed.success || parsed.data.kind !== 'html') {
    return refuseWidget(
      'INVALID_PAGE',
      'Check the entry HTML, packages, images and declared sources.',
    );
  }

  return parsed.data;
}
