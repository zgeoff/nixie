import { match } from 'ts-pattern';
import type { AdminHealth } from '../types';

interface HealthText {
  readonly gateway: string;
  readonly planLogins: readonly string[];
  readonly backup: string;
}

export function formatHealth(health: AdminHealth): HealthText {
  return {
    gateway: formatGateway(health.gateway),
    planLogins: formatPlanLogins(health.planLogins),
    backup: formatBackup(health.backup),
  };
}

function formatGateway(gateway: AdminHealth['gateway']): string {
  return match(gateway)
    .with({ state: 'off' }, () => 'Off: this nixie runs no model gateway.')
    .with({ state: 'unreachable' }, () => 'Not answering: nixie could not reach the gateway.')
    .with({ state: 'reachable' }, (reachable) => {
      const tripped = reachable.routes.filter((route) => route.isTripped);

      if (reachable.isLost) {
        return 'Answering, but it lost its counts. Check the spending page.';
      }

      return tripped.length === 0
        ? 'Answering, and no route is at its limit.'
        : `Answering. At its limit: ${tripped.map((route) => route.route).join(', ')}.`;
    })
    .exhaustive();
}

function formatPlanLogins(planLogins: AdminHealth['planLogins']): readonly string[] {
  return match(planLogins)
    .with({ state: 'off' }, () => ['Off: this nixie runs no model gateway.'])
    .with({ state: 'unreachable' }, () => ['Not answering: nixie could not reach the gateway.'])
    .with({ state: 'read' }, (read) =>
      read.logins.length === 0
        ? ['No plan route holds a login.']
        : read.logins.map(formatPlanLogin),
    )
    .exhaustive();
}

type PlanLogin = Extract<AdminHealth['planLogins'], { readonly state: 'read' }>['logins'][number];

function formatPlanLogin(login: PlanLogin): string {
  const plan = login.planType === null ? '' : ` (${login.planType})`;

  return match(login.status)
    .with('active', () => `${login.route}${plan}: signed in`)
    .with('failing', () => `${login.route}${plan}: failing`)
    .with('needs_login', () => `${login.route}${plan}: needs a new sign-in`)
    .exhaustive();
}

function formatBackup(backup: AdminHealth['backup']): string {
  return match(backup)
    .with({ state: 'off' }, () => 'Off: this nixie keeps no backups.')
    .with({ state: 'on' }, (on) =>
      on.lastGoodAt === null
        ? 'No backup has reached the repository yet.'
        : `Last good backup: ${on.lastGoodAt.toISOString().slice(0, 16).replace('T', ' ')} UTC.`,
    )
    .exhaustive();
}
