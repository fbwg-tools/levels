import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';

import { createMinimalLevel, encodeLevel } from '../validation/minimal-level.fixture.ts';
import { FakeGitHub } from './fake-github.fixture.ts';
import type { FakeChange, FakeEndpoint } from './fake-github.fixture.ts';

const MAIN_PATH = join(import.meta.dirname, 'main.ts');

const VALID = createChangedLevel(() => {});

const WITHOUT_DOOR = createChangedLevel((level) => level.layers[1].objects.splice(3, 1));

const WITH_UNKNOWN_TYPE = createChangedLevel((level) => addObject(level, { type: 'pusher' }));

const APPROVED = 'The levels in this pull request are valid.';

const INVALID = 'This pull request has errors';

const NEEDS_A_LOOK = 'a maintainer has to look';

type Level = ReturnType<typeof createMinimalLevel>;

interface Result {
    readonly exitCode: number | string | null | undefined;
    readonly stdout: string;
    readonly stderr: string;
}

let github: FakeGitHub;

beforeEach(async () => {
    github = await FakeGitHub.start();
});

afterEach(async () => {
    await github.stop();
});

/** Runs the check as its own process with only the variables that the workflow gives it. */
function runCheck(environment: NodeJS.ProcessEnv = {}): Promise<Result> {
    const env = {
        GITHUB_API_URL: github.apiUrl,
        GITHUB_REPOSITORY: github.repository,
        GITHUB_TOKEN: github.token,
        PULL_REQUEST_NUMBER: String(github.pullRequestNumber),
        ...environment,
    };

    return new Promise((resolve) => {
        const child = execFile(process.execPath, [MAIN_PATH], { env }, (error, stdout, stderr) => {
            resolve({ exitCode: error ? error.code : child.exitCode, stdout, stderr });
        });
    });
}

function createChangedLevel(change: (level: Level) => unknown): Uint8Array {
    const level = createMinimalLevel();
    change(level);

    return encodeLevel(level);
}

function addObject(level: Level, properties: Record<string, unknown>): void {
    const object = { id: 900, name: '', type: '', x: 64, y: 64, width: 32, height: 32, ...properties };
    level.layers[2].objects.push(object);
}

/** Adds a portal without a partner. */
function addPortal(level: Level, portalId: unknown): void {
    level.tilesets.push({ firstgid: 1000, source: 'LargeObjects.json' });
    addObject(level, { gid: 1000, properties: { portalId } });
}

function added(path: string, content: Uint8Array | string = VALID): FakeChange {
    return { status: 'added', path, content };
}

function modified(path: string, content: Uint8Array | string = VALID): FakeChange {
    return { status: 'modified', path, content };
}

function renamed(previousPath: string, path: string): FakeChange {
    return { status: 'renamed', previousPath, path, content: VALID };
}

function createLevels(count: number): FakeChange[] {
    return Array.from({ length: count }, (_, index) => added(`level/Sam/Level ${index}.json`));
}

function readOnlyComment(): string {
    expect(github.comments).toHaveLength(1);

    return github.comments[0]?.body ?? '';
}

function expectApproved(result: Result): void {
    expect(result).toMatchObject({ exitCode: 0, stderr: '' });
    expect(github.approvals.map(({ commitSha }) => commitSha)).toEqual([github.headSha]);
    expect(readOnlyComment()).toContain(APPROVED);
}

function expectInvalid(result: Result, ...texts: readonly string[]): void {
    expect(result).toMatchObject({ exitCode: 1, stderr: '' });
    expect(github.approvals).toEqual([]);

    const comment = readOnlyComment();
    expect(comment).toContain(INVALID);
    for (const text of texts) {
        expect(comment).toContain(text);
    }
}

describe('a pull request with only valid levels of the author', () => {
    test.each<[string, FakeChange[]]>([
        ['adds', [added('level/Sam/Lava Maze.json')]],
        ['updates', [modified('level/Sam/Tower.json')]],
        ['renames', [renamed('level/Sam/Tower.json', 'level/Sam/High Tower.json')]],
        ['only changes capitals in the name of', [renamed('level/Sam/Tower.json', 'level/Sam/tower.json')]],
        ['deletes', [{ status: 'removed', path: 'level/Sam/Tower.json' }]],
        [
            'adds, renames and deletes',
            [
                added('level/Sam/Lava Maze.json'),
                renamed('level/Sam/Tower.json', 'level/Sam/High Tower.json'),
                { status: 'removed', path: 'level/Sam/Cave.json' },
            ],
        ],
    ])('is approved if it %s levels', async (_, changes) => {
        github.setBranch('develop', [
            { path: 'level/Sam/Tower.json', content: VALID },
            { path: 'level/Sam/Cave.json', content: VALID },
        ]);
        github.push(changes);

        expectApproved(await runCheck());
    });

    test('is approved with a warning, which the comment lists', async () => {
        github.push([added('level/Sam/Tower.json', WITH_UNKNOWN_TYPE)]);

        expectApproved(await runCheck());
        expect(readOnlyComment()).toContain('**Warning:**');
        expect(readOnlyComment()).toContain('`"pusher"`');
    });
});

