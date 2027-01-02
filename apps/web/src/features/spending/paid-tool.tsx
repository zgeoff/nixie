import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ToolCharges } from './tool-charges.tsx';
import { ToolCosts } from './tool-costs.tsx';
import type { Shown, ShownTool } from './types.ts';

export interface PaidToolProps {
  readonly tool: ShownTool;
  readonly day: string;
  readonly onlyTool: boolean;
  readonly shown: Shown;
}

const heading = css({ textStyle: 'panelTitle' });

// One paid tool: what it cost, and its charges once you open them.
export function PaidTool(props: PaidToolProps): ReactNode {
  const tool = props.tool;
  const [isOpen, setOpen] = useState(false);

  return (
    <li aria-label={tool.label} className={pageStyles.row}>
      <div className={pageStyles.rowHeader}>
        <h3 className={heading}>{tool.label}</h3>
        <Pressable
          kind={isOpen ? 'sky' : 'plain'}
          aria-label={`${isOpen ? 'Hide' : 'Show'} the charges for ${tool.label}`}
          size="medium"
          label={isOpen ? 'Hide the charges' : 'Show the charges'}
          aria-expanded={isOpen}
          onClick={() => {
            setOpen(!isOpen);
          }}
          type="button"
        />
      </div>
      <ToolCosts tools={[tool]} label={tool.label} shown={props.shown} total={props.onlyTool} />
      {isOpen ? (
        <ToolCharges day={props.day} label={tool.label} shown={props.shown} tool={tool.tool} />
      ) : null}
    </li>
  );
}
