import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { ImageModel } from './types.ts';

interface ModelFactsProps {
  readonly model: ImageModel | undefined;
  readonly editReferences?: number | undefined;
  readonly provider: string;
  readonly dollars: ImageModel['dollars'] | undefined;
}

export function ModelFacts(props: ModelFactsProps): ReactNode {
  const model = props.model;

  const prices = [
    ...Object.values(props.dollars ?? [null]),
    ...Object.values(model?.resolutions ?? {}),
  ];

  const known = prices.filter((price) => price !== null);
  const low = Math.min(...known);
  const high = Math.max(...known);
  const range = low === high ? formatDollars(low) : `${formatDollars(low)}–${formatDollars(high)}`;
  const cost = known.length === prices.length ? range : 'Price unknown';
  const extra = model?.extraReference;
  const included = model?.includedReferences ?? 0;
  const references = model?.maxReferences ?? props.editReferences;
  const edit = model?.edit ?? props.editReferences !== undefined;

  const facts = [
    props.provider,
    cost,
    ...(included > 0
      ? [`${String(included)} ${included === 1 ? 'reference' : 'references'} included`]
      : []),
    ...(extra === undefined ? [] : [`+${formatDollars(extra)} per extra reference`]),
    ...(model?.generate === true ? ['Generate'] : []),
    ...(edit ? ['Edit'] : []),

    ...(references !== undefined && references > 0
      ? [`Up to ${String(references)} ${references === 1 ? 'reference' : 'references'}`]
      : []),
  ];

  const sizes = Object.entries(model?.resolutions ?? {});
  const ratios = model?.aspectRatios ?? [];

  return (
    <>
      <p className={pageStyles.muted}>{facts.join(' · ')}</p>
      {sizes.length > 0 || ratios.length > 0 ? (
        <details className={pageStyles.muted}>
          <summary
            className={css({
              cursor: 'pointer',
              textStyle: 'noteStrong',
              width: 'fit-content',
              maxWidth: 'full',
              paddingBlock: '1',
              _touch: { minHeight: '44px', paddingBlock: '3' },
            })}
          >
            Picture sizes
          </summary>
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
        </details>
      ) : null}
    </>
  );
}

function formatDollars(price: number): string {
  return price.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 6,
  });
}
