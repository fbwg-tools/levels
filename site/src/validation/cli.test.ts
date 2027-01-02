import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';

import { createMinimalLevel, encodeLevel } from './minimal-level.fixture.ts';

const CLI_PATH = join(import.meta.dirname, 'cli.ts');

const REPOSITORY_ROOT = join(import.meta.dirname, '../../..');

const VALID_CONTENT = encodeLevel(createMinimalLevel());

/** What GitHub Actions would run as a command if it was in the output of CI. The old form works anywhere in a line. */
const WORKFLOW_COMMAND = /^\s*::|##\[/m;

interface Result {
    readonly exitCode: number | string | null | undefined;
    readonly stdout: string;
    readonly stderr: string;
}

let root: string;

beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'validate-'));
});

afterEach(async () => {
    await rm(root, { recursive: true, force: true });
});

/** Runs the command as its own process, which is how people and CI run it. */
function runCli(args: readonly string[], cwd = root): Promise<Result> {
    return new Promise((resolve) => {
        const child = execFile(process.execPath, [CLI_PATH, ...args], { cwd }, (error, stdout, stderr) => {
            resolve({ exitCode: error ? error.code : child.exitCode, stdout, stderr });
        });
    });
}

async function addFile(path: string, content: Uint8Array | string = VALID_CONTENT): Promise<void> {
    const fullPath = join(root, path);

    await mkdir(dirname(fullPath), { recursive: true });
    await writeFile(fullPath, content);
}

