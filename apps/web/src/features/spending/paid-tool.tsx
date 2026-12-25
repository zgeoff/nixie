import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { PERIOD_LABELS } from './constants.ts';
import { formatCost } from './format-cost.ts';
import { ToolCharges } from './tool-charges.tsx';
import type { Shown, ShownTool } from './types.ts';

export interface PaidToolProps {
  readonly tool: ShownTool;

  // the date that today is
  readonly day: string;
  readonly shown: Shown;
}

const heading = css({ fontWeight: 'semibold' });

// One paid tool: what it cost, and its charges once you open them.
export function PaidTool(props: PaidToolProps): ReactNode {
  const tool = props.tool;
  const [isOpen, setOpen] = useState(false);

  return (
    <li aria-label={tool.label} className={pageStyles.row}>
      <h3 className={heading}>{tool.label}</h3>
      {PERIOD_LABELS.map((row) => (
        <p key={row.period}>
          {row.label}: {formatCost(tool.used[row.period], tool.unpriced[row.period], props.shown)}
        </p>
      ))}
      <div className={pageStyles.actions}>
        <button
          aria-expanded={isOpen}
          className={pageStyles.button}
          onClick={() => {
            setOpen(!isOpen);
          }}
          type="button"
        >
          {isOpen ? 'Hide the charges' : 'Show the charges'}
        </button>
      </div>
      {isOpen ? (
        <ToolCharges day={props.day} label={tool.label} shown={props.shown} tool={tool.tool} />
      ) : null}
    </li>
  );
}
