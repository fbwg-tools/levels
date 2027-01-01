const MAX_QUOTED_CHARACTERS = 200;

/** A character outside the basic plane, such as an emoji, takes two code units. */
const MAX_QUOTED_CODE_UNITS = 2 * MAX_QUOTED_CHARACTERS;

const UNSAFE_CHARACTERS = /[\p{Control}\p{Format}\p{Line_Separator}\p{Paragraph_Separator}]/gu;

/** GitHub's runner takes this for the start of a command anywhere in a line of a log, not only at the start. */
const OLD_COMMAND_START = '##[';

export type Severity = 'error' | 'warning';

/** Every code that a problem can have, with its severity. */
export const PROBLEM_SEVERITIES = {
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
} as const satisfies Record<string, Severity>;

export type ProblemCode = keyof typeof PROBLEM_SEVERITIES;

export interface Problem {
    readonly severity: Severity;
    readonly code: ProblemCode;
    /** Anything from a level, a path or a pull request in here has gone through `quote`. */
    readonly message: string;
}

export interface FileReport {
    readonly path: string;
    readonly problems: readonly Problem[];
}

/** Creates a problem with the severity that belongs to its code. */
export function createProblem(code: ProblemCode, message: string): Problem {
    return { severity: PROBLEM_SEVERITIES[code], code, message };
}

/** Whether the problems make a level invalid. Warnings don't. */
export function hasErrors(problems: readonly Problem[]): boolean {
    return problems.some(({ severity }) => severity === 'error');
}

/**
 * Shows an untrusted value as JSON in one Markdown code span, which it can't break out of.
 * It can't start a workflow command in the log of CI either.
 * A long value is cut off. This is the only safe way to put such a value in a message.
 */
export function quote(value: unknown): string {
    const isText = typeof value === 'string';
    const { text, isCut } = cutOff(isText ? value : stringifyStart(value, MAX_QUOTED_CODE_UNITS));

    const json = isText ? JSON.stringify(text) : text;
    const safe = json
        .replaceAll('`', "'")
        .replaceAll(OLD_COMMAND_START, '\\u0023#[')
        .replace(UNSAFE_CHARACTERS, escapeCharacter);

    return `\`${safe}${isCut ? '…' : ''}\``;
}

function cutOff(text: string): { text: string; isCut: boolean } {
    // One code unit more than can fit shows whether there is more
    const characters = Array.from(text.slice(0, MAX_QUOTED_CODE_UNITS + 1));
    if (characters.length <= MAX_QUOTED_CHARACTERS) return { text, isCut: false };

    return { text: characters.slice(0, MAX_QUOTED_CHARACTERS).join(''), isCut: true };
}

/**
 * Gives the same text as `JSON.stringify`, but may stop once it is longer than `limit`.
 * `JSON.stringify` itself overflows the stack on a value that is nested deeply enough.
 */
function stringifyStart(value: unknown, limit: number): string {
    if (typeof value === 'string') return JSON.stringify(value.slice(0, limit + 1));
    if (typeof value !== 'object' || value === null) return String(JSON.stringify(value));

    const isList = Array.isArray(value);
    let text = isList ? '[' : '{';
    let separator = '';

    for (const [key, item] of Object.entries(value)) {
        text += separator;
        if (!isList) {
            text += `${stringifyStart(key, limit)}:`;
        }

        if (text.length > limit) return text;

        text += stringifyStart(item, limit - text.length);
        if (text.length > limit) return text;

        separator = ',';
    }

    return text + (isList ? ']' : '}');
}

function escapeCharacter(character: string): string {
    return character
        .split('')
        .map((codeUnit) => `\\u${codeUnit.charCodeAt(0).toString(16).padStart(4, '0')}`)
        .join('');
}
