import type { ShownItem, ShownItemsView, WebModule } from '../../../system/modules/types.ts';

export interface ModuleShownItems {
  readonly view: ShownItemsView;
  readonly items: readonly ShownItem[];
}

// What a turn showed the model, by the module that can draw it, for each module with something. An
// item reads as <namespace>:<id>@<version>.
export function collectShownItems(
  shownItems: readonly string[],
  modules: readonly Pick<WebModule<string>, 'shownItems'>[],
): readonly ModuleShownItems[] {
  return modules.flatMap((module) => {
    const view = module.shownItems;

    if (view === undefined) {
      return [];
    }

    const prefix = `${view.namespace}:`;

    const items = shownItems
      .filter((item) => item.startsWith(prefix))
      .map((item) => toShownItem(item.slice(prefix.length)));

    return items.length === 0 ? [] : [{ view, items }];
  });
}

function toShownItem(item: string): ShownItem {
  const at = item.lastIndexOf('@');

  return { id: item.slice(0, at), version: Number(item.slice(at + 1)) };
}
