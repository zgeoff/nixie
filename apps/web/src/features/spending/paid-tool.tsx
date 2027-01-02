import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ToolCosts } from './tool-costs.tsx';
import type { Shown, ShownTool } from './types.ts';

export interface PaidToolProps {
  readonly tool: ShownTool;
  readonly onlyTool: boolean;
  readonly shown: Shown;
}

const heading = css({ textStyle: 'panelTitle' });

export function PaidTool(props: PaidToolProps): ReactNode {
  const tool = props.tool;

  return (
    <li aria-label={tool.label} className={pageStyles.row}>
      <h3 className={heading}>{tool.label}</h3>
      <ToolCosts tools={[tool]} label={tool.label} shown={props.shown} total={props.onlyTool} />
    </li>
  );
}
