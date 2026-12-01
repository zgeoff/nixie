import { collectOfferedToolNames } from './collect-offered-tool-names';

interface ModelRequestBody {
  readonly tools?: readonly { readonly name: string }[];
  readonly messages?: readonly { readonly role?: string; readonly content?: unknown }[];
}

// The `when` of a scripted reply that answers only a request offering this tool, loaded or
// deferred. The SDK and the consent checker send requests of their own beside a turn, and those
// offer none of nixie's tools.
export function makeHasTool(name: string): (body: ModelRequestBody) => boolean {
  return (body) => collectOfferedToolNames(body).includes(name);
}
