// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { createLevelUrl } from '../publishing/published-level.ts';
import { renderLevels } from '../publishing/render-levels.ts';
import { setUpCopyButtons } from './copy-level.ts';

const FAILURE = "Couldn't copy. Download the level instead.";

const LAVA_MAZE = '{ "name": "Lava Maze é" }\n';

const ICE_CAVE = '{ "name": "Ice Cave" }\n';

/** The files that are online, by URL. */
let files: Map<string, string>;

let isOnline: boolean;

let clipboardText: string;

let isClipboardAllowed: boolean;

let isClicking: boolean;

/** Holds back every response until it resolves. */
let connection: Promise<void>;

class FakeClipboardItem {
    readonly data: Readonly<Record<string, Promise<Blob>>>;

    constructor(data: Readonly<Record<string, Promise<Blob>>>) {
        this.data = data;
    }
}

/** Like Safari, only accepts a write during the click itself. */
const FAKE_CLIPBOARD = {
    async write([item]: readonly FakeClipboardItem[]): Promise<void> {
        const isAllowed = isClipboardAllowed && isClicking;
        const blob = await item?.data['text/plain'];
        if (!isAllowed || !blob) throw new DOMException('Write permission denied.', 'NotAllowedError');

        clipboardText = await readBlob(blob);
    },
};

async function fakeFetch(input: string | URL): Promise<Response> {
    await connection;
    if (!isOnline) throw new TypeError('Failed to fetch');

    const content = files.get(new URL(input, document.baseURI).href);

    return content === undefined ? new Response('Not found', { status: 404 }) : new Response(content);
}

/** Keeps a byte order mark, which `Blob.text()` would hide. */
function readBlob(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            resolve(new TextDecoder('utf-8', { ignoreBOM: true }).decode(new Uint8Array(reader.result as ArrayBuffer)));
        };
        reader.onerror = () => {
            reject(new Error('The blob could not be read'));
        };
        reader.readAsArrayBuffer(blob);
    });
}

function setClipboard(clipboard: typeof FAKE_CLIPBOARD | undefined): void {
    Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true });
}

function putOnline(maker: string, name: string, content: string): void {
    files.set(new URL(`api/v1/${createLevelUrl(maker, name)}`, document.baseURI).href, content);
}

function findInLevel(name: string, selector: string): HTMLElement {
    const element = document.querySelector<HTMLElement>(`[data-name="${name}"] ${selector}`);
    if (!element) throw new Error(`There is no ${selector} for ${name}`);

    return element;
}

function buttonText(name = 'Lava Maze'): string | null {
    return findInLevel(name, '.level-copy').textContent;
}

function messageText(name = 'Lava Maze'): string | null {
    return findInLevel(name, '.level-message').textContent;
}

function startCopy(name = 'Lava Maze'): void {
    isClicking = true;
    findInLevel(name, '.level-copy').click();
    isClicking = false;
}

/** Lets everything finish that doesn't wait for the clock. */
async function settle(): Promise<void> {
    for (let turn = 0; turn < 20; turn++) {
        await new Promise((resolve) => setImmediate(resolve));
        await vi.advanceTimersByTimeAsync(0);
    }
}

async function copy(name = 'Lava Maze'): Promise<void> {
    startCopy(name);
    await settle();
}

/** Holds back the responses from now on, until the returned function is called. */
function holdResponses(): () => void {
    let release = (): void => undefined;
    connection = new Promise((resolve) => {
        release = resolve;
    });

    return release;
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.stubGlobal('fetch', fakeFetch);
    vi.stubGlobal('ClipboardItem', FakeClipboardItem);
    setClipboard(FAKE_CLIPBOARD);

    isOnline = true;
    clipboardText = 'something else';
    isClipboardAllowed = true;
    isClicking = false;
    connection = Promise.resolve();

    files = new Map();
    putOnline('Sam', 'Lava Maze', LAVA_MAZE);
    putOnline('Alex', 'Ice Cave', ICE_CAVE);

    document.body.innerHTML = renderLevels([
        { name: 'Ice Cave', maker: 'Alex', url: createLevelUrl('Alex', 'Ice Cave') },
        { name: 'Lava Maze', maker: 'Sam', url: createLevelUrl('Sam', 'Lava Maze') },
    ]);
    setUpCopyButtons();
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(navigator, 'clipboard');
});

