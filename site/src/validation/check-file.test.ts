import { describe, expect, test } from 'vitest';

import { checkFile, isLevelPath } from './check-file.ts';
import type { LevelFile } from './check-file.ts';
import { createMinimalLevel, encodeLevel } from './minimal-level.fixture.ts';
import type { Problem } from './problem.ts';

const VALID_CONTENT = encodeLevel(createMinimalLevel());

function createFile(path: string, overrides: Partial<LevelFile> = {}): LevelFile {
    return {
        path,
        size: VALID_CONTENT.length,
        isRegular: true,
        read: () => Promise.resolve(VALID_CONTENT),
        ...overrides,
    };
}

/** A valid level that is padded with spaces to a size in bytes. */
function createPaddedFile(path: string, size: number): LevelFile {
    const content = new Uint8Array(size).fill(0x20);
    content.set(VALID_CONTENT);

    return createFile(path, { size, read: () => Promise.resolve(content) });
}

function failToRead(): Promise<Uint8Array> {
    return Promise.reject(new Error('Reading failed'));
}

function listCodes(problems: readonly Problem[]): string[] {
    return problems.map(({ code }) => code);
}

describe('checkFile', () => {
    test('finds no problems in a valid level', async () => {
        const file = createFile('level/Sam/Lava Maze.json');

        expect(await checkFile(file, [file.path])).toEqual([]);
    });

    test('rejects if the file can not be read', async () => {
        const file = createFile('level/Sam/Tower.json', { read: failToRead });

        await expect(checkFile(file, [file.path])).rejects.toThrow('Reading failed');
    });

    describe('path', () => {
        test.each([
            'level/Sam.json',
            'level/Sam/a/b.json',
            'level/Sam/a.txt',
            'level/Sam/a.JSON',
            'level/Sam/a',
            'level/Sam/json',
            'level/Sam/',
            'level//a.json',
            'levels/Sam/a.json',
        ])('gives only a path error for %s, without reading it', async (path) => {
            const file = createFile(path, { size: 1_000_001, read: failToRead });

            const problems = await checkFile(file, [path]);

            expect(problems).toMatchObject([{ code: 'path', severity: 'error' }]);
        });

        test('gives only a path error for a symbolic link, without reading it', async () => {
            const file = createFile('level/Sam/-a.json', { isRegular: false, size: 1_000_001, read: failToRead });

            const problems = await checkFile(file, [file.path, 'level/Sam/-A.json']);

            expect(problems).toMatchObject([{ code: 'path', severity: 'error' }]);
        });
    });

    describe('name', () => {
        test.each([
            ['of 1 character', 'a'],
            ['of 64 characters', 'a'.repeat(64)],
            ['with every kind of character', 'Az 09-_z'],
            ['that starts and ends with a digit', '1 up 2'],
        ])('allows a name %s', async (_, name) => {
            const file = createFile(`level/Sam/${name}.json`);

            expect(await checkFile(file, [file.path])).toEqual([]);
        });

        test.each([
            ['an empty name', ''],
            ['a name of 65 characters', 'a'.repeat(65)],
            ['an accent', 'Château'],
            ['a dot', 'a.b'],
            ['a space at the start', ' a'],
            ['a space at the end', 'a '],
            ['a hyphen at the start', '-a'],
            ['a hyphen at the end', 'a-'],
            ['an underscore at the start', '_a'],
            ['an underscore at the end', 'a_'],
            ['only a space', ' '],
            ['a newline at the end', 'a\n'],
        ])('gives a name error for %s', async (_, name) => {
            const file = createFile(`level/Sam/${name}.json`);

            const problems = await checkFile(file, [file.path]);

            expect(problems).toMatchObject([{ code: 'name', severity: 'error' }]);
        });

        test('shows the name in the message as a code span that it can not break out of', async () => {
            const file = createFile('level/Sam/`@alex\n.json');

            const [problem] = await checkFile(file, [file.path]);

            expect(problem?.message).toContain('`"\'@alex\\n"`');
        });
    });

    describe('name-taken', () => {
        test('gives an error that names the level that differs only in capitals', async () => {
            const file = createFile('level/Sam/Tower.json');

            const problems = await checkFile(file, ['level/Sam/tower.json', file.path]);

            expect(problems).toMatchObject([{ code: 'name-taken', severity: 'error' }]);
            expect(problems[0]?.message).toContain('`"tower"`');
        });

        test('gives one error if several levels differ only in capitals', async () => {
            const file = createFile('level/Sam/Tower.json');

            const problems = await checkFile(file, ['level/Sam/tower.json', 'level/Sam/TOWER.json']);

            expect(listCodes(problems)).toEqual(['name-taken']);
        });

        test.each([
            ['another name', 'level/Sam/Tower 2.json'],
            ['the same name of another maker', 'level/Alex/tower.json'],
            ['the same name in a folder that differs in capitals', 'level/sam/tower.json'],
            ['a file that is not a level', 'level/Sam/tower.txt'],
        ])('allows %s', async (_, otherPath) => {
            const file = createFile('level/Sam/Tower.json');

            expect(await checkFile(file, [file.path, otherPath])).toEqual([]);
        });
    });

    describe('too-large', () => {
        test.each([999_999, 1_000_000])('allows a file of %i bytes', async (size) => {
            const file = createPaddedFile('level/Sam/Tower.json', size);

            expect(await checkFile(file, [file.path])).toEqual([]);
        });

        test('still reads a file of 1,000,000 bytes', async () => {
            const file = createFile('level/Sam/Tower.json', { size: 1_000_000, read: failToRead });

            await expect(checkFile(file, [file.path])).rejects.toThrow('Reading failed');
        });

        test('gives an error for a file of 1,000,001 bytes, without reading it', async () => {
            const file = createFile('level/Sam/Tower.json', { size: 1_000_001, read: failToRead });

            const problems = await checkFile(file, [file.path]);

            expect(problems).toMatchObject([{ code: 'too-large', severity: 'error' }]);
        });
    });

    test('reports a wrong name, a taken name and a size over the limit together', async () => {
        const file = createFile('level/Sam/-Tower.json', { size: 1_000_001, read: failToRead });

        const problems = await checkFile(file, [file.path, 'level/Sam/-tower.json']);

        expect(listCodes(problems)).toEqual(['name', 'name-taken', 'too-large']);
    });

    test('reports a wrong name together with every problem in the content', async () => {
        const level = createMinimalLevel();
        level.layers[1].objects.splice(3, 1);
        const file = createFile('level/Sam/-Tower.json', { read: () => Promise.resolve(encodeLevel(level)) });

        expect(listCodes(await checkFile(file, [file.path]))).toEqual(['name', 'character']);
    });

    test('still reads a file with a wrong and taken name', async () => {
        const file = createFile('level/Sam/-Tower.json', { read: failToRead });

        await expect(checkFile(file, [file.path, 'level/Sam/-tower.json'])).rejects.toThrow('Reading failed');
    });
});

describe('isLevelPath', () => {
    test.each(['level/Sam/Tower.json', 'level/Sam.json', 'level/Sam/a/b.txt', 'level/license', 'level/Sam/LICENSE'])(
        'is true for %s',
        (path) => {
            expect(isLevelPath(path)).toBe(true);
        },
    );

    test.each(['level/LICENSE', 'level', 'levels/Sam/Tower.json', 'Level/Sam/Tower.json', 'site/level/a.json'])(
        'is false for %s',
        (path) => {
            expect(isLevelPath(path)).toBe(false);
        },
    );
});
