import { ApprovalNotAllowedError } from './pull-request-host.ts';
import type { ChangedFile, PullRequest, PullRequestHost, TreeFile } from './pull-request-host.ts';

const BOT = 'github-actions[bot]';

/** Starts the bot's comment, so that a later run finds it. GitHub doesn't show it. */
const COMMENT_MARKER = '<!-- fbwg-levels validation -->';

const PAGE_SIZE = 100;

/** GitHub lists no more changed files than this, and doesn't say so. */
const MAX_LISTED_FILES = 3000;

/** The modes of a normal and an executable file in Git. */
const REGULAR_MODES: readonly string[] = ['100644', '100755'];

const APPROVAL_REFUSAL = /not permitted to (create or )?approve pull requests/i;

export interface GitHubOptions {
    readonly apiUrl: string;
    /** As `<owner>/<name>`. */
    readonly repository: string;
    readonly pullRequestNumber: number;
    readonly token: string;
}

/** Creates a host that talks to GitHub's REST API about one pull request. */
export function createGitHubHost(options: GitHubOptions): PullRequestHost {
    return new GitHubHost(options);
}

/** GitHub answered with a status that isn't a success. */
class GitHubStatusError extends Error {
    readonly status: number;
    /** From GitHub, so not safe to print. */
    readonly body: string;

    constructor(request: string, status: number, body: string) {
        super(`GitHub answered ${request} with status ${status}`);
        this.status = status;
        this.body = body;
    }
}

class GitHubHost implements PullRequestHost {
    readonly #options: GitHubOptions;
    readonly #pullPath: string;

    constructor(options: GitHubOptions) {
        this.#options = options;
        this.#pullPath = `/pulls/${options.pullRequestNumber}`;
    }

