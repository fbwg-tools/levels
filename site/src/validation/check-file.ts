import { createProblem, quote } from './problem.ts';
import type { Problem } from './problem.ts';
import { validateLevel } from './validate-level.ts';

const MAX_LEVEL_BYTES = 1_000_000;

/** 1 to 64 characters, of which the first and last are a letter or digit. */
const NAME_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9 _-]{0,62}[A-Za-z0-9])?$/;

const LEVEL_EXTENSION = '.json';

export interface LevelFile {
    readonly path: string;
    /** In bytes. */
    readonly size: number;
    /** False for a symbolic link or a submodule. */
    readonly isRegular: boolean;
    read(): Promise<Uint8Array>;
}

export interface LevelLocation {
    readonly maker: string;
    readonly name: string;
}

/**
 * Finds every problem in the path, size and content of a file under `level/`.
 * `allPaths` is every path under `level/` that will exist together, and may include the file itself.
 * Rejects if the file can't be read.
 */
export async function checkFile(file: LevelFile, allPaths: readonly string[]): Promise<Problem[]> {
    const location = parseLevelPath(file.path);
    if (!location) return [createProblem('path', `${quote(file.path)} has to be at level/<maker>/<name>.json.`)];
    if (!file.isRegular) {
        return [createProblem('path', `${quote(file.path)} has to be a normal file, not a link to something else.`)];
    }

    const problems = [...checkName(location), ...checkNameTaken(location, allPaths)];

    if (file.size > MAX_LEVEL_BYTES) {
        const size = file.size.toLocaleString('en-US');
        const limit = MAX_LEVEL_BYTES.toLocaleString('en-US');
        const message = `The file is ${size} bytes, but may be at most ${limit} (1 MB). Its content isn't checked.`;

        return [...problems, createProblem('too-large', message)];
    }

    return [...problems, ...validateLevel(await file.read())];
}

/** Whether a file has to be a level: everything under `level/` does, except its license. */
export function isLevelPath(path: string): boolean {
    return path.startsWith('level/') && path !== 'level/LICENSE';
}

/** Splits `level/<maker>/<name>.json`. The name may still break the rules, or be empty. */
export function parseLevelPath(path: string): LevelLocation | undefined {
    const [root, maker, fileName, ...rest] = path.split('/');
    if (root !== 'level' || !maker || rest.length > 0) return undefined;
    if (!fileName?.endsWith(LEVEL_EXTENSION)) return undefined;

    return { maker, name: fileName.slice(0, -LEVEL_EXTENSION.length) };
}

function checkName({ name }: LevelLocation): Problem[] {
    if (NAME_PATTERN.test(name)) return [];

    const message =
        `The level name ${quote(name)} isn't allowed. Use 1 to 64 characters: A-Z, a-z, 0-9, spaces, - and _. ` +
        'Start and end with a letter or digit.';

    return [createProblem('name', message)];
}

function checkNameTaken({ maker, name }: LevelLocation, allPaths: readonly string[]): Problem[] {
    const lowerCaseName = name.toLowerCase();
    const other = allPaths
        .map(parseLevelPath)
        .find((level) => level?.maker === maker && level.name !== name && level.name.toLowerCase() === lowerCaseName);
    if (!other) return [];

    const message =
        `The level name ${quote(name)} differs only in capitals from ${quote(other.name)}, ` +
        'which is in the same folder. Choose another name.';

    return [createProblem('name-taken', message)];
}
