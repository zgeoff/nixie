// The images that have a size budget, which the images job of main.yml checks by name
export const imageNames = [
  'conversation',
  'fetch',
  'code',
  'computer',
  'render',
  'codex',
  'loop',
  'backup',
  'web',
  'nixie',
] as const;

export type ImageName = (typeof imageNames)[number];

export function isImageName(value: string): value is ImageName {
  return imageNames.some((name) => name === value);
}
