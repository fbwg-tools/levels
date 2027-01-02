import { join } from 'node:path';

import { checkLevelFolder, renderFileReport } from './check-level-folder.ts';
import { hasErrors, quote } from './problem.ts';
import type { FileReport, Problem, Severity } from './problem.ts';

const REPOSITORY_ROOT = join(import.meta.dirname, '../../..');

function renderReports(reports: readonly FileReport[]): string {
    const files = reports
        .filter(({ problems }) => problems.length > 0)
        .map((report) => `${renderFileReport(report)}\n\n`);

    const problems = reports.flatMap((report) => report.problems);
    const errors = pluralize(countSeverity(problems, 'error'), 'error');
    const warnings = pluralize(countSeverity(problems, 'warning'), 'warning');

    return `${files.join('')}Checked ${pluralize(reports.length, 'file')}: ${errors}, ${warnings}.`;
}

function countSeverity(problems: readonly Problem[], severity: Severity): number {
    return problems.filter((problem) => problem.severity === severity).length;
}

function pluralize(count: number, noun: string): string {
    return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

// Only the exit code is set, because process.exit() can cut off output that is still being written
try {
    const reports = await checkLevelFolder(process.argv[2] ?? REPOSITORY_ROOT);

    console.log(renderReports(reports));
    if (reports.some(({ problems }) => hasErrors(problems))) {
        process.exitCode = 1;
    }
} catch (error) {
    // The message of a file system error holds the path
    console.error(`The check failed: ${quote(error instanceof Error ? error.message : String(error))}`);
    process.exitCode = 1;
}
