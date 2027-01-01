import { describe, expect, test } from 'vitest';

import { createMinimalLevel, encodeLevel } from '../validation/minimal-level.fixture.ts';
import { checkPullRequest } from './check-pull-request.ts';
import { ApprovalNotAllowedError } from './pull-request-host.ts';
import type { ChangedFile, PullRequest, PullRequestHost, TreeFile } from './pull-request-host.ts';

const LEVEL = encodeLevel(createMinimalLevel());

const LEVEL_SHA = 'blob-of-a-valid-level';

const EARLIER_COMMENT = 'The result of an earlier push';

/** A pull request by Sam into `develop`, held in memory. */
class InMemoryHost implements PullRequestHost {
    pullRequest: PullRequest;
    changedFiles: readonly ChangedFile[];
    comment: string | undefined = EARLIER_COMMENT;
    approvals: string[] = ['earlier-commit'];

    /** Runs just before a method does its work. It can change the pull request, or throw to let the method fail. */
    readonly before: Partial<Record<keyof PullRequestHost, () => void>> = {};

    readonly #trees = new Map<string, readonly TreeFile[]>();

    constructor(changedFiles: readonly ChangedFile[], basePaths: readonly string[] = []) {
        this.changedFiles = changedFiles;
        this.pullRequest = {
            author: 'Sam',
            headSha: 'head-1',
            baseRef: 'develop',
            changedFileCount: changedFiles.length,
        };

        const headPaths = new Set(basePaths);
        for (const { path, isRemoved, previousPath } of changedFiles) {
            if (previousPath !== undefined) {
                headPaths.delete(previousPath);
            }

            if (isRemoved) {
                headPaths.delete(path);
            } else {
                headPaths.add(path);
            }
        }

        this.setTree('develop', basePaths);
        this.setTree('head-1', [...headPaths]);
    }

    setTree(ref: string, paths: readonly string[]): void {
        const files = paths.map((path) => ({ path, sha: LEVEL_SHA, size: LEVEL.byteLength, isRegular: true }));
        this.#trees.set(ref, files);
    }

    push(headSha: string): void {
        this.pullRequest = { ...this.pullRequest, headSha };
    }

    async readPullRequest(): Promise<PullRequest> {
        this.before.readPullRequest?.();
        return this.pullRequest;
    }

    async listChangedFiles(): Promise<readonly ChangedFile[]> {
        this.before.listChangedFiles?.();
        return this.changedFiles;
    }

    async listFiles(ref: string): Promise<readonly TreeFile[]> {
        this.before.listFiles?.();

        const files = this.#trees.get(ref);
        if (files === undefined) throw new Error(`No such ref: ${ref}`);

        return files;
    }

    async readBlob(sha: string): Promise<Uint8Array> {
        this.before.readBlob?.();
        if (sha !== LEVEL_SHA) throw new Error(`No such blob: ${sha}`);

        return LEVEL;
    }

    async dismissApprovals(): Promise<void> {
        this.before.dismissApprovals?.();
        this.approvals = [];
    }

    async setComment(body: string | undefined): Promise<void> {
        this.before.setComment?.();
        this.comment = body;
    }

    async approve(commitSha: string): Promise<void> {
        this.before.approve?.();
        this.approvals.push(commitSha);
    }
}

function changed(path: string): ChangedFile {
    return { path, isRemoved: false };
}

function removed(path: string): ChangedFile {
    return { path, isRemoved: true };
}

function renamed(previousPath: string, path: string): ChangedFile {
    return { path, isRemoved: false, previousPath };
}

function createLevelChanges(count: number): ChangedFile[] {
    return Array.from({ length: count }, (_, index) => changed(`level/Sam/Level ${index}.json`));
}

describe('a pull request with only valid levels of the author', () => {
    test.each([
        { name: 'adds a level', changes: [changed('level/Sam/New.json')] },
        { name: 'updates a level', changes: [changed('level/Sam/Old.json')] },
        { name: 'deletes a level', changes: [removed('level/Sam/Old.json')] },
        { name: 'renames a level', changes: [renamed('level/Sam/Old.json', 'level/Sam/New.json')] },
        { name: 'changes only capitals in a name', changes: [renamed('level/Sam/Old.json', 'level/Sam/OLD.json')] },
        { name: 'uses the name of a level by someone else', changes: [changed('level/Sam/Tower.json')] },
        {
            name: 'renames a level and puts another in its place',
            changes: [renamed('level/Sam/Old.json', 'level/Sam/New.json'), changed('level/Sam/Old.json')],
        },
        {
            name: 'does several of these at once',
            changes: [changed('level/Sam/New.json'), removed('level/Sam/Old.json')],
        },
    ])('is approved when it $name', async ({ changes }) => {
        const host = new InMemoryHost(changes, ['README.md', 'level/Sam/Old.json', 'level/Alex/Tower.json']);

        const verdict = await checkPullRequest(host);

        expect(verdict).toBe('approved');
        expect(host.approvals).toEqual(['head-1']);
        expect(host.comment).toBeTypeOf('string');
        expect(host.comment).not.toBe(EARLIER_COMMENT);
    });

    test('is checked against the branch that it targets', async () => {
        const host = new InMemoryHost([changed('level/Sam/New.json')]);
        host.pullRequest = { ...host.pullRequest, baseRef: 'other' };
        host.setTree('other', ['level/Alex/Tower.json']);

        expect(await checkPullRequest(host)).toBe('approved');
    });
});

