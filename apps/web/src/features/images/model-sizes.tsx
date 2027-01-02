import { Disclosure } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { formatDollars } from './format-dollars.ts';
import type { ImageModel } from './types.ts';

interface ModelSizesProps {
  readonly model: ImageModel | undefined;
}

// The sizes a model can draw, each with its price.
export function ModelSizes(props: ModelSizesProps): ReactNode {
  const sizes = Object.entries(props.model?.resolutions ?? {});
  const ratios = props.model?.aspectRatios ?? [];

  return sizes.length === 0 && ratios.length === 0 ? null : (
    <Disclosure label="Picture sizes">
      {sizes.length > 0 ? (
        <p>
          {sizes
            .map(([size, price]) =>
              price === null ? `${size} price unknown` : `${size} for ${formatDollars(price)}`,
            )
            .join(' · ')}
        </p>
      ) : null}
      {ratios.length > 0 ? <p>{ratios.join(' · ')}</p> : null}
    </Disclosure>
  );
}