describe('a pull request with an invalid level', () => {
    test('is not approved, and one comment lists every problem per file', async () => {
        const mistakes = createChangedLevel((level) => {
            level.layers[1].objects.splice(3, 1);
            addPortal(level, 5);
        });
        github.push([
            added('level/Sam/Lava Maze.json', mistakes),
            added('level/Sam/Fine.json'),
            added('level/Sam/Broken.json', '{'),
        ]);

        const result = await runCheck();

        expectInvalid(result);
        const [, maze = '', broken = ''] = readOnlyComment().split('### ');
        expect(maze).toContain('`"level/Sam/Lava Maze.json"`');
        expect(maze).toContain("Watergirl's door");
        expect(maze).toContain('`5`');
        expect(maze.match(/\*\*Error:\*\*/g)).toHaveLength(2);
        expect(broken).toContain('`"level/Sam/Broken.json"`');
        expect(broken.match(/\*\*Error:\*\*/g)).toHaveLength(1);
        expect(readOnlyComment()).not.toContain('Fine.json');
    });

    test('compares names with develop as it will be after the merge', async () => {
        github.push([added('level/Sam/Tower.json')]);
        // Merged after the branch was made
        github.setBranch('develop', [{ path: 'level/Sam/TOWER.json', content: VALID }]);

        expectInvalid(await runCheck(), 'differs only in capitals', '`"TOWER"`');
    });

    test('takes the kind and size of a file from the commit, not from develop', async () => {
        github.setBranch('develop', [
            { path: 'level/Sam/Link.json', content: VALID },
            { path: 'level/Sam/Large.json', content: VALID },
        ]);
        github.push([
            { status: 'changed', path: 'level/Sam/Link.json', content: '../../README.md', mode: '120000' },
            modified('level/Sam/Large.json', new Uint8Array(1_000_001)),
        ]);

        expectInvalid(await runCheck(), 'has to be a normal file', '1,000,001 bytes');
    });
});

describe('a level that is not in the folder of the author', () => {
    test.each<[string, FakeChange]>([
        ['adding', added('level/Alex/New.json')],
        ['updating', modified('level/Alex/Tower.json')],
        ['adding with other capitals', added('level/sam/New.json')],
        ['deleting', { status: 'removed', path: 'level/Alex/Tower.json' }],
        ['taking over', renamed('level/Alex/Tower.json', 'level/Sam/Tower.json')],
    ])('gives an error for %s', async (_, change) => {
        github.setBranch('develop', [{ path: 'level/Alex/Tower.json', content: VALID }]);
        github.push([change]);

        expectInvalid(await runCheck(), 'your own folder, `"level/Sam/"`');
        expect(readOnlyComment().match(/\*\*(Error|Warning):\*\*/g)).toEqual(['**Error:**']);
    });
});

describe('a pull request that a maintainer has to look at', () => {
    test('is one that also changes another file', async () => {
        github.push([added('level/Sam/Tower.json'), modified('README.md', 'Hello')]);

        const result = await runCheck();

        expect(result).toMatchObject({ exitCode: 0, stderr: '' });
        expect(github.approvals).toEqual([]);
        expect(readOnlyComment()).toContain(NEEDS_A_LOOK);
    });

    test('is one with 101 valid levels', async () => {
        github.push(createLevels(101));

        const result = await runCheck();

        expect(result).toMatchObject({ exitCode: 0, stderr: '' });
        expect(github.approvals).toEqual([]);
        expect(readOnlyComment()).toContain(NEEDS_A_LOOK);
    });

    test('is not one with 100 valid levels', async () => {
        github.push(createLevels(100));

        expectApproved(await runCheck());
    });
});

describe('a pull request without levels', () => {
    test.each(['README.md', 'level/LICENSE'])('gets no comment and no approval if it changes %s', async (path) => {
        github.push([modified(path, 'Hello')]);

        const result = await runCheck();

        expect(result).toMatchObject({ exitCode: 0, stderr: '' });
        expect(github.approvals).toEqual([]);
        expect(github.comments).toEqual([]);
    });
});

