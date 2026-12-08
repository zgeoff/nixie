export interface HostRequest {
  readonly id: number;
  readonly method: string;
  readonly args: readonly unknown[];
}

export type HostResponse =
  | { readonly id: number; readonly ok: true; readonly value: unknown }
  | { readonly id: number; readonly ok: false; readonly name: string; readonly message: string };

// The points where the runner kills a process. K1 to K11 are the shared kill points of the 2
// spikes, and KC is this design's own: after the library's commit, before the copy to the log.
export type KillPoint = 'none' | 'K1' | 'K2' | 'K3' | 'K4' | 'K5' | 'K6' | 'K7' | 'K8' | 'K9' | 'K10' | 'K11' | 'KC';
