// In-memory playground drafts only: no localStorage, sessionStorage, IndexedDB or cookies.
// Cleared when a topic closes, another topic opens, the library closes, or the student signs out.
const drafts = new Map<string, string>();

export function getPlaygroundDraft(topicSlug: string, starter: string): string {
  return drafts.has(topicSlug) ? drafts.get(topicSlug) ?? '' : starter;
}

export function setPlaygroundDraft(topicSlug: string, code: string): void {
  drafts.set(topicSlug, code);
}

export function clearPlaygroundDraft(topicSlug: string): void {
  drafts.delete(topicSlug);
}

/** Forget every draft so the next view starts clean. */
export function clearAllPlaygroundDrafts(): void {
  drafts.clear();
}
