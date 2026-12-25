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

  const words = as === 'text' ? text : formatWords(text);

  return words.replaceAll(MARK, (_mark, name: string) => {
    const control = byName.get(name);

    return as === 'text' || control === undefined ? '' : formatControl(control);
  });
}

// A page can't write a mark of its own: the space tells its words from a control.
function formatWords(words: string): string {
  return words.replaceAll(/\[(?=E\d)/gu, '[ ');
}

const VALUE_CHARACTERS = 200;

function formatControl(control: PageControl): string {
  const value =
    control.value === null || control.value === ''
      ? ''
      : ` = ${formatWords(JSON.stringify(control.value.slice(0, VALUE_CHARACTERS)))}`;

  return `[${control.control} ${control.role} ${formatWords(JSON.stringify(control.name))}${value}]`;
}
