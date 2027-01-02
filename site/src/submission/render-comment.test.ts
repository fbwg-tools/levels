import { describe, expect, test } from 'vitest';

import { createProblem, quote } from '../validation/problem.ts';
import type { FileReport } from '../validation/problem.ts';
import { renderComment } from './render-comment.ts';

const PATH = 'level/Sam/Lava Maze.json';

const MAX_LENGTH = 60_000;

const ZERO_WIDTH_SPACE = '\u200b';

/** Renders one error with this message, and gives the text that shows it. */
function renderMessage(message: string): string {
    const comment = renderComment('invalid', [{ path: PATH, problems: [createProblem('json', message)] }]);
    const start = '- **Error:** ';

    return comment.slice(comment.indexOf(start) + start.length);
}

function countLines(comment: string, start: string): number {
    return comment.split('\n').filter((line) => line.startsWith(start)).length;
}

function countLeftOut(comment: string): number {
    return Number(/\*\*(\d+) more problems? (?:is|are) left out/.exec(comment)?.[1] ?? 0);
}

describe('the result', () => {
    test('says that valid levels are valid and wait for a maintainer, not that they were approved', () => {
        const comment = renderComment('approved', []);

        expect(comment).toMatch(/^\*\*The levels in this pull request are valid\.\*\*/);
        expect(comment).toContain('a maintainer');
        expect(comment).toContain('merge');
        expect(comment).not.toMatch(/approved/i);
    });

    test('tells the maker of an invalid level to push a fix to the same branch', () => {
        const comment = renderComment('invalid', [{ path: PATH, problems: [createProblem('json', 'Not JSON.')] }]);

        expect(comment).toMatch(/^\*\*This pull request has errors/);
        expect(comment).toContain('push the fix to the same branch');
    });

    test('says that a maintainer has to look', () => {
        const comment = renderComment('needs-a-look', []);

        expect(comment).toMatch(/^\*\*No errors found, but a maintainer has to look/);
    });

    test.each(['approved', 'needs-a-look'] as const)('lists the warnings when the result is %s', (verdict) => {
        const problems = [createProblem('narrow-pool', 'The pool is too narrow.')];

        const comment = renderComment(verdict, [{ path: PATH, problems }]);

        expect(comment).toContain("Warnings don't have to be fixed");
        expect(comment).toContain('- **Warning:** The pool is too narrow.');
    });

    test('does not mention warnings when there are none', () => {
        expect(renderComment('approved', [{ path: PATH, problems: [] }])).not.toMatch(/warning/i);
    });
});

describe('the problems', () => {
    test('are listed per file, errors before warnings, without files that have none', () => {
        const comment = renderComment('invalid', [
            {
                path: 'level/Sam/B.json',
                problems: [
                    createProblem('narrow-pool', 'Warning one.'),
                    createProblem('character', 'Error one.'),
                    createProblem('unknown-id', 'Warning two.'),
                    createProblem('portal-pair', 'Error two.'),
                ],
            },
            { path: 'level/Sam/Fine.json', problems: [] },
            { path: 'level/Sam/A.json', problems: [createProblem('json', 'Error three.')] },
        ]);

        expect(comment.slice(comment.indexOf('###'))).toBe(
            [
                '### `"level/Sam/B.json"`',
                '',
                '- **Error:** Error one.',
                '- **Error:** Error two.',
                '- **Warning:** Warning one.',
                '- **Warning:** Warning two.',
                '',
                '### `"level/Sam/A.json"`',
                '',
                '- **Error:** Error three.',
            ].join('\n'),
        );
        expect(countLeftOut(comment)).toBe(0);
    });
});

