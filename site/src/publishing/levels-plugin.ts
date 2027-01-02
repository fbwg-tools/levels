import { readFile } from 'node:fs/promises';
import type { Connect, Logger, Plugin } from 'vite';

import { renderFileReport } from '../validation/check-level-folder.ts';
import { API_FOLDER } from './published-level.ts';
import type { IndexEntry, LevelInfo } from './published-level.ts';
import { readLevels } from './read-levels.ts';
import type { LevelSource } from './read-levels.ts';
import { LEVELS_PLACEHOLDER, renderLevels } from './render-levels.ts';
import {
    INDEX_PATH,
    createIndexEntry,
    createLevelInfo,
    getInfoPath,
    getLevelPath,
    renderIndex,
    renderInfo,
    writeEndpoint,
} from './write-endpoint.ts';

/** Publishes the levels in the `level/` folder of `root`, both in the page and as the endpoint. */
export function createLevelsPlugins(root: string): Plugin[] {
    // Read once per build, so the page and the endpoint always hold the same levels
    let builtSources: readonly LevelSource[] = [];
    let logger: Logger;

    return [
        {
            name: 'levels:page',
            transformIndexHtml: {
                // After Vite, which would read names as HTML, files or variables
                order: 'post',
                handler: async (html, { server }) => {
                    return insertLevels(html, server ? (await readLevels(root)).sources : builtSources);
                },
            },
        },
        {
            name: 'levels:build',
            apply: 'build',
            configResolved(config) {
                logger = config.logger;
            },
            async buildStart() {
                const { sources, rejected } = await readLevels(root);

                builtSources = sources;
                for (const report of rejected) {
                    logger.warn(`Not published: ${renderFileReport(report)}`);
                }
            },
            async writeBundle({ dir }) {
                if (!dir) throw new Error('The build has no output folder');

                await writeEndpoint(dir, builtSources);
            },
        },
        {
            name: 'levels:dev',
            apply: 'serve',
            configureServer(server) {
                server.middlewares.use(`/${API_FOLDER}`, createEndpointMiddleware(root));
            },
        },
    ];
}

function insertLevels(html: string, sources: readonly LevelSource[]): string {
    if (!html.includes(LEVELS_PLACEHOLDER)) throw new Error(`The page has no ${LEVELS_PLACEHOLDER}`);

    // Vite still replaces its own `__VITE_ASSET__` after this, so a name may not look like that
    const list = renderLevels(sources.map(({ level }) => level)).replaceAll('__VITE_', '&#95;_VITE_');

    // A function, because `$&` is special in a string
    return html.replace(LEVELS_PLACEHOLDER, () => list);
}

/** Answers like the built endpoint, but reads the levels again for every request. */
function createEndpointMiddleware(root: string): Connect.NextHandleFunction {
    return async (request, response, next) => {
        try {
            const content = await readEndpointFile(root, request.url ?? '/');

            response.statusCode = content === undefined ? 404 : 200;
            response.setHeader('Content-Type', content === undefined ? 'text/plain' : 'application/json');
            response.setHeader('Cache-Control', 'no-cache');
            response.end(content ?? 'Not found');
        } catch (error) {
            next(error);
        }
    };
}

/** Gives the content at a URL below the endpoint, or nothing if there is no such file. */
async function readEndpointFile(root: string, url: string): Promise<string | Uint8Array | undefined> {
    const path = decodePath(url);
    if (path === undefined) return undefined;

    const { sources } = await readLevels(root);
    if (path === `/${INDEX_PATH}`) return renderIndex(await readIndexEntries(sources));

    for (const source of sources) {
        if (path === `/${getLevelPath(source)}`) return readFile(source.sourcePath);
        if (path === `/${getInfoPath(source)}`) return renderInfo(await readLevelInfo(source));
    }

    return undefined;
}

async function readIndexEntries(sources: readonly LevelSource[]): Promise<IndexEntry[]> {
    const entries: IndexEntry[] = [];

    // One by one, so the content of only one level is in memory
    for (const source of sources) {
        entries.push(createIndexEntry(source, await readLevelInfo(source)));
    }

    return entries;
}

async function readLevelInfo({ sourcePath }: LevelSource): Promise<LevelInfo> {
    return createLevelInfo(await readFile(sourcePath));
}

/** Decodes the path of a URL without its query, or gives nothing if that isn't possible. */
function decodePath(url: string): string | undefined {
    try {
        return decodeURIComponent(url.replace(/\?.*$/s, ''));
    } catch {
        return undefined;
    }
}
