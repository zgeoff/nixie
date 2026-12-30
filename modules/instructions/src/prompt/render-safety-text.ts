import { fillTemplate } from './fill-template.ts';
import { SAFETY_TEXT } from './safety-text.ts';

export function renderSafetyText(ownerName: string): string {
  return fillTemplate(SAFETY_TEXT, new Map([['owner.name', ownerName]]));
}
