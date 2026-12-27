import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { ImageModel } from './types.ts';

interface ModelFactsProps {
  readonly model: ImageModel | undefined;
  readonly editReferences?: number | undefined;
  readonly provider: string;
  readonly dollars: ImageModel['dollars'];
}

export function ModelFacts(props: ModelFactsProps): ReactNode {
  const model = props.model;
  const prices = Object.values(props.dollars);
  const known = prices.filter((price) => price !== null);
  const low = Math.min(...known);
  const high = Math.max(...known);
  const range = low === high ? `$${String(low)}` : `$${String(low)}–$${String(high)}`;
  const cost = known.length === prices.length ? range : 'Price unknown';
  const extra = model?.extraReference;
  const references = model?.maxReferences ?? props.editReferences;
  const edit = model?.edit ?? props.editReferences !== undefined;

  const facts = [
    props.provider,
    cost,
    ...(extra === undefined ? [] : [`+$${String(extra)} per reference`]),
    ...(model?.generate === true ? ['Generate'] : []),
    ...(edit ? ['Edit'] : []),
    ...(references !== undefined && references > 0
      ? [`Up to ${String(references)} ${references === 1 ? 'reference' : 'references'}`]
      : []),
  ];

  return <p className={pageStyles.muted}>{facts.join(' · ')}</p>;
}