describe('several runs', () => {
    test('keep one comment, which describes the last push, and only the last approval', async () => {
        github.push([added('level/Sam/Tower.json', WITHOUT_DOOR)]);
        expectInvalid(await runCheck(), "Watergirl's door");

        github.push([added('level/Sam/Tower.json')]);
        expectApproved(await runCheck());
        expect(readOnlyComment()).not.toContain("Watergirl's door");

        github.push([added('level/Sam/Tower.json', WITH_UNKNOWN_TYPE)]);
        expectApproved(await runCheck());
        expect(github.reviews.map(({ state }) => state)).toEqual(['DISMISSED', 'APPROVED']);

        github.push([added('level/Sam/Tower.json', '{')]);
        expectInvalid(await runCheck());
        expect(github.reviews.map(({ state }) => state)).toEqual(['DISMISSED', 'DISMISSED']);

        github.push([modified('README.md', 'Hello')]);
        expect(await runCheck()).toMatchObject({ exitCode: 0 });
        expect(github.comments).toEqual([]);
    });

    test('check against the new target branch after it was changed to develop', async () => {
        github.setBranch('other', []);
        github.setBranch('develop', [{ path: 'level/Sam/TOWER.json', content: VALID }]);
        github.baseRef = 'other';
        github.push([added('level/Sam/Tower.json')]);
        expectApproved(await runCheck());

        github.baseRef = 'develop';

        expectInvalid(await runCheck(), 'differs only in capitals');
    });
});

describe('text from the pull request', () => {
    const HOSTILE =
        '@octocat **bold** [link](https://example.com) ![image](https://example.com/a.png) <b>html</b> `code`';
    const SHOWN = HOSTILE.replaceAll('`', "'");

    test('is only shown in code spans', async () => {
        const values = createChangedLevel((level) => {
            addPortal(level, HOSTILE);
            addObject(level, { type: HOSTILE });
        });
        // A slash would make it another path
        const name = HOSTILE.replaceAll('/', '');
        github.push([added(`level/Sam/${name}.json`, values)]);

        expectInvalid(await runCheck(), `\`"${SHOWN}"\``, `\`"${SHOWN.replaceAll('/', '')}"\``);

        const outsideCode = readOnlyComment().replace(/`[^`\n]*`/g, '');
        expect(outsideCode).not.toMatch(/octocat|bold|example|html/);
    });
});

describe('a check that is outdated or fails', () => {
    test('approves nothing if there is a push during the check', async () => {
        github.push([added('level/Sam/Tower.json')]);
        github.onRequest = (endpoint) => {
            if (endpoint === 'GET blob') {
                github.push([added('level/Sam/Tower.json', '{')]);
            }
        };

        const result = await runCheck();

        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain('outdated');
        expect(github.reviews).toEqual([]);
        expect(github.comments).toEqual([]);
    });

    test.each<FakeEndpoint>([
        'GET pull request',
        'GET changed files',
        'GET reviews',
        'GET tree',
        'GET blob',
        'GET comments',
        'POST comment',
        'POST review',
    ])('approves nothing and does not call the level invalid if %s fails', async (endpoint) => {
        github.push([added('level/Sam/Tower.json')]);
        github.fail(endpoint, 503);

        const result = await runCheck();

        expect(result).toMatchObject({ exitCode: 1, stdout: '' });
        expect(result.stderr).toMatch(/^The check failed.*status 503\n$/);
        expect(github.reviews).toEqual([]);
        expect(github.comments.filter(({ body }) => body.includes(INVALID))).toEqual([]);
    });

    test('approves nothing if the earlier approval can not be dismissed', async () => {
        github.addReview('github-actions[bot]', 'APPROVED');
        github.push([added('level/Sam/Tower.json')]);
        github.fail('PUT dismissal');

        const result = await runCheck();

        expect(result.exitCode).toBe(1);
        expect(github.reviews).toHaveLength(1);
    });

    test('names the setting and still gives the result if Actions may not approve', async () => {
        github.canApprove = false;
        github.push([added('level/Sam/Tower.json')]);

        const result = await runCheck();

        expect(result).toMatchObject({ exitCode: 1, stdout: '' });
        expect(result.stderr).toContain('Allow GitHub Actions to create and approve pull requests');
        expect(github.approvals).toEqual([]);
        expect(readOnlyComment()).toContain(APPROVED);
    });

    test.each(['GITHUB_API_URL', 'GITHUB_REPOSITORY', 'GITHUB_TOKEN', 'PULL_REQUEST_NUMBER'])(
        'names %s if it is missing',
        async (name) => {
            const result = await runCheck({ [name]: '' });

            expect(result).toMatchObject({ exitCode: 1, stdout: '' });
            expect(result.stderr).toContain(name);
        },
    );

    test.each(['0', '-1', '1.5', '7/files', 'seven'])('refuses the pull request number %s', async (number) => {
        const result = await runCheck({ PULL_REQUEST_NUMBER: number });

        expect(result).toMatchObject({ exitCode: 1, stdout: '' });
        expect(result.stderr).toContain('PULL_REQUEST_NUMBER');
    });
});