describe('validate', () => {
    test('succeeds without a level folder', async () => {
        const result = await runCli([root]);

        expect(result).toEqual({ exitCode: 0, stdout: 'Checked 0 files: 0 errors, 0 warnings.\n', stderr: '' });
    });

    test('succeeds with an empty level folder', async () => {
        await mkdir(join(root, 'level'));

        const result = await runCli([root]);

        expect(result).toEqual({ exitCode: 0, stdout: 'Checked 0 files: 0 errors, 0 warnings.\n', stderr: '' });
    });

    test('prints only the totals for valid levels, and ignores the license', async () => {
        await addFile('level/LICENSE', 'Not a level');
        await addFile('level/Sam/Lava Maze.json');
        await addFile('level/Alex/Tower.json');

        const result = await runCli([root]);

        expect(result).toEqual({ exitCode: 0, stdout: 'Checked 2 files: 0 errors, 0 warnings.\n', stderr: '' });
    });

    test('fails and prints each file that has problems, sorted by path', async () => {
        await addFile('level/Sam/a/b.json');
        await addFile('level/Sam/Tower.json');
        await addFile('level/Alex/Broken.json', '{');

        const { exitCode, stdout } = await runCli([root]);

        expect(exitCode).toBe(1);
        expect(stdout).toMatch(
            /^`"level\/Alex\/Broken\.json"`\n {4}error json: .+\n\n`"level\/Sam\/a\/b\.json"`\n {4}error path: .+\n\nChecked 3 files: 2 errors, 0 warnings\.\n$/,
        );
    });

    test('succeeds and prints the warnings if there are no errors', async () => {
        const level = createMinimalLevel();
        level.layers[2].objects.push({ id: 900, name: '', type: 'pusher', x: 0, y: 0, width: 32, height: 32 });
        await addFile('level/Sam/Tower.json', encodeLevel(level));

        const { exitCode, stdout, stderr } = await runCli([root]);

        expect({ exitCode, stderr }).toEqual({ exitCode: 0, stderr: '' });
        expect(stdout).toMatch(/^`"level\/Sam\/Tower\.json"`\n {4}warning unknown-type: .*pusher/);
        expect(stdout).toContain('Checked 1 file: 0 errors, 1 warning.');
    });

    test('prints every problem of a file', async () => {
        await addFile('level/Sam/a.b.json', '{');

        const { exitCode, stdout } = await runCli([root]);

        expect(exitCode).toBe(1);
        expect(stdout).toMatch(/^ {4}error name: /m);
        expect(stdout).toMatch(/^ {4}error json: /m);
        expect(stdout).toMatch(/\nChecked 1 file: 2 errors, 0 warnings\.\n$/);
    });

    test('compares a name with the other levels of its maker', async () => {
        await addFile('level/Sam/Tower.json');
        await addFile('level/Sam/tower.json');

        const { exitCode, stdout } = await runCli([root]);

        expect(exitCode).toBe(1);
        expect(stdout.match(/error name-taken: /g)).toHaveLength(2);
    });

    test('gives an error for a symbolic link to a valid level', async () => {
        await addFile('elsewhere/Tower.json');
        await mkdir(join(root, 'level/Sam'), { recursive: true });
        await symlink(join(root, 'elsewhere/Tower.json'), join(root, 'level/Sam/Tower.json'));

        const { exitCode, stdout } = await runCli([root]);

        expect(exitCode).toBe(1);
        expect(stdout).toContain('`"level/Sam/Tower.json"`\n    error path: ');
        expect(stdout).toContain('Checked 1 file: 1 error, 0 warnings.');
    });

    test('gives an error for a symbolic link to a folder, without looking inside', async () => {
        await addFile('elsewhere/Tower.json', '{');
        await mkdir(join(root, 'level'));
        await symlink(join(root, 'elsewhere'), join(root, 'level/Sam'));

        const { exitCode, stdout } = await runCli([root]);

        expect(exitCode).toBe(1);
        expect(stdout).toContain('`"level/Sam"`\n    error path: ');
        expect(stdout).toContain('Checked 1 file: 1 error, 0 warnings.');
    });

    test('fails if the level folder itself is a symbolic link', async () => {
        await addFile('elsewhere/Sam/Tower.json');
        await symlink(join(root, 'elsewhere'), join(root, 'level'));

        const { exitCode, stdout, stderr } = await runCli([root]);

        expect(exitCode).toBe(1);
        expect(stdout).toBe('');
        expect(stderr).toMatch(/^The check failed: .+\n$/);
    });

    test('never prints a workflow command from a path', async () => {
        await addFile('level/Sam/a\n::error::b.json');

        const { exitCode, stdout, stderr } = await runCli([root]);

        expect(exitCode).toBe(1);
        expect(stdout).toContain('\\n::error::b.json');
        expect(stdout + stderr).not.toMatch(WORKFLOW_COMMAND);
    });

    test('never prints a workflow command in the old form from a path or a level', async () => {
        const level = createMinimalLevel();
        level.layers[2].objects.push({ id: 900, name: '', type: '##[error]c', x: 0, y: 0, width: 32, height: 32 });
        await addFile('level/Sam/a##[error]b.json', encodeLevel(level));

        const { exitCode, stdout, stderr } = await runCli([root]);

        expect(exitCode).toBe(1);
        expect(stdout).toContain('a\\u0023#[error]b.json');
        expect(stdout).toContain('`"\\u0023#[error]c"`');
        expect(stdout + stderr).not.toMatch(WORKFLOW_COMMAND);
    });

    test('fails without a workflow command if the repository can not be read', async () => {
        const { exitCode, stdout, stderr } = await runCli([join(root, 'missing\n::error::b##[error]c')]);

        expect(exitCode).toBe(1);
        expect(stdout).toBe('');
        expect(stderr).toMatch(/^The check failed: .*ENOENT.+\n$/);
        expect(stderr).not.toMatch(WORKFLOW_COMMAND);
    });

    test('checks this repository by default, wherever it is run', async () => {
        await addFile('level/Sam/Broken.json', '{');

        const result = await runCli([]);

        expect(result).toEqual(await runCli([REPOSITORY_ROOT]));
        expect(result.stdout).toMatch(/Checked \d+ files?: /);
    });
});
