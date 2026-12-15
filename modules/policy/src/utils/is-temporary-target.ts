import { toolShapes } from './tool-shapes';

export function isTemporaryTarget(tool: string): boolean {
  return toolShapes
    .list()
    .some((shape) => shape.kind === 'temporary' && shape.tools.includes(tool));
}
