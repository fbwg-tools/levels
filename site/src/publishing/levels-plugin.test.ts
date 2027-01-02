import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { build, createLogger, createServer } from 'vite';
import type { Logger, ViteDevServer } from 'vite';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';

import { createMinimalLevel, encodeLevel } from '../validation/minimal-level.fixture.ts';
import { createLevelsPlugins } from './levels-plugin.ts';
import type { IndexEntry } from './published-level.ts';

const SITE_ROOT = join(import.meta.dirname, '../..');

const VALID_CONTENT = encodeLevel(createMinimalLevel());

const HOSTILE_MAKER = `<img src=x onerror=alert(1)>"'&`;

/** `$&` and `` $` `` are special in the replacement of a string, and `%MODE%` in the HTML that Vite reads. */
const SPECIAL_MAKER = "$& $` $' $$ %MODE%";

/** In the HTML of a build, Vite takes this for a reference to one of its own files. */
const VITE_REFERENCE_NAME = `a__VITE_ASSET__${'b'.repeat(22)}__c`;

/** What GitHub Actions would run as a command if it was in the output of CI. */
const WORKFLOW_COMMAND = /^\s*::|##\[/m;

const SHA256 = /^[0-9a-f]{64}$/;

let root: string;

let outDir: string;

beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'publishing-'));
    outDir = join(root, 'dist');
});

afterEach(async () => {
    await rm(root, { recursive: true, force: true });
});

async function addFile(path: string, content: Uint8Array | string = VALID_CONTENT): Promise<void> {
    const fullPath = join(root, path);

    await mkdir(dirname(fullPath), { recursive: true });
    await writeFile(fullPath, content);
}

/** A valid level that differs from the others, so that two of them can't be mixed up. */
function createContent(id: number): Uint8Array {
    return encodeLevel({ ...createMinimalLevel(), nextobjectid: 1000 + id });
}

/** Hashes with another implementation than the code under test. */
async function hash(content: Uint8Array): Promise<string> {
    return Buffer.from(await crypto.subtle.digest('SHA-256', new Uint8Array(content))).toString('hex');
}

function createWarningContent(): Uint8Array {
    const level = createMinimalLevel();
    level.layers[2].objects.push({ id: 900, name: '', type: 'pusher', x: 0, y: 0, width: 32, height: 32 });

    return encodeLevel(level);
}

/** A logger that keeps everything, instead of printing it. */
function createMemoryLogger(lines: string[]): Logger {
    const add = (line: string): void => void lines.push(line);

    return { ...createLogger('silent'), info: add, warn: add, warnOnce: add, error: add };
}

/** Builds the real site with the levels of the temporary root, and gives what was printed. */
async function buildSite(levelsRoot = root): Promise<string> {
    const lines: string[] = [];

    await build({
        root: SITE_ROOT,
        base: './',
        configFile: false,
        logLevel: 'silent',
        customLogger: createMemoryLogger(lines),
        plugins: createLevelsPlugins(levelsRoot),
        build: { outDir, emptyOutDir: true },
    });

    return lines.join('\n');
}

function readPage(): Promise<string> {
    return readFile(join(outDir, 'index.html'), 'utf8');
}

async function readIndex(): Promise<unknown> {
    return JSON.parse(await readFile(join(outDir, 'api/v1/levels.json'), 'utf8'));
}

async function readEntries(): Promise<IndexEntry[]> {
    return ((await readIndex()) as { levels: IndexEntry[] }).levels;
}

/** Reads the file that a URL in the index leads to. */
function readPublished(url: string): Promise<Buffer> {
    return readFile(join(outDir, 'api/v1', decodeURIComponent(url)));
}

/** Lists the files of the endpoint, relative to its folder. */
async function listEndpoint(): Promise<string[]> {
    const folder = join(outDir, 'api');
    const entries = await readdir(folder, { recursive: true, withFileTypes: true });

    return entries
        .filter((entry) => !entry.isDirectory())
        .map((entry) => join(entry.parentPath, entry.name).slice(folder.length + 1))
        .sort();
}

/** Reads the makers and names from the list in the page, in order. */
function listPageLevels(html: string): string[] {
    return [...html.matchAll(/<li data-name="([^"]*)" data-maker="([^"]*)">/g)].map(([, name, maker]) =>
        [maker, name].join('/'),
    );
}

