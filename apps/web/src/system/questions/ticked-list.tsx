import { Disclosure, ErrorNote, TickRow } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import type { ListTicks } from './collect-list-ticks.ts';

export interface TickedListProps {
  readonly label: string;
  readonly ticks: ListTicks;

  // whether the answer went or the question closed, so nixie would take no change
  readonly isReadOnly: boolean;

  // whether the list folds under its count
  readonly isFolded: boolean;
  readonly onTick: (index: number, isOn: boolean) => void;
}

// The items of a list, each with a tick to take off when you want it left out.
export function TickedList(props: TickedListProps): ReactNode {
  const lines = props.ticks.lines;
  const off = props.ticks.off;
  const keptCount = lines.length - off.size;

  const ticked = (
    <div aria-label={props.label} role="group">
      {lines.map((text, index) => (
        <TickRow
          isDisabled={props.isReadOnly || props.ticks.items === null}
          isTicked={!off.has(index)}
          key={index}
          label={text}
          onTick={(isTicked) => {
            props.onTick(index, isTicked);
          }}
        />
      ))}
    </div>
  );

  return (
    <>
      {props.isFolded ? (
        <Disclosure
          label={
            off.size === 0
              ? `${String(lines.length)} items`
              : `${String(keptCount)} of ${String(lines.length)} items ticked`
          }
        >
          {ticked}
        </Disclosure>
      ) : (
        ticked
      )}
      {keptCount === 0 ? <ErrorNote>Tick at least one to approve.</ErrorNote> : null}
    </>
  );
}
