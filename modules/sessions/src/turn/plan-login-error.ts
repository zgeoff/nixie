import { planLogin } from '@heynixie/models';
import { StepFailedError } from '@heynixie/tasks/runner';

// A plan profile whose login the gateway does not hold active. A retry fails the same way until the
// operator signs in, so the step waits for its owner.
export class PlanLoginError extends StepFailedError {
  // what the held read of the gateway's logins showed, which never quotes a token or an email
  readonly problem: string;

  constructor(profileID: string, problem: string) {
    super(planLogin.formatProblem(profileID, problem), {
      reason: planLogin.reason,
      isWaitingForOwner: true,
      causeText: planLogin.cause,
      records: [],
    });

    this.name = 'PlanLoginError';
    this.problem = problem;
  }
}
