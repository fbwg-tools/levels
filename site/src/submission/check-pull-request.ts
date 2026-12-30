import type { PullRequestHost } from './pull-request-host.ts';
import type { Verdict } from './verdict.ts';

/** Checks the levels in a pull request, and comments on and approves it accordingly. */
export async function checkPullRequest(host: PullRequestHost): Promise<Verdict> {
    void host;

    throw new Error('Not implemented yet');
}
