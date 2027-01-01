export interface PullRequest {
    readonly author: string;
    readonly headSha: string;
    readonly baseRef: string;
    readonly changedFileCount: number;
}

export interface ChangedFile {
    readonly path: string;
    readonly isRemoved: boolean;
    /** The old path, only for a rename. */
    readonly previousPath?: string;
}

export interface TreeFile {
    readonly path: string;
    readonly sha: string;
    readonly size: number;
    /** False for a symbolic link or a submodule. */
    readonly isRegular: boolean;
}

export interface PullRequestHost {
    readPullRequest(): Promise<PullRequest>;
    /** Rejects if the host can't list everything. */
    listChangedFiles(): Promise<readonly ChangedFile[]>;
    /** Every file at a branch or commit. Rejects if the host can't list everything. */
    listFiles(ref: string): Promise<readonly TreeFile[]>;
    readBlob(sha: string): Promise<Uint8Array>;
    /** Dismisses every earlier approval by the bot. */
    dismissApprovals(): Promise<void>;
    /** Creates or updates the bot's one comment, or deletes it for undefined. */
    setComment(body: string | undefined): Promise<void>;
    /** Rejects with ApprovalNotAllowedError if the repository setting is off. */
    approve(commitSha: string): Promise<void>;
}

/** The repository setting that lets GitHub Actions approve pull requests is off. */
export class ApprovalNotAllowedError extends Error {}
