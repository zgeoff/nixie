import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { Disclosure } from '../design/disclosure/disclosure.tsx';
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

const list = css({ display: 'grid', gap: '1' });

const line = css({
  alignItems: 'baseline',
  cursor: 'pointer',
  display: 'grid',
  gap: '2',
  gridTemplateColumns: 'auto minmax(0, 1fr)',
  paddingBlock: '1',
});

// The items of a list, each with a tick to take off when you want it left out.
export function TickedList(props: TickedListProps): ReactNode {
  const lines = props.ticks.lines;
  const off = props.ticks.off;
  const keptCount = lines.length - off.size;

  const ticked = (
    <div aria-label={props.label} className={list} role="group">
      {lines.map((text, index) => (
        <label className={line} key={index}>
          <input
            checked={!off.has(index)}
            disabled={props.isReadOnly || props.ticks.items === null}
            onChange={(event) => {
              props.onTick(index, event.target.checked);
            }}
            type="checkbox"
          />
          <span>{text}</span>
        </label>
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
      {keptCount === 0 ? <p role="alert">Tick at least one to approve.</p> : null}
    </>
  );
}