describe('build', () => {
    test('gives an empty index and says so in the page without levels', async () => {
        await addFile('level/LICENSE', 'Not a level');

        await buildSite();

        expect(await readIndex()).toEqual({ levels: [] });
        expect(await listEndpoint()).toEqual(['v1/levels.json']);
        expect(await readPage()).toContain('There are no levels yet.');
    });

    test('lists the levels by name and then maker, ignoring capitals', async () => {
        await addFile('level/Sam/tower.json');
        await addFile('level/alex/Tower.json');
        await addFile('level/Sam/Lava Maze.json');
        await addFile('level/Zoe/abyss.json');
        await addFile('level/Zoe/Level 2.json');
        await addFile('level/Zoe/Level 10.json');

        await buildSite();

        const sha256 = await hash(VALID_CONTENT);
        expect(await readIndex()).toEqual({
            levels: [
                { name: 'abyss', maker: 'Zoe', url: 'levels/Zoe/abyss.json', infoUrl: 'info/Zoe/abyss.json', sha256 },
                {
                    name: 'Lava Maze',
                    maker: 'Sam',
                    url: 'levels/Sam/Lava%20Maze.json',
                    infoUrl: 'info/Sam/Lava%20Maze.json',
                    sha256,
                },
                {
                    name: 'Level 10',
                    maker: 'Zoe',
                    url: 'levels/Zoe/Level%2010.json',
                    infoUrl: 'info/Zoe/Level%2010.json',
                    sha256,
                },
                {
                    name: 'Level 2',
                    maker: 'Zoe',
                    url: 'levels/Zoe/Level%202.json',
                    infoUrl: 'info/Zoe/Level%202.json',
                    sha256,
                },
                {
                    name: 'Tower',
                    maker: 'alex',
                    url: 'levels/alex/Tower.json',
                    infoUrl: 'info/alex/Tower.json',
                    sha256,
                },
                { name: 'tower', maker: 'Sam', url: 'levels/Sam/tower.json', infoUrl: 'info/Sam/tower.json', sha256 },
            ],
        });
        expect(listPageLevels(await readPage())).toEqual([
            'Zoe/abyss',
            'Sam/Lava Maze',
            'Zoe/Level 10',
            'Zoe/Level 2',
            'alex/Tower',
            'Sam/tower',
        ]);
    });

    test('puts makers that differ only in capitals in a fixed order', async () => {
        await addFile('level/sam/Tower.json');
        await addFile('level/Sam/tower.json');

        await buildSite();

        expect(await readIndex()).toMatchObject({ levels: [{ maker: 'Sam' }, { maker: 'sam' }] });
    });

    test('publishes every level byte for byte at its url', async () => {
        // A byte order mark, line breaks and a trailing newline would get lost if the JSON was written again
        const text = JSON.stringify(createMinimalLevel(), undefined, 2).replaceAll('\n', '\r\n');
        const contents: Record<string, Uint8Array> = {
            'levels/Sam/Lava%20Maze.json': new TextEncoder().encode(`\uFEFF${text}\r\n`),
            'levels/Sam/Tower.json': createContent(1),
            'levels/Alex/Tower.json': createContent(2),
        };
        for (const [url, content] of Object.entries(contents)) {
            await addFile(decodeURIComponent(url).replace('levels/', 'level/'), content);
        }

        await buildSite();

        const levels = await readEntries();
        expect(levels.map(({ url }) => url).sort()).toEqual(Object.keys(contents).sort());
        for (const { url } of levels) {
            const published = await readPublished(url);

            expect(published.equals(contents[url] ?? new Uint8Array())).toBe(true);
        }
    });

    test('gives every entry of the index its fields in a fixed order', async () => {
        await addFile('level/Sam/Lava Maze.json');
        await addFile('level/Alex/Tower.json');

        await buildSite();

        const entries = await readEntries();
        expect(entries.map((entry) => Object.keys(entry))).toEqual([
            ['name', 'maker', 'url', 'infoUrl', 'sha256'],
            ['name', 'maker', 'url', 'infoUrl', 'sha256'],
        ]);
    });

    test('publishes the hash of the exact bytes of every level, in the index and in its info file', async () => {
        const text = JSON.stringify({ ...createMinimalLevel(), note: 'Größe 迷宮 🔥' }, undefined, 2);
        const contents: Record<string, Uint8Array> = {
            'Alex/Tower': createContent(1),
            'Sam/Tower': createContent(2),
            'Sam/Lava Maze': new TextEncoder().encode(`\uFEFF${text.replaceAll('\n', '\r\n')}\r\n`),
        };
        for (const [path, content] of Object.entries(contents)) {
            await addFile(`level/${path}.json`, content);
        }

        await buildSite();

        const entries = await readEntries();
        expect(entries.map(({ maker, name }) => `${maker}/${name}`).sort()).toEqual(Object.keys(contents).sort());
        expect(new Set(entries.map(({ sha256 }) => sha256)).size).toBe(3);
        for (const { maker, name, url, infoUrl, sha256 } of entries) {
            expect(sha256).toMatch(SHA256);
            expect(sha256).toBe(await hash(contents[`${maker}/${name}`] ?? new Uint8Array()));
            expect(sha256).toBe(await hash(await readPublished(url)));
            expect(JSON.parse((await readPublished(infoUrl)).toString())).toEqual({ sha256 });
        }
    });

    test('changes only the hash of a level whose whitespace changed', async () => {
        await addFile('level/Sam/Maze.json', createContent(1));
        await addFile('level/Sam/Tower.json', createContent(2));
        await buildSite();
        const first = await readEntries();

        await buildSite();

        expect(await readEntries()).toEqual(first);

        const changed = Buffer.concat([createContent(2), Buffer.from(' ')]);
        await addFile('level/Sam/Tower.json', changed);
        await buildSite();

        const sha256 = await hash(changed);
        expect(sha256).not.toBe(first[1]?.sha256);
        expect(await readEntries()).toEqual([first[0], { ...first[1], sha256 }]);
    });

    test('publishes a level with only warnings, without printing it', async () => {
        await addFile('level/Sam/Tower.json', createWarningContent());

        const output = await buildSite();

        expect(await listEndpoint()).toEqual(['v1/info/Sam/Tower.json', 'v1/levels.json', 'v1/levels/Sam/Tower.json']);
        expect(await readIndex()).toMatchObject({ levels: [{ name: 'Tower' }] });
        expect(output).not.toContain('Tower');
    });

    test('leaves out a level with an error, and prints its path and errors once', async () => {
        const level = createMinimalLevel();
        level.layers[1].objects.pop();
        level.layers[1].objects.shift();
        level.layers[2].objects.push({ id: 900, name: '', type: 'pusher', x: 0, y: 0, width: 32, height: 32 });
        await addFile('level/Sam/Broken.json', encodeLevel(level));
        await addFile('level/LICENSE', 'Not a level');
        await addFile('level/Sam/Tower.json');

        const output = await buildSite();

        expect(output.match(/`"level\/Sam\/Broken\.json"`\n {4}error \S+: /g)).toHaveLength(1);
        expect(output).not.toContain('warning unknown-type');
        expect(await listEndpoint()).toEqual(['v1/info/Sam/Tower.json', 'v1/levels.json', 'v1/levels/Sam/Tower.json']);
        expect(await readIndex()).toMatchObject({ levels: [{ name: 'Tower' }] });
        expect(listPageLevels(await readPage())).toEqual(['Sam/Tower']);
    });

    test('leaves out both levels of a maker that differ only in capitals', async () => {
        await addFile('level/Sam/Tower.json');
        await addFile('level/Sam/tower.json');

        const output = await buildSite();

        expect(output.match(/error name-taken: /g)).toHaveLength(2);
        expect(await readIndex()).toEqual({ levels: [] });
        expect(await listEndpoint()).toEqual(['v1/levels.json']);
    });

    test('never prints a workflow command from a path', async () => {
        await addFile('level/Sam/a\n::error::b##[error]c.json');

        const output = await buildSite();

        expect(output).toContain('::error::b');
        expect(output).not.toMatch(WORKFLOW_COMMAND);
    });

    test('shows a maker with HTML as text', async () => {
        await addFile(`level/${HOSTILE_MAKER}/Tower.json`);

        await buildSite();

        const page = await readPage();
        expect(page).toContain('&lt;img src=x onerror=alert(1)&gt;&quot;&#39;&amp;</a>');
        expect(page).not.toContain('<img');
        expect(await listEndpoint()).toContain(`v1/levels/${HOSTILE_MAKER}/Tower.json`);

        const sha256 = await hash(VALID_CONTENT);
        const infoUrl = `info/${encodeURIComponent(HOSTILE_MAKER)}/Tower.json`;
        expect(await readIndex()).toEqual({
            levels: [
                {
                    name: 'Tower',
                    maker: HOSTILE_MAKER,
                    url: `levels/${encodeURIComponent(HOSTILE_MAKER)}/Tower.json`,
                    infoUrl,
                    sha256,
                },
            ],
        });
        expect(JSON.parse((await readPublished(infoUrl)).toString())).toEqual({ sha256 });
    });

    test('takes nothing in a name or maker as a pattern or variable', async () => {
        await addFile(`level/${SPECIAL_MAKER}/Tower.json`);

        await buildSite();

        expect(await readPage()).toContain('>$&amp; $` $&#39; $$ %MODE%</a>');
    });

    test('takes nothing in a name as a reference to a file of Vite', async () => {
        await addFile(`level/Sam/${VITE_REFERENCE_NAME}.json`);

        await buildSite();

        const [level] = listPageLevels(await readPage());
        expect(level?.replaceAll('&#95;', '_')).toBe(`Sam/${VITE_REFERENCE_NAME}`);
        expect(await listEndpoint()).toContain(`v1/levels/Sam/${VITE_REFERENCE_NAME}.json`);
    });

    test('leaves nothing behind of a level that was deleted', async () => {
        await addFile('level/Sam/Tower.json');
        await addFile('level/Alex/Maze.json');
        await buildSite();
        await rm(join(root, 'level/Sam'), { recursive: true });
        await addFile('level/Alex/Cave.json');

        await buildSite();

        expect(await listEndpoint()).toEqual([
            'v1/info/Alex/Cave.json',
            'v1/info/Alex/Maze.json',
            'v1/levels.json',
            'v1/levels/Alex/Cave.json',
            'v1/levels/Alex/Maze.json',
        ]);
        expect(await readIndex()).toMatchObject({ levels: [{ name: 'Cave' }, { name: 'Maze' }] });
        expect(listPageLevels(await readPage())).toEqual(['Alex/Cave', 'Alex/Maze']);
    });

    test('fails without a level folder', async () => {
        await expect(buildSite()).rejects.toThrow('ENOENT');
    });

    test('fails without a workflow command in the message', async () => {
        const error: unknown = await buildSite(join(root, 'missing\n::error::b##[error]c')).catch(
            (reason: unknown) => reason,
        );

        expect(String(error)).toContain('ENOENT');
        expect(String(error)).not.toMatch(WORKFLOW_COMMAND);
    });

    test('fails if the level folder is a link to another folder', async () => {
        await addFile('elsewhere/Sam/Tower.json');
        await symlink(join(root, 'elsewhere'), join(root, 'level'));

        await expect(buildSite()).rejects.toThrow('level is not a folder');
    });

    test('fails if the page has no place for the levels', async () => {
        await addFile('level/LICENSE', 'Not a level');
        await addFile('site/index.html', '<!doctype html><main></main>');

        const result = build({
            root: join(root, 'site'),
            configFile: false,
            logLevel: 'silent',
            customLogger: createMemoryLogger([]),
            plugins: createLevelsPlugins(root),
            build: { outDir, emptyOutDir: true },
        });

        await expect(result).rejects.toThrow('<!-- levels -->');
    });
});

