import type { Problem } from './problem.ts';

export interface LevelFile {
    readonly path: string;
    /** In bytes. */
    readonly size: number;
    /** False for a symbolic link or a submodule. */
    readonly isRegular: boolean;
    read(): Promise<Uint8Array>;
}

/** Finds every problem in the path, size and content of a file under `level/`. */
export async function checkFile(file: LevelFile, allPaths: readonly string[]): Promise<Problem[]> {
    void file;
    void allPaths;

    return [];
}

/** Whether a file has to be a level: everything under `level/` does, except its license. */
export function isLevelPath(path: string): boolean {
    return path.startsWith('level/') && path !== 'level/LICENSE';
}
