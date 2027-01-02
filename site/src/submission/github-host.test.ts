import { afterEach, beforeEach, describe, expect, test } from 'vitest';

import { FakeGitHub } from './fake-github.fixture.ts';
import type { FakeChange, FakeEndpoint } from './fake-github.fixture.ts';
import { createGitHubHost } from './github-host.ts';
import type { GitHubOptions } from './github-host.ts';
import { ApprovalNotAllowedError } from './pull-request-host.ts';
import type { PullRequestHost } from './pull-request-host.ts';

const BOT = 'github-actions[bot]';

let github: FakeGitHub;

let host: PullRequestHost;

beforeEach(async () => {
    github = await FakeGitHub.start();
    host = createHost();
});

afterEach(async () => {
    await github.stop();
});

function createHost(options: Partial<GitHubOptions> = {}): PullRequestHost {
    const { apiUrl, repository, pullRequestNumber, token } = github;

    return createGitHubHost({ apiUrl, repository, pullRequestNumber, token, ...options });
}

async function catchError(promise: Promise<unknown>): Promise<Error> {
    const error: unknown = await promise.then(
        () => undefined,
        (reason: unknown) => reason,
    );
    if (!(error instanceof Error)) throw new Error('Expected a rejection with an Error');

    return error;
}

function createAdditions(count: number): FakeChange[] {
    return Array.from({ length: count }, (_, index) => ({
        status: 'added',
        path: `level/Sam/Level ${index}.json`,
        content: '{}',
    }));
}

describe('readPullRequest', () => {
    test('gives the author, last commit, target branch and number of changed files', async () => {
        github.baseRef = 'release/next';
        const headSha = github.push(createAdditions(2));

        expect(await host.readPullRequest()).toEqual({
            author: 'Sam',
            headSha,
            baseRef: 'release/next',
            changedFileCount: 2,
        });
    });

    test('sees a later push', async () => {
        await host.readPullRequest();
        const headSha = github.push([]);

        expect((await host.readPullRequest()).headSha).toBe(headSha);
    });
});

describe('listChangedFiles', () => {
    test('tells removed files and renames from other changes', async () => {
        github.push([
            { status: 'added', path: 'level/Sam/a.json', content: '1' },
            { status: 'modified', path: 'level/Sam/b.json', content: '2' },
            { status: 'removed', path: 'level/Sam/c.json' },
            { status: 'renamed', path: 'level/Sam/d.json', previousPath: 'level/Alex/d.json', content: '3' },
            { status: 'copied', path: 'level/Sam/e.json', previousPath: 'level/Alex/e.json', content: '4' },
        ]);

        expect(await host.listChangedFiles()).toEqual([
            { path: 'level/Sam/a.json', isRemoved: false },
            { path: 'level/Sam/b.json', isRemoved: false },
            { path: 'level/Sam/c.json', isRemoved: true },
            { path: 'level/Sam/d.json', isRemoved: false, previousPath: 'level/Alex/d.json' },
            { path: 'level/Sam/e.json', isRemoved: false },
        ]);
    });

    test.each([0, 99, 100, 101, 200, 3000])('lists all of %i files', async (count) => {
        const changes = createAdditions(count);
        github.push(changes);

        const files = await host.listChangedFiles();

        expect(files.map(({ path }) => path)).toEqual(changes.map(({ path }) => path));
    });

    test('rejects if there are more files than GitHub lists', async () => {
        github.push(createAdditions(3001));

        await expect(host.listChangedFiles()).rejects.toThrow('3000 of the 3001');
    });
});

describe('listFiles', () => {
    test('lists the files at a commit without their folders, with their size and kind', async () => {
        const headSha = github.push([
            { status: 'added', path: 'level/Sam/a.json', content: 'é' },
            { status: 'added', path: 'run.sh', content: '', mode: '100755' },
            { status: 'added', path: 'level/Sam/link.json', content: 'a.json', mode: '120000' },
            { status: 'added', path: 'level/module', content: '', mode: '160000' },
        ]);

        const sha: unknown = expect.stringMatching(/^[0-9a-f]{40}$/);
        expect(await host.listFiles(headSha)).toEqual([
            { path: 'level/Sam/a.json', sha, size: 2, isRegular: true },
            { path: 'run.sh', sha, size: 0, isRegular: true },
            { path: 'level/Sam/link.json', sha, size: 6, isRegular: false },
            { path: 'level/module', sha, size: 0, isRegular: false },
        ]);
    });

    test.each(['develop', 'release/next', 'fix#50%'])('lists the files on the branch %s', async (branch) => {
        github.setBranch(branch, [{ path: 'README.md', content: 'Hi' }]);

        const files = await host.listFiles(branch);

        expect(files.map(({ path }) => path)).toEqual(['README.md']);
    });

    test('rejects if GitHub leaves out files', async () => {
        github.isTreeTruncated = true;

        await expect(host.listFiles('develop')).rejects.toThrow('every file');
    });
});