interface Response {
    readonly status: number | undefined;
    readonly type: string | undefined;
    readonly body: Buffer;
}

describe('dev server', () => {
    let server: ViteDevServer;

    beforeEach(async () => {
        // There is no level folder yet, so this also shows that starting doesn't read it
        server = await createServer({
            root: SITE_ROOT,
            base: './',
            configFile: false,
            cacheDir: join(root, 'cache'),
            customLogger: createMemoryLogger([]),
            plugins: createLevelsPlugins(root),
            server: { host: '127.0.0.1', port: 0 },
        });
        await server.listen();
    });

    afterEach(async () => {
        await server.close();
    });

    /** Sends the path exactly as it is, while `fetch` would clean it up first. */
    function get(path: string): Promise<Response> {
        const address = server.httpServer?.address();
        if (!address || typeof address === 'string') throw new Error('The server has no port');

        return new Promise((resolve, reject) => {
            const options = { host: '127.0.0.1', port: address.port, path, headers: { accept: 'text/html,*/*' } };

            request(options, (response) => {
                const chunks: Buffer[] = [];

                response.on('data', (chunk: Buffer) => chunks.push(chunk));
                response.on('error', reject);
                response.on('end', () => {
                    const type = response.headers['content-type'];
                    resolve({ status: response.statusCode, type, body: Buffer.concat(chunks) });
                });
            })
                .on('error', reject)
                .end();
        });
    }

    async function getIndex(): Promise<unknown> {
        return JSON.parse((await get('/api/v1/levels.json')).body.toString());
    }

    async function getInfo(infoUrl: string): Promise<unknown> {
        return JSON.parse((await get(`/api/v1/${infoUrl}`)).body.toString());
    }

    test('serves the page, the index, the levels and their info files', async () => {
        const content = createContent(1);
        await addFile('level/Sam/Lava Maze.json', content);

        const page = await get('/');
        const index = await get('/api/v1/levels.json');
        const level = await get('/api/v1/levels/Sam/Lava%20Maze.json');
        const info = await get('/api/v1/info/Sam/Lava%20Maze.json');
        const sha256 = await hash(content);

        expect(page.status).toBe(200);
        expect(listPageLevels(page.body.toString())).toEqual(['Sam/Lava Maze']);
        expect(index.status).toBe(200);
        expect(index.type).toContain('application/json');
        expect(JSON.parse(index.body.toString())).toEqual({
            levels: [
                {
                    name: 'Lava Maze',
                    maker: 'Sam',
                    url: 'levels/Sam/Lava%20Maze.json',
                    infoUrl: 'info/Sam/Lava%20Maze.json',
                    sha256,
                },
            ],
        });
        expect(level.status).toBe(200);
        expect(level.type).toContain('application/json');
        expect(level.body.equals(content)).toBe(true);
        expect(info.status).toBe(200);
        expect(info.type).toContain('application/json');
        expect(JSON.parse(info.body.toString())).toEqual({ sha256 });
    });

    test('serves an empty index without levels', async () => {
        await mkdir(join(root, 'level'));

        expect(await getIndex()).toEqual({ levels: [] });
        expect((await get('/')).body.toString()).toContain('There are no levels yet.');
    });

    test('shows a level that was added, changed or deleted after a reload', async () => {
        await addFile('level/Sam/Tower.json');
        await get('/');
        await getIndex();
        const changed = createContent(2);
        await addFile('level/Sam/Tower.json', changed);
        await addFile('level/Alex/Maze.json');

        expect(await getIndex()).toMatchObject({ levels: [{ name: 'Maze' }, { name: 'Tower' }] });
        expect(listPageLevels((await get('/')).body.toString())).toEqual(['Alex/Maze', 'Sam/Tower']);
        expect((await get('/api/v1/levels/Sam/Tower.json')).body.equals(changed)).toBe(true);

        await rm(join(root, 'level/Sam/Tower.json'));

        expect(await getIndex()).toMatchObject({ levels: [{ name: 'Maze' }] });
        expect((await get('/api/v1/levels/Sam/Tower.json')).status).toBe(404);
    });

    test('gives the new hash of a level that changed, and none after it is deleted', async () => {
        const infoUrl = 'info/Sam/Tower.json';
        const original = createContent(1);
        await addFile('level/Sam/Tower.json', original);

        expect(await getIndex()).toMatchObject({ levels: [{ infoUrl, sha256: await hash(original) }] });
        expect(await getInfo(infoUrl)).toEqual({ sha256: await hash(original) });

        const changed = Buffer.concat([original, Buffer.from(' ')]);
        await addFile('level/Sam/Tower.json', changed);

        expect(await getIndex()).toMatchObject({ levels: [{ infoUrl, sha256: await hash(changed) }] });
        expect(await getInfo(infoUrl)).toEqual({ sha256: await hash(changed) });

        await rm(join(root, 'level/Sam/Tower.json'));

        expect(await getIndex()).toEqual({ levels: [] });
        expect((await get(`/api/v1/${infoUrl}`)).status).toBe(404);
    });

    test('ignores the query, and how the path is encoded', async () => {
        await addFile(`level/${HOSTILE_MAKER}/Tower.json`);
        const encoded = encodeURIComponent(HOSTILE_MAKER);

        const index = await get('/api/v1/levels.json?t=1');
        const level = await get(`/api/v1/levels/${encoded}/Tower.json?t=1`);
        const otherEncoding = await get(`/api/v1/levels/${encoded}/%54ower.json`);

        expect(JSON.parse(index.body.toString())).toMatchObject({ levels: [{ maker: HOSTILE_MAKER }] });
        expect(level.body.equals(VALID_CONTENT)).toBe(true);
        expect(otherEncoding.body.equals(VALID_CONTENT)).toBe(true);
    });

    test.each([
        '/api/v1',
        '/api/v1/',
        '/api/v1/levels',
        '/api/v1/levels/Sam/Missing.json',
        '/api/v1/levels/Sam/Broken.json',
        '/api/v1/levels/LICENSE',
        '/api/v1/info',
        '/api/v1/info/Sam/Missing.json',
        '/api/v1/info/Sam/Broken.json',
        '/api/v1/info/LICENSE',
        '/api/v1/levels/../../package.json',
        '/api/v1/levels/%2E%2E%2FLICENSE',
        '/api/v1/levels/%E0%A4%A.json',
    ])('answers %s with 404', async (path) => {
        await addFile('level/LICENSE', 'Not a level');
        await addFile('level/Sam/Broken.json', '{');
        await addFile('level/Sam/Tower.json');

        expect((await get(path)).status).toBe(404);
    });

    test('answers with an error if the levels can not be read', async () => {
        expect((await get('/api/v1/levels.json')).status).toBe(500);
        expect((await get('/')).status).toBe(500);
    });
});
