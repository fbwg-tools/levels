import type { FileReport } from '../validation/problem.ts';
import type { Verdict } from './verdict.ts';

/** Writes the comment that explains the result to the maker, as GitHub Markdown. */
export function renderComment(verdict: Exclude<Verdict, 'no-levels'>, reports: readonly FileReport[]): string {
    void verdict;
    void reports;

    return '';
}