describe('untrusted text', () => {
    const HOSTILE = '`` ` **b** [x](https://example.com) ![i](//e.com/i.png) <img src=x> <!-- @sam #1\n\n# Big\n- x';

    test('in a path is shown in one code span', () => {
        const comment = renderComment('invalid', [{ path: HOSTILE, problems: [createProblem('path', 'Wrong.')] }]);

        expect(comment.split('\n')).toContain(`### ${quote(HOSTILE)}`);
        expect(comment.split('\n').filter((line) => line.startsWith('#'))).toHaveLength(1);
    });

    test('that went through quote stays as it is', () => {
        const message = `The type ${quote(HOSTILE)} is not ${quote('a'.repeat(201))}, ${quote('@sam')}, ${quote('##[error]')}.`;

        expect(renderMessage(message)).toBe(message);
    });

    test('leaves plain sentences as they are', () => {
        const message = "The pool at (3, 4) is 2 tiles wide. That isn't enough: make it 3 - or more!";

        expect(renderMessage(message)).toBe(message);
    });

    test.each([
        ['formatting', '**b** _i_ ~~s~~', '\\*\\*b\\*\\* \\_i\\_ \\~\\~s\\~\\~'],
        ['a link', '[x](y)', '\\[x\\](y)'],
        ['an image', '![x](y)', '!\\[x\\](y)'],
        ['HTML', '<b>', '\\<b\\>'],
        ['an HTML comment', '<!--', '\\<!--'],
        ['an entity', '&lt;', '\\&lt;'],
        ['a backslash that would undo an escape', '\\<b>', '\\\\\\<b\\>'],
        ['a mention', '@sam', `@${ZERO_WIDTH_SPACE}sam`],
        ['an e-mail address', 'a@b.com', `a@${ZERO_WIDTH_SPACE}b.com`],
        ['an issue', '#1', `#${ZERO_WIDTH_SPACE}1`],
        ['an issue of another repository', 'a/b#1', `a/${ZERO_WIDTH_SPACE}b#${ZERO_WIDTH_SPACE}1`],
        ['an issue by its path', '/issues/1', ['/', 'issues/', '1'].join(ZERO_WIDTH_SPACE)],
        ['an issue with GH', 'gh-1', `gh-${ZERO_WIDTH_SPACE}1`],
        ['a commit', 'ef1139b', `ef1139${ZERO_WIDTH_SPACE}b`],
        ['a bare URL', 'https://e.com', ['https:', '/', '/', 'e.com'].join(ZERO_WIDTH_SPACE)],
        ['a bare domain', 'WWW.e.com', `WWW${ZERO_WIDTH_SPACE}.e.com`],
        ['a bare domain after a character that is escaped', '_www.e.com', `\\_www${ZERO_WIDTH_SPACE}.e.com`],
        ['an emoji code', ':tada:', `:${ZERO_WIDTH_SPACE}tada:`],
        ['a formula', '$x$', ['', '\\$', 'x', '\\$', ''].join(ZERO_WIDTH_SPACE)],
    ])('outside a code span cannot add %s', (_, message, expected) => {
        expect(renderMessage(message)).toBe(expected);
    });

    test.each(['\n\n', '\r\n', '\r', '\u2028', '\u0000', '\u202e'])('cannot add a line or hide text with %j', (gap) => {
        expect(renderMessage(`a${gap}# b`)).toBe(`a #${ZERO_WIDTH_SPACE} b`);
        expect(renderMessage(`\`a${gap}# b\``)).toBe('`a # b`');
    });

    test.each([
        ['one that is never closed', '`@sam', `\\\`@${ZERO_WIDTH_SPACE}sam`],
        ['one before a quoted value', '` is not `"@sam"`', `\` is not \`"@${ZERO_WIDTH_SPACE}sam"\\\``],
        ['a pair', '``@sam', `\\\`\\\`@${ZERO_WIDTH_SPACE}sam`],
        ['pairs on both sides', '``@sam``', '\\``@sam`\\`'],
    ])('with stray backticks is escaped or in a code span: %s', (_, message, expected) => {
        expect(renderMessage(message)).toBe(expected);
    });
});

describe('a comment that is too long', () => {
    const error = createProblem('character', 'The spawn of Fireboy is missing.');
    const warning = createProblem('unknown-id', `The id ${quote(123)} is not known.`);

    test('stops between two problems, and counts what is left out', () => {
        const comment = renderComment('invalid', [{ path: PATH, problems: Array.from({ length: 5000 }, () => error) }]);

        const shown = countLines(comment, `- **Error:** ${error.message}`);
        expect(comment.length).toBeLessThanOrEqual(MAX_LENGTH);
        expect(comment.length).toBeGreaterThan(MAX_LENGTH - 200);
        expect(countLines(comment, '- ')).toBe(shown);
        expect(countLeftOut(comment)).toBe(5000 - shown);
        // It can't check the owner, so it doesn't list every problem of a pull request
        expect(comment).toContain('`notch run validate` lists every problem inside the levels.');
    });

    test('leaves out warnings before errors, also those of an earlier file', () => {
        const reports: FileReport[] = [
            { path: 'level/Sam/A.json', problems: [...Array.from({ length: 2000 }, () => warning), error] },
            { path: 'level/Sam/B.json', problems: Array.from({ length: 500 }, () => error) },
            { path: 'level/Sam/C.json', problems: [warning] },
        ];

        const comment = renderComment('invalid', reports);

        const warnings = countLines(comment, '- **Warning:**');
        expect(comment.length).toBeLessThanOrEqual(MAX_LENGTH);
        expect(countLines(comment, '- **Error:**')).toBe(501);
        expect(warnings).toBeGreaterThan(0);
        expect(countLeftOut(comment)).toBe(2001 - warnings);
        expect(comment).not.toContain('C.json');
    });

    test('leaves out every warning when not all errors fit', () => {
        const comment = renderComment('invalid', [
            { path: 'level/Sam/A.json', problems: [warning] },
            { path: 'level/Sam/B.json', problems: Array.from({ length: 5000 }, () => error) },
        ]);

        expect(countLines(comment, '- **Warning:**')).toBe(0);
        expect(countLeftOut(comment)).toBe(5001 - countLines(comment, '- **Error:**'));
    });

    test('counts one problem in the singular, even if it is too long by itself', () => {
        const comment = renderComment('invalid', [
            { path: PATH, problems: [createProblem('json', '*'.repeat(1_000_000))] },
        ]);

        expect(comment.length).toBeLessThanOrEqual(MAX_LENGTH);
        expect(comment).toContain('**1 more problem is left out');
        expect(comment).not.toContain('###');
    });

    test.each([
        ['one file', 1, 100_000],
        ['as many files', 100_000, 1],
    ])('is made quickly from 100,000 problems in %s', (_, files, problemsPerFile) => {
        const problems = Array.from({ length: problemsPerFile }, () => error);
        const reports = Array.from({ length: files }, (_, index) => ({ path: `level/Sam/${index}.json`, problems }));

        const start = performance.now();
        const comment = renderComment('invalid', reports);
        const duration = performance.now() - start;

        expect(comment.length).toBeLessThanOrEqual(MAX_LENGTH);
        expect(countLeftOut(comment)).toBe(100_000 - countLines(comment, '- '));
        expect(duration).toBeLessThan(1000);
    });
});
