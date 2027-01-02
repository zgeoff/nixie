import type { ReactNode } from 'react';
import { formatDollars } from './format-dollars.ts';
import type { ImageModel } from './types.ts';

interface ModelFactsProps {
  readonly model: ImageModel | undefined;
  readonly editReferences?: number | undefined;
  readonly provider: string;
  readonly dollars: ImageModel['dollars'] | undefined;
}

// Who draws, what a picture costs, and what the model can do.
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

  return <p>{facts.join(' · ')}</p>;
}
