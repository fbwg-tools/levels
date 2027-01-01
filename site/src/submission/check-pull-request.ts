import { checkFile, isLevelPath } from '../validation/check-file.ts';
import { createProblem, hasErrors, quote } from '../validation/problem.ts';
import type { FileReport, Problem } from '../validation/problem.ts';
import type { ChangedFile, PullRequest, PullRequestHost } from './pull-request-host.ts';
import { renderComment } from './render-comment.ts';
import type { Verdict } from './verdict.ts';

/** With more changed files than this, a maintainer has to look. */
const MAX_APPROVED_FILES = 100;

/** Every path that a pull request touches. A rename touches two. */
interface ChangedPaths {
    readonly deleted: ReadonlySet<string>;
    /** Added or updated. */
    readonly present: ReadonlySet<string>;
}

/**
 * Checks the levels in a pull request, and comments on and approves it accordingly.
 * Rejects if the check itself fails or is outdated, and then approves nothing.
 */
export async function checkPullRequest(host: PullRequestHost): Promise<Verdict> {
    // First, so that no approval outlives a check that fails
    await host.dismissApprovals();

    const pullRequest = await host.readPullRequest();
    const paths = splitRenames(await listAllChangedFiles(host, pullRequest));

    const allPaths = [...paths.deleted, ...paths.present];
    const hasLevels = allPaths.some(isLevelPath);
    const reports = hasLevels ? await checkLevels(host, pullRequest, paths) : [];
    const verdict = hasLevels ? judge(pullRequest, allPaths, reports) : 'no-levels';

    if (isOutdated(pullRequest, await host.readPullRequest())) {
        throw new Error('The pull request changed during the check, so this result is outdated');
    }

    await host.setComment(verdict === 'no-levels' ? undefined : renderComment(verdict, reports));
    if (verdict === 'approved') {
        await host.approve(pullRequest.headSha);
    }

    return verdict;
}

/** Whether anything that the result depends on is different now. */
function isOutdated(checked: PullRequest, current: PullRequest): boolean {
    return (
        current.headSha !== checked.headSha ||
        current.baseRef !== checked.baseRef ||
        current.changedFileCount !== checked.changedFileCount
    );
}

async function listAllChangedFiles(host: PullRequestHost, pullRequest: PullRequest): Promise<readonly ChangedFile[]> {
    const files = await host.listChangedFiles();

    // A list that shifts between two pages can hold one file twice and lack another
    const uniqueCount = new Set(files.map(({ path }) => path)).size;
    if (files.length !== pullRequest.changedFileCount || uniqueCount !== files.length) {
        throw new Error(
            `Expected ${pullRequest.changedFileCount} changed files, but got ${files.length}, of which ${uniqueCount} are different`,
        );
    }

    return files;
}

function splitRenames(files: readonly ChangedFile[]): ChangedPaths {
    const present = new Set(files.filter(({ isRemoved }) => !isRemoved).map(({ path }) => path));

    const deleted = new Set<string>();
    for (const { path, isRemoved, previousPath } of files) {
        if (isRemoved) {
            deleted.add(path);
        }

        // Another file can have taken the old path
        if (previousPath !== undefined && !present.has(previousPath)) {
            deleted.add(previousPath);
        }
    }

    return { deleted, present };
}

async function checkLevels(
    host: PullRequestHost,
    { author, headSha, baseRef }: PullRequest,
    { deleted, present }: ChangedPaths,
): Promise<FileReport[]> {
    const headFiles = new Map((await host.listFiles(headSha)).map((file) => [file.path, file]));
    const basePaths = (await host.listFiles(baseRef)).map(({ path }) => path);

    // What `level/` holds after a merge
    const mergedPaths = new Set([...basePaths.filter((path) => !deleted.has(path)), ...present]);
    const mergedLevelPaths = [...mergedPaths].filter((path) => path.startsWith('level/'));

    const reports: FileReport[] = [];

    for (const path of [...deleted].filter(isLevelPath)) {
        reports.push({ path, problems: checkOwner(path, author) });
    }

    for (const path of [...present].filter(isLevelPath)) {
        const file = headFiles.get(path);
        if (file === undefined) throw new Error(`The changed file ${quote(path)} is not in the commit`);

        const levelFile = { ...file, read: () => host.readBlob(file.sha) };
        const problems = await checkFile(levelFile, mergedLevelPaths);
        reports.push({ path, problems: [...checkOwner(path, author), ...problems] });
    }

    return reports;
}

function checkOwner(path: string, author: string): Problem[] {
    const parts = path.split('/');
    if (parts.length >= 3 && parts[1] === author) return [];

    return [
        createProblem(
            'owner',
            `You can only add, change or delete levels in your own folder, ${quote(`level/${author}/`)}. ` +
                'Its name has to match your GitHub username exactly, including capitals.',
        ),
    ];
}

function judge(
    { changedFileCount }: PullRequest,
    paths: readonly string[],
    reports: readonly FileReport[],
): Exclude<Verdict, 'no-levels'> {
    if (reports.some(({ problems }) => hasErrors(problems))) return 'invalid';
    if (changedFileCount > MAX_APPROVED_FILES || !paths.every(isLevelPath)) return 'needs-a-look';

    return 'approved';
}
