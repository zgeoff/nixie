import { CONTROL_CLOSE, CONTROL_OPEN } from '@heynixie/computer-wire';
import { CONTROL_ATTRIBUTE, FRAME_ATTRIBUTE } from '../browser/constants.ts';
import { ELEMENT_SCRIPT } from './element-script.ts';
import { FIND_ALL_SCRIPT } from './find-all-script.ts';

export interface ControlNames {
  // the number of the next new name
  readonly next: number;

  // the names that the frames before this one hold
  readonly taken: readonly string[];

  // how many more controls the page may have
  readonly limit: number;

  // leaves out the words that a person can edit
  readonly isWordsOnly: boolean;
}

// The script that runs inside a frame and reads it. A control keeps its name while its page lasts, so
// a name from an earlier reading never means another control. The words mark each control's place,
// and the place of a frame inside it with that frame's own number.
export function buildSnapshotScript(names: ControlNames): string {
  return `(() => {
  ${ELEMENT_SCRIPT}
  const open = ${JSON.stringify(CONTROL_OPEN)};
  const close = ${JSON.stringify(CONTROL_CLOSE)};
  const inner = String.fromCharCode(0xe002);
  const taken = new Set(${JSON.stringify(names.taken)});
  const firstNew = ${String(names.next)};
  let next = firstNew;
  const controlOf = (el) => {
    const own = el.getAttribute('${CONTROL_ATTRIBUTE}') || '';
    const isOwn = /^E[1-9]\\d*$/.test(own) && Number(own.slice(1)) < firstNew && !taken.has(own);
    const control = isOwn ? own : 'E' + next++;
    taken.add(control);
    if (!isOwn) el.setAttribute('${CONTROL_ATTRIBUTE}', control);
    return control;
  };
  const forms = (${FIND_ALL_SCRIPT})('form');
  const controls = [];
  const frames = [];
  const out = [];
  const skipped = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'SVG', 'SELECT', 'TEXTAREA', 'INPUT']);
  const blocks = new Set(['DIV', 'P', 'LI', 'UL', 'OL', 'TR', 'TABLE', 'SECTION', 'ARTICLE', 'HEADER',
    'FOOTER', 'NAV', 'MAIN', 'ASIDE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'FORM', 'BR', 'HR', 'PRE',
    'BLOCKQUOTE', 'OPTION', 'DT', 'DD']);
  const boxOf = (el) => {
    const box = el.getBoundingClientRect();
    return { x: box.left, y: box.top, width: box.width, height: box.height };
  };
  const walk = (node) => {
    if (node.nodeType === 3) {
      if (${String(names.isWordsOnly)} && node.parentElement && node.parentElement.isContentEditable) return;
      const words = clean(node.textContent);
      const isKept = node.parentElement && getComputedStyle(node.parentElement).whiteSpace.startsWith('pre');
      out.push(isKept ? words : words.replace(/\\s+/g, ' '));
      return;
    }
    if (node.nodeType !== 1 || isHidden(node)) return;
    const tag = node.tagName.toUpperCase();
    if (tag === 'IFRAME' || tag === 'FRAME') {
      const index = node.getAttribute('${FRAME_ATTRIBUTE}');
      if (index !== null) {
        const box = boxOf(node);
        frames.push({ index: Number(index), ...box, x: box.x + node.clientLeft, y: box.y + node.clientTop });
        out.push('\\n' + inner + index + inner + '\\n');
      }
      return;
    }
    const role = roleOf(node);
    if (role === null && skipped.has(tag)) return;
    const isBlock = blocks.has(tag);
    if (isBlock) out.push('\\n');
    if (!skipped.has(tag)) for (const child of childrenOf(node)) walk(child);
    if (role !== null && controls.length < ${String(names.limit)}) {
      const control = controlOf(node);
      controls.push({ control, ...readControl(node), postsTo: submitOriginOf(node), form: forms.indexOf(formOf(node)), box: boxOf(node) });
      out.push(open + control + close);
    }
    if (isBlock) out.push('\\n');
  };
  if (document.body) walk(document.body);
  return JSON.stringify({
    title: clean(document.title),
    text: out.join(''),
    controls,
    next,
    frames,
    view: { width: innerWidth, height: innerHeight },
  });
})()`;
}
