import { describe, expect, test } from 'vitest';

import { createProblem, hasErrors, PROBLEM_SEVERITIES, quote } from './problem.ts';

describe('PROBLEM_SEVERITIES', () => {
    test('holds every code of the spec with its severity', () => {
        expect(PROBLEM_SEVERITIES).toEqual({
            path: 'error',
            name: 'error',
            'name-taken': 'error',
            owner: 'error',
            'too-large': 'error',
            json: 'error',
            'not-a-level': 'error',
            layer: 'error',
            'ground-encoding': 'error',
            'ground-size': 'error',
            'chars-tileset': 'error',
            character: 'error',
            'portal-pair': 'error',
            'narrow-pool': 'warning',
            'unknown-id': 'warning',
            'unknown-type': 'warning',
        });
    });
});

describe('createProblem', () => {
    test('gives an error for a code that makes a level invalid', () => {
        expect(createProblem('json', 'Not JSON')).toEqual({ severity: 'error', code: 'json', message: 'Not JSON' });
    });

    test('gives a warning for a code that does not', () => {
        expect(createProblem('narrow-pool', 'Too narrow')).toEqual({
            severity: 'warning',
            code: 'narrow-pool',
            message: 'Too narrow',
        });
    });
});

describe('hasErrors', () => {
    const error = createProblem('json', '');
    const warning = createProblem('narrow-pool', '');

    test('is false without problems', () => {
        expect(hasErrors([])).toBe(false);
    });

    test('is false with only warnings', () => {
        expect(hasErrors([warning, warning])).toBe(false);
    });

    test('is true with an error among warnings', () => {
        expect(hasErrors([warning, error])).toBe(true);
    });
});

describe('quote', () => {
    test.each([
        ['text', 'Lava Maze', '`"Lava Maze"`'],
        ['empty text', '', '`""`'],
        ['a number', -1.5, '`-1.5`'],
        ['true', true, '`true`'],
        ['false', false, '`false`'],
        ['null', null, '`null`'],
        ['a list', [1, 'a', [null], {}], '`[1,"a",[null],{}]`'],
        ['an empty list', [], '`[]`'],
        ['an object', { a: 1, 'b"': { c: [] } }, '`{"a":1,"b\\"":{"c":[]}}`'],
        ['undefined', undefined, '`undefined`'],
    ])('shows %s as JSON in a code span', (_, value, expected) => {
        expect(quote(value)).toBe(expected);
    });

    test('escapes quotes and backslashes like JSON', () => {
        expect(quote('a"b\\c')).toBe('`"a\\"b\\\\c"`');
    });

    test('leaves Markdown, HTML, mentions and other alphabets as they are', () => {
        expect(quote('**[x](y)** <b> @sam é 火 😀')).toBe('`"**[x](y)** <b> @sam é 火 😀"`');
    });

    test.each([
        ['text', '`a``b', "`\"'a''b\"`"],
        ['a list', ['`'], '`["\'"]`'],
        ['a key', { '`': 1 }, '`{"\'":1}`'],
    ])('replaces backticks in %s, so that the code span stays closed', (_, value, expected) => {
        expect(quote(value)).toBe(expected);
    });

    test.each([
        ['a newline', '\n', '\\n'],
        ['a null character', '\u0000', '\\u0000'],
        ['an escape character', '\u001b', '\\u001b'],
        ['a delete character', '\u007f', '\\u007f'],
        ['a C1 control character', '\u0085', '\\u0085'],
        ['a zero-width space', '\u200b', '\\u200b'],
        ['a right-to-left override', '\u202e', '\\u202e'],
        ['a byte order mark', '\ufeff', '\\ufeff'],
        ['a format character outside the basic plane', '\u{e0001}', '\\udb40\\udc01'],
        ['a line separator', '\u2028', '\\u2028'],
        ['a paragraph separator', '\u2029', '\\u2029'],
        ['half a surrogate pair', '\ud83d', '\\ud83d'],
    ])('escapes %s', (_, character, escaped) => {
        expect(quote(`a${character}b`)).toBe(`\`"a${escaped}b"\``);
        expect(quote({ [character]: 1 })).toBe(`\`{"${escaped}":1}\``);
    });

    test.each([
        ['text', '##[error]x', '`"\\u0023#[error]x"`'],
        ['text with more number signs', '###[a]##[b]', '`"#\\u0023#[a]\\u0023#[b]"`'],
        ['a nested value', [{ a: '##[error]' }], '`[{"a":"\\u0023#[error]"}]`'],
        ['a key', { '##[error]': 1 }, '`{"\\u0023#[error]":1}`'],
        ['text after a backslash', '\\##[error]', '`"\\\\\\u0023#[error]"`'],
    ])('escapes the start of an old workflow command in %s, as valid JSON', (_, value, expected) => {
        const quoted = quote(value);

        expect(quoted).toBe(expected);
        expect(JSON.parse(quoted.slice(1, -1))).toEqual(value);
    });

    test('leaves number signs and brackets that are not such a command as they are', () => {
        expect(quote('#[a] ## [b] ##')).toBe('`"#[a] ## [b] ##"`');
    });

    test('escapes the start of an old workflow command at the limit, without counting the escape', () => {
        const start = 'a'.repeat(197);

        expect(quote(`${start}##[`)).toBe(`\`"${start}\\u0023#["\``);
        expect(quote(`${start}##[b`)).toBe(`\`"${start}\\u0023#["…\``);
        expect(quote(`${start}a##[`)).toBe(`\`"${start}a##"…\``);
        // A bracket and a quote come before the text
        expect(quote([`${start.slice(2)}##[b`])).toBe(`\`["${start.slice(2)}\\u0023#[…\``);
    });

    test.each([199, 200])('shows all of a text of %i characters', (length) => {
        expect(quote('a'.repeat(length))).toBe(`\`"${'a'.repeat(length)}"\``);
    });

    test('cuts off a text of 201 characters', () => {
        expect(quote('a'.repeat(201))).toBe(`\`"${'a'.repeat(200)}"…\``);
    });

    test('counts an emoji as one character, and never cuts it in half', () => {
        expect(quote('😀'.repeat(200))).toBe(`\`"${'😀'.repeat(200)}"\``);
        expect(quote('😀'.repeat(201))).toBe(`\`"${'😀'.repeat(200)}"…\``);
    });

    test('shows all of the longest valid path', () => {
        const path = `level/${'m'.repeat(39)}/${'n'.repeat(64)}.json`;

        expect(quote(path)).toBe(`\`"${path}"\``);
    });

    test('shows all of a list of 200 characters, and cuts off a longer one', () => {
        // Two brackets, two quotes and the text
        const fitting = ['a'.repeat(196)];
        const tooLong = ['a'.repeat(197)];

        expect(quote(fitting)).toBe(`\`["${'a'.repeat(196)}"]\``);
        expect(quote(tooLong)).toBe(`\`["${'a'.repeat(197)}"…\``);
    });

    test('handles lists and objects that are nested very deeply', () => {
        const lists: unknown = JSON.parse('['.repeat(400_000) + ']'.repeat(400_000));
        // JSON.stringify overflows the stack on number-like keys, not on others
        const objects: unknown = JSON.parse('{"1":'.repeat(150_000) + '1' + '}'.repeat(150_000));

        expect(quote(lists)).toBe(`\`${'['.repeat(200)}…\``);
        expect(quote(objects)).toBe(`\`${'{"1":'.repeat(40)}…\``);
    });
});