describe('setting up', () => {
    test('shows the copy button of every level', () => {
        const buttons = [...document.querySelectorAll<HTMLElement>('.level-copy')];

        expect(buttons.map((button) => button.hidden)).toEqual([false, false]);
    });

    test('does nothing on a page without levels', () => {
        document.body.innerHTML = renderLevels([]);
        const before = document.body.innerHTML;

        setUpCopyButtons();

        expect(document.body.innerHTML).toBe(before);
    });
});

describe('copying', () => {
    test('puts the text of that level on the clipboard', async () => {
        await copy();

        expect(clipboardText).toBe(LAVA_MAZE);
        expect(buttonText()).toBe('Copied');
        expect(messageText()).toBe('');
        expect(buttonText('Ice Cave')).toBe('Copy JSON');
    });

    test('leaves out the byte order mark', async () => {
        putOnline('Sam', 'Lava Maze', `\uFEFF${LAVA_MAZE}`);

        await copy();

        expect(clipboardText).toBe(LAVA_MAZE);
    });

    test('says Copied only once the level is on the clipboard', async () => {
        const release = holdResponses();

        await copy();
        expect(buttonText()).toBe('Copy JSON');

        release();
        await settle();
        expect(buttonText()).toBe('Copied');
    });

    test('says Copied for 2 seconds', async () => {
        await copy();

        await vi.advanceTimersByTimeAsync(1999);
        expect(buttonText()).toBe('Copied');

        await vi.advanceTimersByTimeAsync(1);
        expect(buttonText()).toBe('Copy JSON');
    });

    test('starts the 2 seconds again after another click', async () => {
        await copy();
        await vi.advanceTimersByTimeAsync(1500);

        await copy();

        await vi.advanceTimersByTimeAsync(1999);
        expect(buttonText()).toBe('Copied');

        await vi.advanceTimersByTimeAsync(1);
        expect(buttonText()).toBe('Copy JSON');
    });
});

describe('failing', () => {
    test.each<[string, () => void]>([
        ['the level is gone', () => files.clear()],
        ['the network fails', () => (isOnline = false)],
        ['the clipboard refuses', () => (isClipboardAllowed = false)],
        ['the browser has no clipboard', () => setClipboard(undefined)],
        ['the browser has no ClipboardItem', () => vi.stubGlobal('ClipboardItem', undefined)],
    ])('shows the message if %s', async (_, breakCopying) => {
        breakCopying();

        await copy();

        expect(messageText()).toBe(FAILURE);
        expect(messageText('Ice Cave')).toBe('');
        expect(buttonText()).toBe('Copy JSON');
        expect(clipboardText).toBe('something else');
    });

    test('no longer says Copied if a second click within 2 seconds fails', async () => {
        await copy();
        isOnline = false;

        await copy();

        expect(messageText()).toBe(FAILURE);
        expect(buttonText()).toBe('Copy JSON');
    });

    test('clears the message as soon as the button is clicked again', async () => {
        isOnline = false;
        await copy();
        isOnline = true;

        startCopy();
        expect(messageText()).toBe('');

        await settle();
        expect(messageText()).toBe('');
        expect(buttonText()).toBe('Copied');
    });

    test('ignores an earlier click that fails after a later one succeeded', async () => {
        const failFirst = holdResponses();
        startCopy();
        connection = Promise.resolve();
        await copy();

        isOnline = false;
        failFirst();
        await settle();

        expect(messageText()).toBe('');
        expect(buttonText()).toBe('Copied');
    });
});
