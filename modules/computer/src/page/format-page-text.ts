import type { PageControl } from '@heynixie/computer-wire';

const MARK = /\u{E000}(?<name>[^\u{E001}]*)\u{E001}/gu;

// The page's words as the assistant reads them: each control in its place, such as
// [E4 textbox "Name" = "Brighton"], or with none of them.
export function formatPageText(
  text: string,
  controls: readonly PageControl[],
  as: 'controls' | 'text',
): string {
  const byName = new Map(controls.map((control) => [control.control, control]));

  // A page can't write a mark of its own: the space tells its words from a control.
  const words = as === 'text' ? text : text.replaceAll(/\[(?=E\d)/gu, '[ ');

  return words.replaceAll(MARK, (_mark, name: string) => {
    const control = byName.get(name);

    return as === 'text' || control === undefined ? '' : formatControl(control);
  });
}

const VALUE_CHARACTERS = 200;

function formatControl(control: PageControl): string {
  const value =
    control.value === null || control.value === ''
      ? ''
      : ` = ${JSON.stringify(control.value.slice(0, VALUE_CHARACTERS))}`;

  return `[${control.control} ${control.role} ${JSON.stringify(control.name)}${value}]`;
}
