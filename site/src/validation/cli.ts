import { lstat, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { checkFile, isLevelPath } from './check-file.ts';
import type { LevelFile } from './check-file.ts';
import { hasErrors, quote } from './problem.ts';
import type { FileReport, Problem, Severity } from './problem.ts';

const REPOSITORY_ROOT = join(import.meta.dirname, '../../..');

const LEVEL_FOLDER = 'level';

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

async function checkLevels(root: string): Promise<FileReport[]> {
    const paths = (await listPaths(root)).filter(isLevelPath).sort();
    const reports: FileReport[] = [];

    for (const path of paths) {
        reports.push({ path, problems: await checkFile(await openFile(root, path), paths) });
    }

    return reports;
}

/**
 * Text from a level or path may only be printed through `quote`, since CI would run it as a command
 * if a line starts with `::` or has `##[` anywhere.
 */
function renderReports(reports: readonly FileReport[]): string {
    const files = reports
        .filter(({ problems }) => problems.length > 0)
        .map(({ path, problems }) => `${[quote(path), ...problems.map(renderProblem)].join('\n')}\n\n`);

    const problems = reports.flatMap((report) => report.problems);
    const errors = pluralize(countSeverity(problems, 'error'), 'error');
    const warnings = pluralize(countSeverity(problems, 'warning'), 'warning');

    return `${files.join('')}Checked ${pluralize(reports.length, 'file')}: ${errors}, ${warnings}.`;
}

function renderProblem({ severity, code, message }: Problem): string {
    return `    ${severity} ${code}: ${message}`;
}

function countSeverity(problems: readonly Problem[], severity: Severity): number {
    return problems.filter((problem) => problem.severity === severity).length;
}

function pluralize(count: number, noun: string): string {
    return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

// Only the exit code is set, because process.exit() can cut off output that is still being written
try {
    const reports = await checkLevels(process.argv[2] ?? REPOSITORY_ROOT);

    console.log(renderReports(reports));
    if (reports.some(({ problems }) => hasErrors(problems))) {
        process.exitCode = 1;
    }
} catch (error) {
    // The message of a file system error holds the path
    console.error(`The check failed: ${quote(error instanceof Error ? error.message : String(error))}`);
    process.exitCode = 1;
}
