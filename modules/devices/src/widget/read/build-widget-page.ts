import { regionContentSchema } from '@heynixie/contract';
import type { Bundle, InstanceState, WidgetPage } from '../types';
import { WidgetError } from '../widget-error';

export function buildWidgetPage(
  bundle: Bundle,
  revision: string,
  instance: string,
  inputs: InstanceState['inputs'],
): WidgetPage {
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
    throw new WidgetError(
      'INVALID_PAGE',
      'Check the entry HTML, packages, images and declared sources.',
    );
  }

  return parsed.data;
}