describe('readBlob', () => {
    test.each([
        ['no bytes', new Uint8Array()],
        ['every byte, over several lines', Uint8Array.from({ length: 1000 }, (_, index) => index % 256)],
    ])('gives %s unchanged', async (_, content) => {
        github.setBranch('develop', [{ path: 'level/Sam/a.json', content }]);
        const [file] = await host.listFiles('develop');

        expect(await host.readBlob(file?.sha ?? '')).toEqual(content);
    });

    test('rejects an encoding other than Base64', async () => {
        github.answer('GET blob', 200, { content: 'abcd', encoding: 'utf-8' });

        await expect(host.readBlob('abc')).rejects.toThrow('encoding');
    });
});

describe('dismissApprovals', () => {
    test('dismisses every approval by the bot, also on later pages', async () => {
        github.addReview(BOT, 'APPROVED');
        for (let index = 0; index < 100; index++) {
            github.addReview('Alex', 'COMMENTED');
        }
        github.addReview(BOT, 'APPROVED');

        await host.dismissApprovals();

        expect(github.approvals).toEqual([]);
    });

    test('leaves other reviews alone', async () => {
        github.addReview('Alex', 'APPROVED');
        github.addReview(BOT, 'CHANGES_REQUESTED');
        github.addReview(BOT, 'DISMISSED');

        await host.dismissApprovals();

        expect(github.reviews.map(({ state }) => state)).toEqual(['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED']);
    });
});

describe('setComment', () => {
    test('creates a comment with the text after a hidden marker', async () => {
        await host.setComment('**Valid**');

        expect(github.comments).toHaveLength(1);
        expect(github.comments[0]?.author).toBe(BOT);
        expect(github.comments[0]?.body).toMatch(/^<!-- [\w -]+ -->\n\*\*Valid\*\*$/);
    });

    test('updates its comment in a later run, also on a later page', async () => {
        for (let index = 0; index < 100; index++) {
            github.addComment('Alex', 'Nice!');
        }
        await host.setComment('First');

        await createHost().setComment('Second');

        expect(github.comments).toHaveLength(101);
        expect(github.comments.at(-1)?.body).toMatch(/\nSecond$/);
    });

    test('keeps one comment if there are several of its own', async () => {
        await host.setComment('First');
        github.addComment(BOT, github.comments[0]?.body ?? '');

        await host.setComment('Second');

        expect(github.comments.map(({ body }) => body)).toEqual([expect.stringMatching(/\nSecond$/)]);
    });

    test('deletes its comment for undefined', async () => {
        await host.setComment('First');

        await host.setComment(undefined);

        expect(github.comments).toEqual([]);
    });

    test('does nothing for undefined without a comment of its own', async () => {
        await host.setComment(undefined);

        expect(github.comments).toEqual([]);
    });

    test.each(['Second', undefined])('leaves the comments of others alone when setting %s', async (body) => {
        await host.setComment('First');
        const marked = github.comments[0]?.body ?? '';
        github.comments.length = 0;
        const others = [
            github.addComment('Sam', marked),
            github.addComment(null, marked),
            github.addComment(BOT, 'By another workflow'),
            github.addComment(BOT, `> ${marked}`),
        ].map((comment) => ({ ...comment }));

        await host.setComment(body);

        expect(github.comments.slice(0, 4)).toEqual(others);
        expect(github.comments).toHaveLength(body === undefined ? 4 : 5);
    });
});

describe('approve', () => {
    test('approves the given commit, even if it is no longer the last one', async () => {
        const checkedSha = github.headSha;
        github.push([]);

        await host.approve(checkedSha);

        expect(github.approvals.map(({ commitSha }) => commitSha)).toEqual([checkedSha]);
    });

    test('rejects with the name of the setting if Actions may not approve', async () => {
        github.canApprove = false;

        const error = await catchError(host.approve(github.headSha));

        expect(error).toBeInstanceOf(ApprovalNotAllowedError);
        expect(error.message).toContain('Allow GitHub Actions to create and approve pull requests');
        expect(github.approvals).toEqual([]);
    });

    test('gives a normal error for another reason to refuse', async () => {
        const error = await catchError(host.approve('unknown'));

        expect(error).not.toBeInstanceOf(ApprovalNotAllowedError);
        expect(error.message).toContain('422');
    });
});

