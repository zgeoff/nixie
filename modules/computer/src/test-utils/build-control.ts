import type { PageControl } from '@heynixie/computer-wire';

// A button in the middle of the window, unless the test says otherwise.
export function buildControl(control: Partial<PageControl> = {}): PageControl {
  return {
    control: 'E1',
    role: 'button',
    name: 'Go',
    value: null,
    address: null,
    isPlainLink: false,
    frame: 'https://tide.example/',
    takesPassword: false,
    depth: 0,
    form: -1,
    point: { x: 0.5, y: 0.5 },
    ...control,
  };
}
