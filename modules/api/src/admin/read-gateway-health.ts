import type { ModelMeter } from '@heynixie/models';

type Gateway = Pick<ModelMeter, 'readStatus' | 'readPlanLogins'>;

type GatewayHealth =
  | { readonly state: 'off' }
  | { readonly state: 'unreachable' }
  | {
      readonly state: 'reachable';
      readonly isLost: boolean;
      readonly routes: {
        readonly route: string;
        readonly provider: string;
        readonly isTripped: boolean;
      }[];
    };

type PlanLoginsHealth =
  | { readonly state: 'off' }
  | { readonly state: 'unreachable' }
  | {
      readonly state: 'read';
      readonly logins: {
        readonly route: string;
        readonly status: 'active' | 'failing' | 'needs_login';
        readonly planType: string | null;
      }[];
    };

// What the gateway tells the admin page: its status, and the state of each plan route's login. A
// field of a login is copied one by one, so the account ID that the gateway reports never reaches
// the page, and neither does a token or an email, which the gateway never sends.
export async function readGatewayHealth(
  gateway: Gateway | undefined,
): Promise<{ readonly gateway: GatewayHealth; readonly planLogins: PlanLoginsHealth }> {
  if (gateway === undefined) {
    return { gateway: { state: 'off' }, planLogins: { state: 'off' } };
  }

  const [status, logins] = await Promise.all([gateway.readStatus(), gateway.readPlanLogins()]);

  return {
    gateway:
      status.kind === 'ok'
        ? {
            state: 'reachable',
            isLost: status.value.lost,
            routes: Object.entries(status.value.routes).map(([route, entry]) => ({
              route,
              provider: entry.provider,
              isTripped: entry.day.tripped || entry.month.tripped,
            })),
          }
        : { state: 'unreachable' },
    planLogins:
      logins.kind === 'ok'
        ? {
            state: 'read',
            logins: Object.entries(logins.value).map(([route, login]) => ({
              route,
              status: login.status,
              planType: login.planType,
            })),
          }
        : { state: 'unreachable' },
  };
}
