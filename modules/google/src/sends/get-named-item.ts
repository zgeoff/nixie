import invariant from 'tiny-invariant';
import type { SettledItem } from './settled-item.ts';

// The saved copy of the item that a call names, for a call whose input always names one.
export function getNamedItem(item: SettledItem | null): SettledItem {
  invariant(item !== null, 'the call names an item');

  return item;
}
