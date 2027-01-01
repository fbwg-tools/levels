import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage, Server } from 'node:http';
import type { AddressInfo } from 'node:net';

const BOT = 'github-actions[bot]';

const DEFAULT_PAGE_SIZE = 30;

const MAX_PAGE_SIZE = 100;

const MAX_LISTED_FILES = 3000;

const MAX_COMMENT_LENGTH = 65_536;

const BASE64_LINE = /.{1,60}/g;

/** The endpoints that the fake answers, below `/repos/<owner>/<name>`. */
const ENDPOINTS = {
    'GET pull request': ['GET', /^\/pulls\/(\d+)$/],
    'GET changed files': ['GET', /^\/pulls\/(\d+)\/files$/],
    'GET reviews': ['GET', /^\/pulls\/(\d+)\/reviews$/],
    'POST review': ['POST', /^\/pulls\/(\d+)\/reviews$/],
    'PUT dismissal': ['PUT', /^\/pulls\/(\d+)\/reviews\/(\d+)\/dismissals$/],
    'GET tree': ['GET', /^\/git\/trees\/([^/]+)$/],
    'GET blob': ['GET', /^\/git\/blobs\/([^/]+)$/],
    'GET comments': ['GET', /^\/issues\/(\d+)\/comments$/],
    'POST comment': ['POST', /^\/issues\/(\d+)\/comments$/],
    'PATCH comment': ['PATCH', /^\/issues\/comments\/(\d+)$/],
    'DELETE comment': ['DELETE', /^\/issues\/comments\/(\d+)$/],
} as const satisfies Record<string, readonly [method: string, path: RegExp]>;

export type FakeEndpoint = keyof typeof ENDPOINTS;

export interface FakeFile {
    readonly path: string;
    readonly content: Uint8Array | string;
    /** A regular file by default. `120000` is a symbolic link and `160000` a submodule. */
    readonly mode?: '100644' | '100755' | '120000' | '160000';
}

export type FakeChange =
    | ({ readonly status: 'added' | 'modified' | 'changed' } & FakeFile)
    | ({ readonly status: 'renamed' | 'copied'; readonly previousPath: string } & FakeFile)
    | { readonly status: 'removed'; readonly path: string };

export interface FakeReview {
    readonly id: number;
    readonly author: string;
    readonly commitSha: string;
    state: 'APPROVED' | 'CHANGES_REQUESTED' | 'COMMENTED' | 'DISMISSED';
}

export interface FakeComment {
    readonly id: number;
    /** Null for an account that was deleted. */
    readonly author: string | null;
    body: string;
}

interface Answer {
    readonly status: number;
    readonly body?: unknown;
}

/**
 * A small GitHub with one repository and one pull request, which listens on a real port.
 * It keeps its state between requests, and a test may read and change that at any time.
 */
export class FakeGitHub {
    /** What `GITHUB_REPOSITORY` has to be. */
    readonly repository = 'fbwg-tools/levels';
    /** The only pull request there is. Any other number is not found. */
    readonly pullRequestNumber = 7;
    /** Requests with another token are refused. */
    readonly token = 'fake-token-that-must-stay-secret';

    /** Who opened the pull request. */
    author = 'Sam';
    /** The target branch. Changing it leaves the changed files as they were pushed. */
    baseRef = 'develop';
    /** Whether the repository setting that lets Actions approve is on. */
    canApprove = true;
    /** Whether GitHub says that it left out a part of every tree. */
    isTreeTruncated = false;
    /** Overrides the number of changed files that the pull request says it has. */
    changedFileCount: number | undefined;
    /** Runs before each request is answered, for example to push in the middle of a check. */
    onRequest: ((endpoint: FakeEndpoint) => void) | undefined;

    /** Every review, from old to new, also by others and dismissed ones. */
    readonly reviews: FakeReview[] = [];
    /** Every comment that isn't deleted, from old to new, also by others. */
    readonly comments: FakeComment[] = [];

