import type { PullRequestHost } from './pull-request-host.ts';

export interface GitHubOptions {
    readonly apiUrl: string;
    /** As `<owner>/<name>`. */
    readonly repository: string;
    readonly pullRequestNumber: number;
    readonly token: string;
}

/** Creates a host that talks to GitHub's REST API about one pull request. */
export function createGitHubHost(options: GitHubOptions): PullRequestHost {
    void options;

    throw new Error('Not implemented yet');
}
