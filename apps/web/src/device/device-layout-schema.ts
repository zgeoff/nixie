import { deviceEventSchema, layoutLimits, regionEventContentSchema } from '@heynixie/contract';
import invariant from 'tiny-invariant';
import { z } from 'zod';

const layoutEvent = deviceEventSchema.options.find(
  (event): event is Extract<typeof event, { shape: { layout: unknown } }> =>
    'layout' in event.shape,
);

invariant(layoutEvent, 'the device event schema includes a layout');

// Another tab may understand new kinds. Keep the region and its shown ID, but discard
// the unfamiliar content. Known kinds still have to pass the contract's checks.
const unsupported = z
  .object({ kind: z.string().min(1), live: z.unknown().optional() })
  .refine((content) => {
    if (content.kind === 'live') {
      return (
        typeof content.live === 'string' &&
        content.live.length > 0 &&
        content.live !== 'clock' &&
        content.live !== 'countdown'
      );
    }

    return !regionEventContentSchema.options.some(
      (schema) => schema.shape.kind.value === content.kind,
    );
  })
  .transform(() => ({ kind: 'unsupported' as const }));

const layout = layoutEvent.shape.layout.unwrap();

const region = layout.shape.regions.element.extend({
  content: regionEventContentSchema.or(unsupported).nullable(),
});

export const deviceLayoutSchema = layout
  .extend({
    regions: z.array(region).max(layoutLimits.regions),
  })
  .nullable();
