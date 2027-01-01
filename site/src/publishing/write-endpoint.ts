import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { API_FOLDER } from './published-level.ts';
import type { LevelSource } from './read-levels.ts';

/** Where the index is in the endpoint. */
export const INDEX_PATH = 'levels.json';

/** Gives the content of the index. */
export function renderIndex(sources: readonly LevelSource[]): string {
    return JSON.stringify({ levels: sources.map(({ level }) => level) });
}

/** Gives the path of a level in the endpoint, which is its URL without the encoding. */
export function getLevelPath({ level }: LevelSource): string {
    return decodeURIComponent(level.url);
}

/** Writes the index and an exact copy of every level below `outDir`. */
export async function writeEndpoint(outDir: string, sources: readonly LevelSource[]): Promise<void> {
    const folder = join(outDir, API_FOLDER);

    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, INDEX_PATH), renderIndex(sources));

    for (const source of sources) {
        const path = join(folder, getLevelPath(source));

        await mkdir(dirname(path), { recursive: true });
        await copyFile(source.sourcePath, path);
    }
}
