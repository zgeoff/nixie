import invariant from 'tiny-invariant';
import { z } from 'zod';
import { collectToolResults } from './collect-tool-results.ts';
import type { controlRoutes } from './control-routes.ts';
import type { ScriptedBody, ScriptedReply } from './types.ts';

type ComputerScript = NonNullable<z.output<typeof controlRoutes.addReply.input>['computer']>;

// A use of the computer for each step, in order. A step that names a control, a view or a tab gets it
// from what the computer last showed, because the script can't know an ID before then. A use of the
// vault or the wallet on a page is named whole, such as vault_sign_in.
export function buildComputerReplies(steps: ComputerScript): ScriptedReply[] {
  return steps.map((step) => ({
    toolUse: {
      name: isNamedWhole(step.use) ? step.use : `computer_${step.use}`,
      input: (body) => ({ ...step.input, ...pickShown(step, body) }),
    },
  }));
}

function isNamedWhole(use: string): boolean {
  return use.startsWith('vault_') || use.startsWith('wallet_');
}

const VIEW_USES = new Set([
  'browser_click',
  'browser_download',
  'browser_fill',
  'browser_upload',
  'screen_click',
  'screen_scroll',
  'screen_type',
  'vault_add_site',
  'vault_change_password',
  'vault_inspect',
  'vault_sign_in',
  'vault_sign_up',
  'wallet_pay',
]);

const TAB_USES = new Set([
  'browser_close',
  'browser_navigate',
  'browser_read',
  'browser_reload',
  'browser_screenshot',
  'browser_scroll',
]);

const shownSchema = z.looseObject({ viewID: z.string() });
const tabSchema = z.looseObject({ tabID: z.string() });

function pickShown(step: ComputerScript[number], body: ScriptedBody) {
  const history = collectToolResults(body, /^computer_/u);
  const opened = history.findLastIndex((result) => result.name === 'computer_browser_open');
  const results = history.slice(Math.max(0, opened));

  if (TAB_USES.has(step.use) && step.input?.['tabID'] === undefined) {
    const tabs = results.flatMap((result) => tabSchema.safeParse(result.value).data ?? []);

    return { tabID: getLast(tabs, 'the computer opened no tab').tabID };
  }

  if (!VIEW_USES.has(step.use)) {
    return {};
  }

  const shown = results.flatMap((result) => {
    const parsed = shownSchema.safeParse(result.value).data;

    return parsed === undefined ? [] : [{ viewID: parsed.viewID, text: result.text }];
  });

  const last = getLast(shown, 'the computer showed no view');

  if (step.control === undefined) {
    return { viewID: last.viewID };
  }

  // a fill names the control that submits the form
  const field = isNamedWhole(step.use) ? 'submit' : 'control';

  return { viewID: last.viewID, [field]: getControl(last.text, step.control) };
}

function getLast<Item>(items: readonly Item[], problem: string): Item {
  const last = items.at(-1);

  invariant(last !== undefined, problem);

  return last;
}

// A control as a page's words mark it, such as [E4 textbox "Name"].
const CONTROL_PATTERN = /\[(?<control>E\d+) [a-z]+ (?<name>"(?:[^"\\]|\\.)*")/gu;

function getControl(text: string, name: string): string {
  for (const found of text.matchAll(CONTROL_PATTERN)) {
    if (found.groups?.['name'] === JSON.stringify(name)) {
      return found.groups['control'] ?? '';
    }
  }

  throw new Error(`the page that the computer last showed has no control named ${name}`);
}
