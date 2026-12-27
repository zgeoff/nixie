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
    ...(included > 0 ? [`${String(included)} included`] : []),
    ...(extra === undefined ? [] : [`+${formatDollars(extra)} per extra reference`]),
    ...(model?.generate === true ? ['Generate'] : []),
    ...(edit ? ['Edit'] : []),
    ...Object.keys(model?.resolutions ?? {}),
    ...(references !== undefined && references > 0
      ? [`Up to ${String(references)} ${references === 1 ? 'reference' : 'references'}`]
      : []),
  ];

  return (
    <>
      <p className={pageStyles.muted}>{facts.join(' · ')}</p>
      {model?.aspectRatios !== undefined && model.aspectRatios.length > 0 ? (
        <p className={pageStyles.muted}>{model.aspectRatios.join(' · ')}</p>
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