describe('a level that is not in the folder of the author', () => {
    const basePaths = ['level/Sam/Old.json', 'level/Alex/Tower.json', 'level/loose.json'];

    test.each([
        { name: 'adding one for another maker', changes: [changed('level/Alex/New.json')] },
        { name: 'updating one of another maker', changes: [changed('level/Alex/Tower.json')] },
        { name: 'deleting one of another maker', changes: [removed('level/Alex/Tower.json')] },
        { name: 'taking one from another maker', changes: [renamed('level/Alex/Tower.json', 'level/Sam/Tower.json')] },
        { name: 'giving one to another maker', changes: [renamed('level/Sam/Old.json', 'level/Alex/Old.json')] },
        { name: 'using other capitals for the author', changes: [changed('level/sam/New.json')] },
        { name: 'adding one without a folder', changes: [changed('level/Sam')] },
        { name: 'deleting one without a folder', changes: [removed('level/loose.json')] },
        { name: 'using a folder that starts with the author', changes: [changed('level/Sam2/New.json')] },
        {
            name: 'having one wrong level between valid ones',
            changes: [...createLevelChanges(2), changed('level/A/B')],
        },
        { name: 'also changing another file', changes: [changed('level/Alex/New.json'), changed('README.md')] },
        { name: 'changing over 100 files', changes: [...createLevelChanges(100), changed('level/Alex/New.json')] },
    ])('makes $name invalid', async ({ changes }) => {
        const host = new InMemoryHost(changes, basePaths);

        const verdict = await checkPullRequest(host);

        expect(verdict).toBe('invalid');
        expect(host.approvals).toEqual([]);
        expect(host.comment).toBeTypeOf('string');
        expect(host.comment).not.toBe(EARLIER_COMMENT);
    });
});

describe('a pull request that a maintainer has to look at', () => {
    test.each([
        { name: 'another file', changes: [changed('level/Sam/New.json'), changed('README.md')] },
        { name: 'a deleted other file', changes: [changed('level/Sam/New.json'), removed('README.md')] },
        { name: 'the license of the levels', changes: [changed('level/Sam/New.json'), changed('level/LICENSE')] },
        { name: 'a level moved out of the levels', changes: [renamed('level/Sam/Old.json', 'site/Old.json')] },
        { name: 'another file moved into the levels', changes: [renamed('site/a.json', 'level/Sam/New.json')] },
        { name: '101 valid levels', changes: createLevelChanges(101) },
    ])('is one with $name', async ({ changes }) => {
        const host = new InMemoryHost(changes, ['README.md', 'site/a.json', 'level/Sam/Old.json']);

        const verdict = await checkPullRequest(host);

        expect(verdict).toBe('needs-a-look');
        expect(host.approvals).toEqual([]);
        expect(host.comment).toBeTypeOf('string');
        expect(host.comment).not.toBe(EARLIER_COMMENT);
    });

    test('is not one with 100 valid levels', async () => {
        const host = new InMemoryHost(createLevelChanges(100));

        expect(await checkPullRequest(host)).toBe('approved');
        expect(host.approvals).toEqual(['head-1']);
    });
});

describe('a pull request without levels', () => {
    test.each([
        { name: 'nothing', changes: [] },
        { name: 'other files', changes: [changed('README.md'), renamed('site/a.ts', 'site/b.ts')] },
        { name: 'only the license of the levels', changes: [changed('level/LICENSE')] },
        { name: 'over 100 other files', changes: Array.from({ length: 101 }, (_, index) => changed(`docs/${index}`)) },
    ])('gets no comment and no approval when it changes $name', async ({ changes }) => {
        const host = new InMemoryHost(changes, ['site/a.ts']);

        const verdict = await checkPullRequest(host);

        expect(verdict).toBe('no-levels');
        expect(host.approvals).toEqual([]);
        expect(host.comment).toBeUndefined();
    });
});

describe('a push after an approval', () => {
    test('is approved again if the levels are still valid', async () => {
        const host = new InMemoryHost([changed('level/Sam/New.json')]);
        await checkPullRequest(host);
        host.push('head-2');
        host.setTree('head-2', ['level/Sam/New.json']);

        const verdict = await checkPullRequest(host);

        expect(verdict).toBe('approved');
        expect(host.approvals).toEqual(['head-2']);
    });

    test('loses the approval if there is an error now', async () => {
        const host = new InMemoryHost([changed('level/Sam/New.json')]);
        await checkPullRequest(host);
        host.push('head-2');
        host.setTree('head-2', ['level/Alex/New.json']);
        host.changedFiles = [changed('level/Alex/New.json')];

        const verdict = await checkPullRequest(host);

        expect(verdict).toBe('invalid');
        expect(host.approvals).toEqual([]);
    });
});

