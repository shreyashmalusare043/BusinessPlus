import type { BillForm } from '@/types';

export interface BillDraft {
  id: string;
  data: BillForm;
  createdAt: string;
  updatedAt: string;
}

function getStorageKey(userId: string): string {
  return `businessplus:bill-drafts:${userId}`;
}

export function getBillDrafts(userId: string): BillDraft[] {
  const stored = localStorage.getItem(getStorageKey(userId));
  if (!stored) return [];

  const parsed: unknown = JSON.parse(stored);
  if (!Array.isArray(parsed)) {
    throw new Error('Saved bill drafts have an invalid format');
  }

  return parsed.filter((draft): draft is BillDraft =>
    Boolean(
      draft
      && typeof draft === 'object'
      && typeof draft.id === 'string'
      && typeof draft.createdAt === 'string'
      && typeof draft.updatedAt === 'string'
      && draft.data
      && typeof draft.data === 'object'
      && Array.isArray(draft.data.items),
    ),
  );
}

export function getBillDraft(userId: string, draftId: string): BillDraft | undefined {
  return getBillDrafts(userId).find((draft) => draft.id === draftId);
}

export function saveBillDraft(userId: string, data: BillForm, draftId: string | null): BillDraft {
  const drafts = getBillDrafts(userId);
  const existing = draftId ? drafts.find((draft) => draft.id === draftId) : undefined;
  const now = new Date().toISOString();
  const draft: BillDraft = {
    id: existing?.id || draftId || crypto.randomUUID(),
    data,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
  const updatedDrafts = existing
    ? drafts.map((item) => item.id === draft.id ? draft : item)
    : [draft, ...drafts];

  localStorage.setItem(getStorageKey(userId), JSON.stringify(updatedDrafts));
  return draft;
}

export function deleteBillDraft(userId: string, draftId: string): void {
  const drafts = getBillDrafts(userId).filter((draft) => draft.id !== draftId);
  localStorage.setItem(getStorageKey(userId), JSON.stringify(drafts));
}
