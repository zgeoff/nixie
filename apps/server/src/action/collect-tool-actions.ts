import invariant from 'tiny-invariant';
import type { Contribution } from '../feature/types';
import { mergeConnectors } from './merge-connectors';
import { toolActions } from './tool-actions';

export function collectToolActions(contributions: readonly Contribution[]) {
  const computer = toolActions.computer.collect(contributions);
  const communications = toolActions.communications.collect(contributions);

  for (const group of [...computer, ...communications]) {
    for (const tool of group.tools) {
      invariant(
        tool.execution !== 'queued' || group.connectors.has(tool.name),
        `the queued tool ${tool.name} needs a connector from its feature`,
      );
    }
  }

  return {
    callTools: toolActions.callTools.collect(contributions),
    ringTools: toolActions.ringTools.collect(contributions),
    computer: computer.flatMap((group) => group.tools),
    communications: communications.flatMap((group) => group.tools),
    connectors: mergeConnectors(
      ...[...communications, ...computer].map((group) => group.connectors),
    ),
  };
}