describe('a push during the check', () => {
    test.each([
        { name: 'valid levels', changes: [changed('level/Sam/New.json')] },
        { name: 'an error', changes: [changed('level/Alex/New.json')] },
        { name: 'no levels', changes: [changed('README.md')] },
    ])('stops the run for an older commit with $name before it writes anything', async ({ changes }) => {
        const host = new InMemoryHost(changes);
        host.before.listChangedFiles = () => host.push('head-2');

        await expect(checkPullRequest(host)).rejects.toThrow('outdated');

        expect(host.approvals).toEqual([]);
        expect(host.comment).toBe(EARLIER_COMMENT);
    });

    test.each([
        ['its target branch', { baseRef: 'other' }],
        ['its number of changed files', { changedFileCount: 2 }],
    ])('writes nothing if %s changes during the check', async (_, change) => {
        const host = new InMemoryHost([changed('level/Sam/New.json')]);
        host.before.listFiles = () => {
            host.pullRequest = { ...host.pullRequest, ...change };
        };

        await expect(checkPullRequest(host)).rejects.toThrow('outdated');

        expect(host.approvals).toEqual([]);
        expect(host.comment).toBe(EARLIER_COMMENT);
    });

    test('never moves the approval to a commit that was not checked', async () => {
        const host = new InMemoryHost([changed('level/Sam/New.json')]);
        host.before.setComment = () => host.push('head-2');

        await checkPullRequest(host);

        expect(host.approvals).toEqual(['head-1']);
    });
});

describe('a check that fails', () => {
    test.each(['readPullRequest', 'listChangedFiles', 'listFiles', 'setComment'] as const)(
        'approves nothing and leaves the comment alone when %s fails',
        async (method) => {
            const host = new InMemoryHost([changed('level/Sam/New.json')]);
            const failure = new Error('GitHub does not respond');
            host.before[method] = () => {
                throw failure;
            };

            await expect(checkPullRequest(host)).rejects.toBe(failure);

            expect(host.approvals).toEqual([]);
            expect(host.comment).toBe(EARLIER_COMMENT);
        },
    );

    test('approves nothing when earlier approvals can not be dismissed', async () => {
        const host = new InMemoryHost([changed('level/Sam/New.json')]);
        const failure = new Error('GitHub does not respond');
        host.before.dismissApprovals = () => {
            throw failure;
        };

        await expect(checkPullRequest(host)).rejects.toBe(failure);

        expect(host.approvals).toEqual(['earlier-commit']);
        expect(host.comment).toBe(EARLIER_COMMENT);
    });

    test('approves nothing when the pull request can not be read a second time', async () => {
        const host = new InMemoryHost([changed('level/Sam/New.json')]);
        const failure = new Error('GitHub does not respond');
        host.before.listFiles = () => {
            host.before.readPullRequest = () => {
                throw failure;
            };
        };

        await expect(checkPullRequest(host)).rejects.toBe(failure);

        expect(host.approvals).toEqual([]);
        expect(host.comment).toBe(EARLIER_COMMENT);
    });

    test.each([
        { name: 'fewer files than changed', count: 3, changes: createLevelChanges(2) },
        { name: 'more files than changed', count: 1, changes: createLevelChanges(2) },
        {
            name: 'one file twice instead of another',
            count: 2,
            changes: [changed('level/Sam/New.json'), changed('level/Sam/New.json')],
        },
    ])('approves nothing when the host lists $name', async ({ count, changes }) => {
        const host = new InMemoryHost(changes);
        host.pullRequest = { ...host.pullRequest, changedFileCount: count };

        await expect(checkPullRequest(host)).rejects.toThrow('changed files');

        expect(host.approvals).toEqual([]);
        expect(host.comment).toBe(EARLIER_COMMENT);
    });

    test('approves nothing when a changed level is not in the commit', async () => {
        const host = new InMemoryHost([changed('level/Sam/New\n.json')]);
        host.setTree('head-1', []);

        await expect(checkPullRequest(host)).rejects.toThrow('`"level/Sam/New\\n.json"`');

        expect(host.approvals).toEqual([]);
        expect(host.comment).toBe(EARLIER_COMMENT);
    });

    test('still gives the result in the comment when approving is not allowed', async () => {
        const host = new InMemoryHost([changed('level/Sam/New.json')]);
        const failure = new ApprovalNotAllowedError('Turn on the setting');
        host.before.approve = () => {
            throw failure;
        };

        await expect(checkPullRequest(host)).rejects.toBe(failure);

        expect(host.approvals).toEqual([]);
        expect(host.comment).toBeTypeOf('string');
        expect(host.comment).not.toBe(EARLIER_COMMENT);
    });
});
