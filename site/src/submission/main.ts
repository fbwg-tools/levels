import { checkPullRequest } from './check-pull-request.ts';
import { createGitHubHost } from './github-host.ts';
import type { GitHubOptions } from './github-host.ts';
import type { Verdict } from './verdict.ts';

const SUMMARIES: Readonly<Record<Verdict, string>> = {
    approved: 'Approved: the levels are valid.',
    invalid: 'Invalid: there are errors. The comment on the pull request lists them.',
    'needs-a-look': 'Needs a look: there are no errors, but a maintainer has to look.',
    'no-levels': 'No levels: there is nothing to check.',
};

function readOptions(): GitHubOptions {
    const pullRequestNumber = Number(readVariable('PULL_REQUEST_NUMBER'));
    if (!Number.isSafeInteger(pullRequestNumber) || pullRequestNumber < 1) {
        throw new Error('PULL_REQUEST_NUMBER is not a whole number of 1 or more');
    }

    return {
        apiUrl: readVariable('GITHUB_API_URL'),
        repository: readVariable('GITHUB_REPOSITORY'),
        pullRequestNumber,
        token: readVariable('GITHUB_TOKEN'),
    };
}

function readVariable(name: string): string {
    const value = process.env[name];
    if (!value) throw new Error(`The environment variable ${name} is missing`);

    return value;
}

// Only the exit code is set, because process.exit() can cut off output that is still being written
try {
    const verdict = await checkPullRequest(createGitHubHost(readOptions()));

    console.log(SUMMARIES[verdict]);
    if (verdict === 'invalid') {
        process.exitCode = 1;
    }
} catch (error) {
    // Says nothing about the levels, because the check didn't get that far
    console.error(`The check failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
}