    async readPullRequest(): Promise<PullRequest> {
        const pullRequest = toRecord(await this.#get(this.#pullPath));

        return {
            author: readString(toRecord(pullRequest.user), 'login'),
            headSha: readString(toRecord(pullRequest.head), 'sha'),
            baseRef: readString(toRecord(pullRequest.base), 'ref'),
            changedFileCount: readWholeNumber(pullRequest, 'changed_files'),
        };
    }

    async listChangedFiles(): Promise<readonly ChangedFile[]> {
        const files = (await this.#getPages(`${this.#pullPath}/files`)).map(toChangedFile);
        if (files.length < MAX_LISTED_FILES) return files;

        const { changedFileCount } = await this.readPullRequest();
        if (changedFileCount > files.length) {
            throw new Error(`GitHub lists only ${files.length} of the ${changedFileCount} changed files`);
        }

        return files;
    }

    async listFiles(ref: string): Promise<readonly TreeFile[]> {
        const { tree, truncated } = toRecord(await this.#get(`/git/trees/${encodeURIComponent(ref)}?recursive=1`));
        if (truncated === true) throw new Error('The repository is too large for GitHub to list every file');
        if (truncated !== false) throw createUnexpectedAnswerError('"truncated" is not a boolean');

        return toList(tree)
            .map(toRecord)
            .filter(({ type }) => type !== 'tree')
            .map(toTreeFile);
    }

    async readBlob(sha: string): Promise<Uint8Array> {
        const blob = toRecord(await this.#get(`/git/blobs/${encodeURIComponent(sha)}`));
        if (blob.encoding !== 'base64') throw createUnexpectedAnswerError('the encoding of a blob is not Base64');

        return new Uint8Array(Buffer.from(readString(blob, 'content'), 'base64'));
    }

    async dismissApprovals(): Promise<void> {
        const reviews = (await this.#getPages(`${this.#pullPath}/reviews`)).map(toRecord);
        const approvals = reviews.filter((review) => readString(review, 'state') === 'APPROVED' && isByBot(review));

        for (const approval of approvals) {
            await this.#request('PUT', `${this.#pullPath}/reviews/${readWholeNumber(approval, 'id')}/dismissals`, {
                message: 'The pull request is being checked again.',
            });
        }
    }

    async setComment(body: string | undefined): Promise<void> {
        const commentsPath = `/issues/${this.#options.pullRequestNumber}/comments`;
        const comments = (await this.#getPages(commentsPath)).map(toRecord);
        const ownPaths = comments
            .filter((comment) => isByBot(comment) && readString(comment, 'body').startsWith(COMMENT_MARKER))
            .map((comment) => `/issues/comments/${readWholeNumber(comment, 'id')}`);

        if (body === undefined) {
            await this.#deleteAll(ownPaths);
            return;
        }

        const content = { body: `${COMMENT_MARKER}\n${body}` };
        // Two runs at the same time can each have created one
        const [keptPath, ...extraPaths] = ownPaths;

        if (keptPath === undefined) {
            await this.#request('POST', commentsPath, content);
        } else {
            await this.#request('PATCH', keptPath, content);
        }

        await this.#deleteAll(extraPaths);
    }

    async approve(commitSha: string): Promise<void> {
        try {
            await this.#request('POST', `${this.#pullPath}/reviews`, { event: 'APPROVE', commit_id: commitSha });
        } catch (error) {
            const isNotAllowed =
                error instanceof GitHubStatusError && error.status === 422 && APPROVAL_REFUSAL.test(error.body);
            if (!isNotAllowed) throw error;

            throw new ApprovalNotAllowedError(
                'GitHub Actions may not approve pull requests in this repository. A maintainer has to turn on ' +
                    '"Allow GitHub Actions to create and approve pull requests" in its settings, under Actions > General.',
            );
        }
    }

    async #deleteAll(paths: readonly string[]): Promise<void> {
        for (const path of paths) {
            await this.#request('DELETE', path);
        }
    }

    async #getPages(path: string): Promise<unknown[]> {
        const items: unknown[] = [];

        for (let page = 1; ; page++) {
            const pageItems = toList(await this.#get(`${path}?per_page=${PAGE_SIZE}&page=${page}`));
            items.push(...pageItems);
            if (pageItems.length < PAGE_SIZE) return items;
        }
    }

    async #get(path: string): Promise<unknown> {
        const text = await this.#request('GET', path);

        try {
            return JSON.parse(text) as unknown;
        } catch {
            throw createUnexpectedAnswerError('it is not JSON');
        }
    }

    /** Gives the text of a successful answer. No error it throws holds the token. */
    async #request(method: string, path: string, body?: unknown): Promise<string> {
        const { apiUrl, repository, token } = this.#options;
        const fullPath = `/repos/${repository}${path}`;
        const request = `${method} ${fullPath}`;

        let response: Response;
        let text: string;
        try {
            response = await fetch(`${apiUrl}${fullPath}`, {
                method,
                headers: {
                    Accept: 'application/vnd.github+json',
                    Authorization: `Bearer ${token}`,
                    'User-Agent': 'level-validation',
                    ...(body !== undefined && { 'Content-Type': 'application/json' }),
                },
                body: body === undefined ? null : JSON.stringify(body),
                // Following one can turn a write into a read, which would look like a success
                redirect: 'manual',
            });
            text = await response.text();
        } catch (error) {
            // The original error can quote the token, and Node prints a cause
            // eslint-disable-next-line preserve-caught-error
            throw new Error(`Could not reach GitHub for ${request}${describeErrorCode(error)}`);
        }

        if (!response.ok) throw new GitHubStatusError(request, response.status, text);

        return text;
    }
}

function toChangedFile(value: unknown): ChangedFile {
    const file = toRecord(value);
    const path = readString(file, 'filename');
    const status = readString(file, 'status');
    if (status !== 'renamed') return { path, isRemoved: status === 'removed' };

    return { path, isRemoved: false, previousPath: readString(file, 'previous_filename') };
}

function toTreeFile(entry: Record<string, unknown>): TreeFile {
    return {
        path: readString(entry, 'path'),
        sha: readString(entry, 'sha'),
        // A submodule is a commit, which has no size
        size: entry.type === 'commit' ? 0 : readWholeNumber(entry, 'size'),
        isRegular: REGULAR_MODES.includes(readString(entry, 'mode')),
    };
}

/** Whether the bot wrote a review or comment. The user is null if the account was deleted. */
function isByBot({ user }: Record<string, unknown>): boolean {
    return user !== null && readString(toRecord(user), 'login') === BOT;
}

function toRecord(value: unknown): Record<string, unknown> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        throw createUnexpectedAnswerError('something is not an object');
    }

    return value as Record<string, unknown>;
}

function toList(value: unknown): unknown[] {
    if (!Array.isArray(value)) throw createUnexpectedAnswerError('something is not a list');

    return value as unknown[];
}

function readString(record: Record<string, unknown>, key: string): string {
    const value = record[key];
    if (typeof value !== 'string') throw createUnexpectedAnswerError(`"${key}" is not text`);

    return value;
}

function readWholeNumber(record: Record<string, unknown>, key: string): number {
    const value = record[key];
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
        throw createUnexpectedAnswerError(`"${key}" is not a whole number`);
    }

    return value;
}

function createUnexpectedAnswerError(reason: string): Error {
    return new Error(`GitHub gave an unexpected answer: ${reason}`);
}

/** Gives a code such as `ECONNREFUSED`, which `fetch` puts in the cause. */
function describeErrorCode(error: unknown): string {
    const cause = error instanceof Error ? error.cause : undefined;
    if (!(cause instanceof Error) || !('code' in cause) || typeof cause.code !== 'string') return '';

    return ` (${cause.code})`;
}
