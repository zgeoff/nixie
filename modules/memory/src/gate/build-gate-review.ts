import type { JSONObject } from '@heynixie/log/records';
import type { QuoteEvidence } from '../types';
import type { ContentGateResult, ReviewReason } from './gate-context';

export interface GateReviewDetail {
  readonly checks: JSONObject;
  readonly evidence?: QuoteEvidence;
  readonly checkerReason?: string;
}

export function buildGateReview(reason: ReviewReason, detail: GateReviewDetail): ContentGateResult {
  return {
    status: 'review',
    reason,
    evidence: detail.evidence ?? null,
    checks: detail.checks,
    checkerReason: detail.checkerReason ?? null,
  };
}
