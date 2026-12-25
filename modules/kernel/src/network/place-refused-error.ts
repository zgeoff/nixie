import { SendRefusedError } from '../authoring/send-refused-error.ts';

// Thrown by the network when no connection opened.
export class PlaceRefusedError extends SendRefusedError {
  // The scheme, the host and the port, with no path, which can hold a secret.
  readonly place: string;

  constructor(place: string, reason: string, options: PlaceRefusedOptions = {}) {
    super(`nixie did not contact ${place}: ${reason}`, { changed: 'nothing', ...options });

    this.name = 'PlaceRefusedError';
    this.place = place;
  }
}

interface PlaceRefusedOptions {
  // Trying again later may work, such as for a name that does not resolve now.
  readonly canClear?: boolean;
}
