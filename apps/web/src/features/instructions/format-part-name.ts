import { TEMPLATE_PART } from './constants.ts';

// A part's name as words, such as "placement memory" for placementMemory.
export function formatPartName(part: string): string {
  return part === TEMPLATE_PART
    ? 'Layout'
    : part.replaceAll(/[A-Z]/gu, (letter) => ` ${letter.toLowerCase()}`);
}
