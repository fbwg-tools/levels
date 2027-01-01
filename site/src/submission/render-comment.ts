import { quote } from '../validation/problem.ts';
import type { FileReport, Severity } from '../validation/problem.ts';
import type { Verdict } from './verdict.ts';

/** GitHub refuses a comment over 65,536 characters. The rest is room for what identifies the comment as ours. */
const MAX_LENGTH = 60_000;

const BLANK_LINE = '\n\n';

const RESULTS: Readonly<Record<Exclude<Verdict, 'no-levels'>, string>> = {
    approved:
        '**The levels in this pull request are valid.** ' +
        "You don't have to do anything else: a maintainer takes a last look and merges it.",
    invalid:
        "**This pull request has errors, so it can't be merged yet.** " +
        'Fix the errors below, and push the fix to the same branch. ' +
        "It is then checked again, so you don't need to open a new pull request.",
    'needs-a-look':
        '**No errors found, but a maintainer has to look at this pull request.** ' +
        'It changes files that are not levels, or more than 100 files. ' +
        "You don't have to do anything else.",
};

const WARNINGS_NOTE = "Warnings don't have to be fixed, but check whether you meant it that way.";

const LABELS: Readonly<Record<Severity, string>> = { error: 'Error', warning: 'Warning' };

/** Writes the comment that explains the result to the maker, as GitHub Markdown. */
export function renderComment(verdict: Exclude<Verdict, 'no-levels'>, reports: readonly FileReport[]): string {
    const errorCount = countProblems(reports, 'error');
    const warningCount = countProblems(reports, 'warning');
    const problemCount = errorCount + warningCount;

    const intro = [RESULTS[verdict], ...(warningCount > 0 ? [WARNINGS_NOTE] : [])].join(BLANK_LINE);
    const longestNote = renderLeftOutNote(problemCount);
    const { sections, shownCount } = renderSections(
        reports,
        MAX_LENGTH - intro.length - BLANK_LINE.length - longestNote.length,
    );

    const leftOutCount = problemCount - shownCount;
    const note = leftOutCount > 0 ? [renderLeftOutNote(leftOutCount)] : [];

    return [intro, ...sections, ...note].join(BLANK_LINE);
}

function countProblems(reports: readonly FileReport[], severity: Severity): number {
    return reports.reduce(
        (count, { problems }) => count + problems.filter((problem) => problem.severity === severity).length,
        0,
    );
}

function renderLeftOutNote(count: number): string {
    const subject = count === 1 ? '1 more problem is' : `${count} more problems are`;

    return (
        `**${subject} left out, because this comment would be too long.** ` +
        '`notch run validate` lists every problem inside the levels.'
    );
}

/** Gives a section per file with as many problems as fit: first the errors of every file, then the warnings. */
function renderSections(
    reports: readonly FileReport[],
    maxLength: number,
): { sections: readonly string[]; shownCount: number } {
    // A section is a heading and a list, in the order of the files
    const sections = new Map<FileReport, { heading: string; lines: string[] }>();
    let length = 0;
    let shownCount = 0;

    const addProblems = (severity: Severity): boolean => {
        for (const report of reports) {
            for (const problem of report.problems) {
                if (problem.severity !== severity) continue;

                const section = sections.get(report) ?? { heading: `### ${quote(report.path)}`, lines: [] };
                const line = `- **${LABELS[severity]}:** ${escapeMessage(problem.message)}`;
                const headingLength = section.lines.length === 0 ? section.heading.length + 2 * BLANK_LINE.length : 0;

                length += headingLength + line.length + 1;
                if (length > maxLength) return false;

                section.lines.push(line);
                sections.set(report, section);
                shownCount++;
            }
        }

        return true;
    };

    if (addProblems('error')) {
        addProblems('warning');
    }

    return {
        sections: reports.flatMap((report) => {
            const section = sections.get(report);

            return section ? [`${section.heading}${BLANK_LINE}${section.lines.join('\n')}`] : [];
        }),
        shownCount,
    };
}

/**
 * Escapes everything in a message outside its code spans, in case a value didn't go through `quote`.
 * That includes backticks without a partner, so GitHub finds the same code spans as this function.
 */
function escapeMessage(message: string): string {
    // `quote` never leaves these characters in a value. A line break would end the code span or the list
    const line = message.replace(/[\p{Control}\p{Format}\p{Line_Separator}\p{Paragraph_Separator}]+/gu, ' ');

    // The capture group puts the code spans at the odd places
    return line
        .split(/(`[^`]+`)/)
        .map((part, index) => (index % 2 === 0 ? escapeText(part) : part))
        .join('');
}

/** Escapes Markdown and HTML, and breaks up what GitHub links by itself, which a backslash doesn't stop. */
function escapeText(text: string): string {
    return (
        text
            .replace(/[\\`*_[\]<>~&]/g, '\\$&')
            // GitHub finds a formula after it has undone the escapes, unless both sides are broken up
            .replace(/\$/g, '\u200b\\$$\u200b')
            .replace(/[@#]|[:/](?=\S)|GH-(?=\d)|www(?=\.)|[\da-f]{6}(?=[\da-f])/gi, '$&\u200b')
    );
}
