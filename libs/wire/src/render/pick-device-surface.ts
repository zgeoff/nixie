type Screen<Content> =
  | { readonly kind: 'show'; readonly content: Content }
  | { readonly kind: 'idle'; readonly scene: readonly Content[] };

// The server holds a stored assignment. The browser has its content instead.
type Region = { readonly background: string | null } & (
  | { readonly content: unknown }
  | { readonly shown: unknown }
);

interface Grid {
  readonly regions: readonly Region[];
}

export type DeviceSurface<Content, Layout> =
  | { readonly kind: 'blocks'; readonly blocks: readonly Content[] }
  | { readonly kind: 'layout'; readonly layout: Layout };

// A show covers the layout without replacing it. A background alone makes a region visible.
export function pickDeviceSurface<Content, Layout extends Grid>(
  screen: Screen<Content> | null,
  layout: Layout | null,
): DeviceSurface<Content, Layout> {
  if (screen?.kind === 'show') {
    return { kind: 'blocks', blocks: [screen.content] };
  }

  if (layout !== null && layout.regions.some(isVisible)) {
    return { kind: 'layout', layout };
  }

  return { kind: 'blocks', blocks: screen?.scene ?? [] };
}

function isVisible(region: Region): boolean {
  const content = 'content' in region ? region.content : region.shown;

  return content !== null || region.background !== null;
}
