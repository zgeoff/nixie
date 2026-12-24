import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { AllowanceField } from './allowance-field.tsx';
import { PERIOD_LABELS } from './constants.ts';
import { formatFull } from './format-full.ts';
import { ToolCharges } from './tool-charges.tsx';
import type { Shown, ShownTool } from './types.ts';

export interface PaidToolProps {
  readonly tool: ShownTool;
  readonly shown: Shown;
  readonly today: string;
}

const heading = css({ fontWeight: 'semibold' });

// One paid tool: what it used, its allowances, and its charges once you open them.
export function PaidTool(props: PaidToolProps): ReactNode {
  const tool = props.tool;
  const [isOpen, setOpen] = useState(false);

  return (
    <li aria-label={tool.label} className={pageStyles.row}>
      <h3 className={heading}>{tool.label}</h3>
      {tool.full === null ? null : (
        <p>{formatFull({ allowances: tool.allowances, full: tool.full, today: props.today })}</p>
      )}
      {PERIOD_LABELS.map((row) => (
        <AllowanceField
          each={row.each}
          key={`${row.period} ${String(tool.allowances[row.period])}`}
          label={row.label}
          period={row.period}
          shown={props.shown}
          tool={tool}
        />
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
      {isOpen ? <ToolCharges label={tool.label} shown={props.shown} tool={tool.tool} /> : null}
    </li>
  );
}
