import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { parseLevelPath } from '../validation/check-file.ts';
import { checkLevelFolder } from '../validation/check-level-folder.ts';
import { hasErrors, quote } from '../validation/problem.ts';
import type { FileReport } from '../validation/problem.ts';
import { createLevelUrl } from './published-level.ts';
import type { PublishedLevel } from './published-level.ts';

/** A published level with the file it comes from. */
export interface LevelSource {
    readonly level: PublishedLevel;
    readonly sourcePath: string;
}

export interface LevelFolder {
    /** Every level without errors, sorted by name and then by maker. */
    readonly sources: readonly LevelSource[];
    /** The files that aren't published, with only their errors. */
    readonly rejected: readonly FileReport[];
}

/** Reads and checks the levels in the `level/` folder of `root`. Rejects if that can't be read, or doesn't exist. */
export async function readLevels(root: string): Promise<LevelFolder> {
    const reports = await checkLevels(root);
    const sources: LevelSource[] = [];
    const rejected: FileReport[] = [];

    for (const { path, problems } of reports) {
        const location = parseLevelPath(path);

        if (location && !hasErrors(problems)) {
            const { maker, name } = location;
            sources.push({ level: { name, maker, url: createLevelUrl(maker, name) }, sourcePath: join(root, path) });
        } else {
            rejected.push({ path, problems: problems.filter(({ severity }) => severity === 'error') });
        }
    }

    return { sources: sources.sort((a, b) => compareLevels(a.level, b.level)), rejected };
}

async function checkLevels(root: string): Promise<FileReport[]> {
    try {
        // The check accepts a missing folder, but publishing would then take every level offline
        await readdir(join(root, 'level'));

        return await checkLevelFolder(root);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);

        // eslint-disable-next-line preserve-caught-error -- Its message holds a path, which isn't safe to print
        throw new Error(`The levels can't be read: ${quote(message)}`);
    }
}

function compareLevels(a: PublishedLevel, b: PublishedLevel): number {
    return (
        compareText(a.name.toLowerCase(), b.name.toLowerCase()) ||
        compareText(a.maker.toLowerCase(), b.maker.toLowerCase()) ||
        compareText(a.maker, b.maker)
    );
}

/** Compares character by character, so the order doesn't depend on the language of the system. */
function compareText(a: string, b: string): number {
    if (a === b) return 0;

    return a < b ? -1 : 1;
}
