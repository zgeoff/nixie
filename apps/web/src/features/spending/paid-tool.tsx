import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { PERIOD_LABELS } from './constants.ts';
import { formatCost } from './format-cost.ts';
import { ToolCharges } from './tool-charges.tsx';
import type { Shown, ShownTool } from './types.ts';

export interface PaidToolProps {
  readonly tool: ShownTool;
  readonly day: string;
  readonly shown: Shown;
}

const heading = css({ textStyle: 'panelTitle' });

const costs = css({
  display: 'grid',
  gridTemplateColumns: 'repeat(3,minmax(0,1fr))',
  gap: '12px',
  _phone: { gridTemplateColumns: 'minmax(0,1fr)', gap: '4px' },
  paddingBlock: '8px',
  fontVariantNumeric: 'tabular-nums',
  '& p': { textStyle: 'listWords' },
});

// One paid tool: what it cost, and its charges once you open them.
export function PaidTool(props: PaidToolProps): ReactNode {
  const tool = props.tool;
  const [isOpen, setOpen] = useState(false);

  return (
    <li aria-label={tool.label} className={pageStyles.row}>
      <h3 className={heading}>{tool.label}</h3>
      <div className={costs}>
        {PERIOD_LABELS.map((row) => (
          <p key={row.period}>
            {row.label}: {formatCost(tool.used[row.period], tool.unpriced[row.period], props.shown)}
          </p>
        ))}
      </div>
      <div className={pageStyles.actions}>
        <Pressable
          kind="plain"
          size="medium"
          label={isOpen ? 'Hide the charges' : 'Show the charges'}
          aria-expanded={isOpen}
          onClick={() => {
            setOpen(!isOpen);
          }}
          type="button"
        />
      </div>
      {isOpen ? (
        <ToolCharges day={props.day} label={tool.label} shown={props.shown} tool={tool.tool} />
      ) : null}
    </li>
  );
}
