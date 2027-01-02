import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { API_FOLDER, createInfoUrl } from './published-level.ts';
import type { IndexEntry, LevelInfo } from './published-level.ts';
import type { LevelSource } from './read-levels.ts';

/** Where the index is in the endpoint. */
export const INDEX_PATH = 'levels.json';

/** Gives the info of a level from the exact bytes of its file. */
export function createLevelInfo(content: Uint8Array): LevelInfo {
    return { sha256: createHash('sha256').update(content).digest('hex') };
}

/** Gives the entry of a level in the index, without the path of its source. */
export function createIndexEntry({ level }: LevelSource, { sha256 }: LevelInfo): IndexEntry {
    const { name, maker, url } = level;

    return { name, maker, url, infoUrl: createInfoUrl(maker, name), sha256 };
}

/** Gives the content of the index. */
export function renderIndex(entries: readonly IndexEntry[]): string {
    return JSON.stringify({ levels: entries });
}

/** Gives the content of an info file. */
export function renderInfo(info: LevelInfo): string {
    return JSON.stringify(info);
}

/** Gives the path of a level in the endpoint, which is its URL without the encoding. */
export function getLevelPath({ level }: LevelSource): string {
    return decodeURIComponent(level.url);
}

/** Gives the path of an info file in the endpoint, which is its URL without the encoding. */
export function getInfoPath({ level }: LevelSource): string {
    return decodeURIComponent(createInfoUrl(level.maker, level.name));
}

/** Writes an exact copy and the info file of every level below `outDir`, and then the index. */
export async function writeEndpoint(outDir: string, sources: readonly LevelSource[]): Promise<void> {
    const folder = join(outDir, API_FOLDER);
    const entries: IndexEntry[] = [];

    for (const source of sources) {
        // Read only once, so the copy and both hashes fit together even if the file changes during the build
        const content = await readFile(source.sourcePath);
        const info = createLevelInfo(content);

        await writeFileInFolder(join(folder, getLevelPath(source)), content);
        await writeFileInFolder(join(folder, getInfoPath(source)), renderInfo(info));
        entries.push(createIndexEntry(source, info));
    }

    await writeFileInFolder(join(folder, INDEX_PATH), renderIndex(entries));
}

async function writeFileInFolder(path: string, content: string | Uint8Array): Promise<void> {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content);
}