    #headSha = '';
    #changes: readonly FakeChange[] = [];
    #nextId = 1;
    readonly #trees = new Map<string, readonly FakeFile[]>();
    readonly #blobs = new Map<string, Uint8Array>();
    readonly #answers = new Map<FakeEndpoint, Answer>();
    readonly #server: Server;

    private constructor() {
        this.#server = createServer((request, response) => {
            void this.#handle(request).then(({ status, body }) => {
                response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
                response.end(body === undefined ? undefined : JSON.stringify(body));
            });
        });

        this.setBranch(this.baseRef, []);
        this.push([]);
    }

    /** Starts a GitHub with an empty `develop` and a pull request without changes. */
    static async start(): Promise<FakeGitHub> {
        const github = new FakeGitHub();
        await new Promise<void>((resolve) => github.#server.listen(0, '127.0.0.1', resolve));

        return github;
    }

    /** Stops listening, and closes connections that are still open. */
    async stop(): Promise<void> {
        await new Promise<void>((resolve) => {
            this.#server.close(() => resolve());
            this.#server.closeAllConnections();
        });
    }

    /** What `GITHUB_API_URL` has to be. */
    get apiUrl(): string {
        // The address is only text for a pipe, and null when the server doesn't listen
        const { port } = this.#server.address() as AddressInfo;

        return `http://127.0.0.1:${port}`;
    }

    /** The last commit that was pushed to the pull request. */
    get headSha(): string {
        return this.#headSha;
    }

    /** The reviews by the bot that approve and aren't dismissed. */
    get approvals(): readonly FakeReview[] {
        return this.reviews.filter(({ author, state }) => author === BOT && state === 'APPROVED');
    }

    /** Replaces every file on a branch. The pull request keeps the files it was pushed with. */
    setBranch(name: string, files: readonly FakeFile[]): void {
        this.#setTree(name, files);
    }

    /**
     * Pushes a new commit, after which the pull request changes exactly this,
     * compared with its target branch as it is now. Returns the new commit.
     */
    push(changes: readonly FakeChange[]): string {
        const files = new Map(this.#trees.get(this.baseRef)?.map((file) => [file.path, file]));
        for (const change of changes) {
            if (change.status === 'removed') {
                files.delete(change.path);
            }
            if (change.status === 'renamed') {
                files.delete(change.previousPath);
            }
        }

        for (const change of changes) {
            if (change.status !== 'removed') {
                files.set(change.path, change);
            }
        }

        this.#headSha = randomBytes(20).toString('hex');
        this.#changes = changes;
        this.#setTree(this.#headSha, [...files.values()]);

        return this.#headSha;
    }

    /** Adds a review as if someone wrote it on GitHub, by default of the last commit. */
    addReview(author: string, state: FakeReview['state'], commitSha = this.#headSha): FakeReview {
        const review = { id: this.#nextId++, author, state, commitSha };
        this.reviews.push(review);

        return review;
    }

    /** Adds a comment as if someone wrote it on GitHub. */
    addComment(author: string | null, body: string): FakeComment {
        const comment = { id: this.#nextId++, author, body };
        this.comments.push(comment);

        return comment;
    }

    /** Makes an endpoint fail, without doing anything, until `restore`. */
    fail(endpoint: FakeEndpoint, status = 500): void {
        this.answer(endpoint, status, { message: 'Told to fail', status: String(status) });
    }

    /** Makes an endpoint give a fixed answer, without doing anything, until `restore`. */
    answer(endpoint: FakeEndpoint, status: number, body: unknown): void {
        this.#answers.set(endpoint, { status, body });
    }

    /** Undoes every `fail` and `answer`. */
    restore(): void {
        this.#answers.clear();
    }

    #setTree(ref: string, files: readonly FakeFile[]): void {
        this.#trees.set(ref, files);
        for (const file of files) {
            this.#blobs.set(hashFile(file), toBytes(file.content));
        }
    }

    async #handle(request: IncomingMessage): Promise<Answer> {
        const url = new URL(request.url ?? '/', 'http://localhost');
        const body = await readBody(request);

        if (request.headers.authorization !== `Bearer ${this.token}`) return refuse(401, 'Bad credentials');
        if (!request.headers['user-agent']) return refuse(403, 'User-Agent is missing');
        if (request.headers.accept !== 'application/vnd.github+json') return refuse(415, 'Unsupported Accept');

        const prefix = `/repos/${this.repository}`;
        if (!url.pathname.startsWith(prefix)) return refuse(404, 'Not Found');

        const path = url.pathname.slice(prefix.length);
        for (const endpoint of Object.keys(ENDPOINTS) as FakeEndpoint[]) {
            const [method, pattern] = ENDPOINTS[endpoint];
            const match = pattern.exec(path);
            if (request.method !== method || !match) continue;

            this.onRequest?.(endpoint);

            const parameters = match.slice(1).map(decodeURIComponent);

            return this.#answers.get(endpoint) ?? this.#respond(endpoint, parameters, url.searchParams, body);
        }

        return refuse(404, 'Not Found');
    }

    #respond(
        endpoint: FakeEndpoint,
        [target = '', reviewId = '']: readonly string[],
        query: URLSearchParams,
        body: Record<string, unknown>,
    ): Answer {
        const isAboutNumber =
            !endpoint.endsWith('tree') && !endpoint.endsWith('blob') && !/PATCH|DELETE/.test(endpoint);
        if (isAboutNumber && Number(target) !== this.pullRequestNumber) return refuse(404, 'Not Found');

        switch (endpoint) {
            case 'GET pull request':
                return { status: 200, body: this.#describePullRequest() };
            case 'GET changed files':
                return paginate(this.#changes.slice(0, MAX_LISTED_FILES).map(describeChange), query);
            case 'GET reviews':
                return paginate(this.reviews.map(describeReview), query);
            case 'POST review':
                return this.#createReview(body);
            case 'PUT dismissal':
                return this.#dismissReview(Number(reviewId), body);
            case 'GET tree':
                return this.#describeTree(target, query.has('recursive'));
            case 'GET blob':
                return this.#describeBlob(target);
            case 'GET comments':
                return paginate(this.comments.map(describeComment), query);
            case 'POST comment':
                if (!isCommentBody(body.body)) return refuse(422, 'Validation Failed');

                return { status: 201, body: describeComment(this.addComment(BOT, body.body)) };
            case 'PATCH comment':
                return this.#updateComment(Number(target), body);
            case 'DELETE comment':
                return this.#deleteComment(Number(target));
        }
    }

    #describePullRequest(): unknown {
        return {
            number: this.pullRequestNumber,
            state: 'open',
            user: { login: this.author, type: 'User' },
            head: { ref: 'my-level', sha: this.#headSha },
            base: { ref: this.baseRef },
            changed_files: this.changedFileCount ?? this.#changes.length,
        };
    }

    #createReview({ event, commit_id: commitSha }: Record<string, unknown>): Answer {
        if (event !== 'APPROVE') return refuse(422, 'The fake only knows approvals');
        if (typeof commitSha !== 'string' || !this.#trees.has(commitSha)) return refuse(422, 'Unknown commit');

        if (!this.canApprove) {
            return {
                status: 422,
                body: {
                    message: 'Unprocessable Entity',
                    errors: ['GitHub Actions is not permitted to approve pull requests.'],
                    status: '422',
                },
            };
        }

        return { status: 200, body: describeReview(this.addReview(BOT, 'APPROVED', commitSha)) };
    }

    #dismissReview(id: number, { message }: Record<string, unknown>): Answer {
        const review = this.reviews.find((candidate) => candidate.id === id);
        if (!review) return refuse(404, 'Not Found');
        if (typeof message !== 'string' || message === '') return refuse(422, 'A message is required');

        const canDismiss = review.state === 'APPROVED' || review.state === 'CHANGES_REQUESTED';
        if (!canDismiss) return refuse(422, 'Can not dismiss this review');

        review.state = 'DISMISSED';

        return { status: 200, body: describeReview(review) };
    }

    #describeTree(ref: string, isRecursive: boolean): Answer {
        const files = this.#trees.get(ref);
        if (!files) return refuse(404, 'Not Found');
        if (!isRecursive) return refuse(422, 'The fake only knows recursive trees');

        const folders = new Set(files.flatMap(({ path }) => listFolders(path)));
        const tree = [
            ...[...folders].map((path) => ({ path, mode: '040000', type: 'tree', sha: hash(path) })),
            ...files.map(describeFile),
        ];

        return { status: 200, body: { sha: hash(ref), tree, truncated: this.isTreeTruncated } };
    }

    #describeBlob(sha: string): Answer {
        const content = this.#blobs.get(sha);
        if (!content) return refuse(404, 'Not Found');

        // GitHub breaks the text into lines
        const lines = Buffer.from(content).toString('base64').match(BASE64_LINE) ?? [];
        const text = lines.map((line) => `${line}\n`).join('');

        return { status: 200, body: { sha, size: content.length, encoding: 'base64', content: text } };
    }

    #updateComment(id: number, { body }: Record<string, unknown>): Answer {
        const comment = this.comments.find((candidate) => candidate.id === id);
        if (!comment) return refuse(404, 'Not Found');
        if (!isCommentBody(body)) return refuse(422, 'Validation Failed');

        comment.body = body;

        return { status: 200, body: describeComment(comment) };
    }

    #deleteComment(id: number): Answer {
        const index = this.comments.findIndex((candidate) => candidate.id === id);
        if (index === -1) return refuse(404, 'Not Found');

        this.comments.splice(index, 1);

        return { status: 204 };
    }
}