describe('a failure', () => {
    const calls: [FakeEndpoint, string, () => Promise<unknown>][] = [
        ['GET pull request', 'GET /repos/fbwg-tools/levels/pulls/7', () => host.readPullRequest()],
        ['GET changed files', 'GET /repos/fbwg-tools/levels/pulls/7/files', () => host.listChangedFiles()],
        ['GET tree', 'GET /repos/fbwg-tools/levels/git/trees/develop', () => host.listFiles('develop')],
        ['GET blob', 'GET /repos/fbwg-tools/levels/git/blobs/abc', () => host.readBlob('abc')],
        ['GET reviews', 'GET /repos/fbwg-tools/levels/pulls/7/reviews', () => host.dismissApprovals()],
        ['PUT dismissal', 'PUT /repos/fbwg-tools/levels/pulls/7/reviews/', () => host.dismissApprovals()],
        ['GET comments', 'GET /repos/fbwg-tools/levels/issues/7/comments', () => host.setComment('Hi')],
        ['PATCH comment', 'PATCH /repos/fbwg-tools/levels/issues/comments/', () => host.setComment('Hi')],
        ['DELETE comment', 'DELETE /repos/fbwg-tools/levels/issues/comments/', () => host.setComment(undefined)],
        ['POST review', 'POST /repos/fbwg-tools/levels/pulls/7/reviews', () => host.approve(github.headSha)],
    ];

    test.each(calls)('of %s rejects with the method, path and status', async (endpoint, request, call) => {
        github.addReview(BOT, 'APPROVED');
        await host.setComment('Earlier');
        github.fail(endpoint, 503);

        const { message } = await catchError(call());

        expect(message).toContain(request);
        expect(message).toContain('503');
        expect(message).not.toContain(github.token);
    });

    test('of POST comment rejects with the method, path and status', async () => {
        github.fail('POST comment', 403);

        const { message } = await catchError(host.setComment('Hi'));

        expect(message).toContain('POST /repos/fbwg-tools/levels/issues/7/comments');
        expect(message).toContain('403');
    });

    test('on a later page rejects', async () => {
        github.push(createAdditions(101));
        let requests = 0;
        github.onRequest = (endpoint) => {
            requests++;
            if (requests === 2) {
                github.fail(endpoint);
            }
        };

        await expect(host.listChangedFiles()).rejects.toThrow('500');
    });

    test('is what a redirect counts as, because following it can turn a write into a read', async () => {
        github.answer('POST review', 301, {});

        await expect(host.approve(github.headSha)).rejects.toThrow('301');
    });

    test('to connect rejects with the method and path', async () => {
        await github.stop();

        await expect(host.readPullRequest()).rejects.toThrow('GET /repos/fbwg-tools/levels/pulls/7');

        // So that afterEach has something to stop
        github = await FakeGitHub.start();
    });

    test.each(['wrong-token', 'broken\ntoken'])('never shows the token %j', async (token) => {
        const error = await catchError(createHost({ token }).readPullRequest());

        expect(error.message).toContain('GET /repos/fbwg-tools/levels/pulls/7');
        expect(error.message).not.toContain('token');
        expect(error.cause).toBeUndefined();
    });
});

describe('an unexpected answer', () => {
    const file = { path: 'a', mode: '100644', type: 'blob', sha: 'b' };

    test.each<[string, FakeEndpoint, unknown, () => Promise<unknown>]>([
        ['a pull request that is a list', 'GET pull request', [], () => host.readPullRequest()],
        ['a pull request without an author', 'GET pull request', { user: null }, () => host.readPullRequest()],
        ['changed files that are not a list', 'GET changed files', {}, () => host.listChangedFiles()],
        ['a changed file without a name', 'GET changed files', [{ status: 'added' }], () => host.listChangedFiles()],
        [
            'a rename without the old path',
            'GET changed files',
            [{ filename: 'a', status: 'renamed' }],
            () => host.listChangedFiles(),
        ],
        ['a tree without files', 'GET tree', { truncated: false }, () => host.listFiles('develop')],
        ['a tree that may be cut off', 'GET tree', { tree: [] }, () => host.listFiles('develop')],
        ['a file without a size', 'GET tree', { truncated: false, tree: [file] }, () => host.listFiles('develop')],
        ['a blob without content', 'GET blob', { encoding: 'base64' }, () => host.readBlob('abc')],
        ['a review without a state', 'GET reviews', [{ id: 1, user: null }], () => host.dismissApprovals()],
        ['comments that are null', 'GET comments', null, () => host.setComment('Hi')],
    ])('rejects %s', async (_, endpoint, body, call) => {
        github.answer(endpoint, 200, body);

        await expect(call()).rejects.toThrow('unexpected answer');
        expect(github.comments).toEqual([]);
    });

    test('rejects an answer that is not JSON', async () => {
        github.answer('GET pull request', 200, undefined);

        await expect(host.readPullRequest()).rejects.toThrow('unexpected answer');
    });
});
