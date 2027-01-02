import { lstat, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { checkFile, isLevelPath } from './check-file.ts';
import type { LevelFile } from './check-file.ts';
import { quote } from './problem.ts';
import type { FileReport, Problem } from './problem.ts';

const LEVEL_FOLDER = 'level';

/**
 * Checks every file in the `level/` folder of `root`, in the order of their paths.
 * Gives an empty list if there is no `level/`. Rejects if something can't be read.
 */
export async function checkLevelFolder(root: string): Promise<FileReport[]> {
    const paths = (await listPaths(root)).filter(isLevelPath).sort();
    const reports: FileReport[] = [];

    for (const path of paths) {
        reports.push({ path, problems: await checkFile(await openFile(root, path), paths) });
    }

    return reports;
}

/**
 * Shows the quoted path of a file, and then a line for each of its problems.
 * Text from a level or path may only be printed through `quote`, since CI would run it as a command
 * if a line starts with `::` or has `##[` anywhere.
 */
export function renderFileReport({ path, problems }: FileReport): string {
    return [quote(path), ...problems.map(renderProblem)].join('\n');
}

/** Lists everything in `level/` that isn't a folder. The paths start with `level/`, and use `/` on every system. */
async function listPaths(root: string): Promise<string[]> {
    // Reading the root first tells a missing level folder from a wrong root
    const entries = await readdir(root, { withFileTypes: true });
    const levelFolder = entries.find(({ name }) => name === LEVEL_FOLDER);
    if (!levelFolder) return [];
    if (!levelFolder.isDirectory()) throw new Error('level is not a folder');

    return listFolder(root, LEVEL_FOLDER);
}

async function listFolder(root: string, folder: string): Promise<string[]> {
    const paths: string[] = [];

    for (const entry of await readdir(join(root, folder), { withFileTypes: true })) {
        const path = `${folder}/${entry.name}`;

        // A symbolic link to a folder isn't a directory here, so it is never followed
        if (entry.isDirectory()) {
            paths.push(...(await listFolder(root, path)));
        } else {
            paths.push(path);
        }
    }

    return paths;
}

async function openFile(root: string, path: string): Promise<LevelFile> {
    const fullPath = join(root, path);
    const stats = await lstat(fullPath);

    return { path, size: stats.size, isRegular: stats.isFile(), read: () => readFile(fullPath) };
}

function renderProblem({ severity, code, message }: Problem): string {
    return `    ${severity} ${code}: ${message}`;
}
