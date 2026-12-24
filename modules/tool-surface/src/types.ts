import type { OfferedOperation, SurfaceHost } from '@heynixie/agent';

export interface ToolSurfaceOptions {
  // The operations whose tools the model holds from the start, by full name. A search finds the rest.
  // An operation that isn't installed counts for nothing, and one that takes a trigger is refused.
  readonly startsLoaded: 'all' | readonly string[];
}

export interface ToolParts extends ToolSurfaceOptions {
  readonly host: SurfaceHost;
}

export interface OfferedTool extends Pick<OfferedOperation, 'listing'> {
  // Whether a list that holds only some of the tools holds this one as it opens.
  readonly startsLoaded: boolean;
}
