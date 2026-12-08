import type { FetchHop } from '../utils/fetch-hop';

// Guest to server, before a request leaves the sandbox: the URL of the request, or the text of its
// headers and body, which the server scans for a secret.
export interface ComputerContentHop {
  readonly kind: 'hop-content';
  readonly text: string;
}

// Guest to server, once per card fill, after the guest picks its fields and before it types. The
// origins are those of the frames that hold a picked card field, the top frame's included. The
// server answers with a pass, or with a refusal that cancels the fill.
export interface CardFramesPicked {
  readonly kind: 'card_frames_picked';

  // the fill's ID
  readonly fill: string;
  readonly origins: readonly string[];
}

export type ComputerHopFrame = FetchHop | ComputerContentHop | CardFramesPicked;
