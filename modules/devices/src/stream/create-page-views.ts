import type { Clock } from '@heynixie/clock';
import type { ContractInputs, PageData } from '@heynixie/contract';

type Report = ContractInputs['devices']['pageStatus'];

interface Placement {
  readonly region: string;
  readonly shown: string;
  readonly instance: string;
  readonly revision: string;
  readonly inputs: Record<string, PageData>;
  readonly untilMs: number | null;
}

export interface ReportedView {
  readonly device: string;
  readonly region: string;
  readonly shown: string;
  readonly revision: string;
  readonly inputs: Record<string, PageData>;
  readonly handlers: NonNullable<Report['status']>['handlers'];
  readonly reportedAtMs: number;
}

export interface PageTarget {
  readonly id: string;
  readonly inputKey: string;
}

interface Page {
  readonly target: PageTarget;
  readonly placement: Placement;
  readonly views: Map<string, ReportedView>;
}

export interface PageViews {
  readonly track: (placements: readonly Placement[]) => ReadonlyMap<string, PageTarget>;
  readonly record: (report: Report) => boolean;
  readonly read: (instance: string) => ReportedView[];
}

// Several tabs can share a single device stream. A tab that crashes cannot report its unmount.
const maxViewsPerPage = 16;

export function createPageViews(device: string, clock: Clock): PageViews {
  const pages = new Map<string, Page>();

  return {
    track: (placements) => {
      const current = new Map<string, PageTarget>();

      for (const placement of placements) {
        const previous = pages.get(placement.region);
        const same = previous?.placement.shown === placement.shown;

        const target = {
          id: same ? previous.target.id : crypto.randomUUID(),
          inputKey:
            same && JSON.stringify(previous.placement.inputs) === JSON.stringify(placement.inputs)
              ? previous.target.inputKey
              : crypto.randomUUID(),
        };

        const views = same ? previous.views : new Map<string, ReportedView>();

        pages.set(placement.region, { target, placement, views });
        current.set(placement.region, target);
      }

      for (const region of pages.keys()) {
        if (!current.has(region)) {
          pages.delete(region);
        }
      }

      return current;
    },
    record: (report) => {
      const page = [...pages.values()].find((entry) => entry.target.id === report.page);
      const nowMs = clock.now();

      if (!page || !isActive(page, nowMs)) {
        return false;
      }

      if (report.status === null) {
        page.views.delete(report.view);

        return true;
      }

      if (report.status.inputKey !== page.target.inputKey) {
        return false;
      }

      removeExpiredViews(page, nowMs);

      if (page.views.size >= maxViewsPerPage && !page.views.has(report.view)) {
        return false;
      }

      page.views.set(report.view, {
        device,
        region: page.placement.region,
        shown: page.placement.shown,
        revision: page.placement.revision,
        inputs: page.placement.inputs,
        handlers: [...new Set(report.status.handlers)],
        reportedAtMs: nowMs,
      });

      return true;
    },
    read: (instance) => {
      const views: ReportedView[] = [];
      const nowMs = clock.now();

      for (const page of pages.values()) {
        if (page.placement.instance === instance && isActive(page, nowMs)) {
          removeExpiredViews(page, nowMs);

          views.push(...page.views.values());
        }
      }

      return views;
    },
  };
}

function isActive(page: Page, nowMs: number) {
  return page.placement.untilMs === null || page.placement.untilMs > nowMs;
}

const maxReportAgeMs = 120_000;

function removeExpiredViews(page: Page, nowMs: number) {
  for (const [view, report] of page.views) {
    if (nowMs - report.reportedAtMs >= maxReportAgeMs) {
      page.views.delete(view);
    }
  }
}
