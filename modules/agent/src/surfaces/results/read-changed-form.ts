import type { ToolSpec, ToolStep } from '../../types.ts';
import { fillListing } from '../../words/schema/fill-listing.ts';
import { buildToolSpecs } from '../list/build-tool-specs.ts';
import { renderListingForm } from '../render/render-listing-form.ts';
import type { SurfaceParts } from '../types.ts';

// The form of a tool as text when it differs from the one the model holds, or null when it is the same
// or the tool has gone.
export async function readChangedForm(
  parts: SurfaceParts,
  step: ToolStep,
  loaded: ToolSpec,
): Promise<string | null> {
  const found = parts.tools.findTool(step.capability, loaded.name);

  if (found === null) {
    return null;
  }

  const triggers = await parts.host.read(
    (wired) => parts.options.triggers?.(wired, step.thread.id) ?? Promise.resolve([]),
  );

  const listing = fillListing(found, triggers);
  const [now] = buildToolSpecs(parts, [listing]);

  return now === undefined || toFormText(now) === toFormText(loaded)
    ? null
    : renderListingForm(parts, listing);
}

function toFormText(tool: ToolSpec): string {
  return JSON.stringify([tool.description, tool.inputSchema]);
}