function refuse(status: number, message: string): Answer {
    return { status, body: { message, status: String(status) } };
}

function paginate(items: readonly unknown[], query: URLSearchParams): Answer {
    const size = Math.min(Number(query.get('per_page') ?? DEFAULT_PAGE_SIZE), MAX_PAGE_SIZE);
    const start = (Number(query.get('page') ?? 1) - 1) * size;

    return { status: 200, body: items.slice(start, start + size) };
}

function describeChange(change: FakeChange): unknown {
    return {
        filename: change.path,
        status: change.status,
        sha: change.status === 'removed' ? hash(change.path) : hashFile(change),
        ...('previousPath' in change && { previous_filename: change.previousPath }),
    };
}

function describeFile(file: FakeFile): unknown {
    const { path, content, mode = '100644' } = file;
    const sha = hashFile(file);
    if (mode === '160000') return { path, mode, type: 'commit', sha };

    return { path, mode, type: 'blob', sha, size: toBytes(content).length };
}

function describeReview({ id, author, state, commitSha }: FakeReview): unknown {
    return { id, user: { login: author }, body: '', state, commit_id: commitSha };
}

function describeComment({ id, author, body }: FakeComment): unknown {
    return { id, user: author === null ? null : { login: author }, body };
}

function isCommentBody(body: unknown): body is string {
    return typeof body === 'string' && body.trim() !== '' && body.length <= MAX_COMMENT_LENGTH;
}

function listFolders(path: string): string[] {
    const parts = path.split('/').slice(0, -1);

    return parts.map((_, index) => parts.slice(0, index + 1).join('/'));
}

function toBytes(content: Uint8Array | string): Uint8Array {
    return typeof content === 'string' ? new TextEncoder().encode(content) : content;
}

/** Hashes a file in the same way as Git. */
function hashFile({ content }: FakeFile): string {
    const bytes = toBytes(content);

    return createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
}

function hash(text: string): string {
    return createHash('sha1').update(text).digest('hex');
}

async function readBody(request: IncomingMessage): Promise<Record<string, unknown>> {
    const chunks: Buffer[] = [];
    for await (const chunk of request) {
        chunks.push(chunk as Buffer);
    }

    if (chunks.length === 0) return {};

    return JSON.parse(Buffer.concat(chunks).toString()) as Record<string, unknown>;
}
