import Dexie, { type Table } from 'dexie';
import type { BillItem, BillRecord, LanguageMode } from '../types/billing';

export interface ActiveDraftSession {
  id: 'current';
  items: BillItem[];
  language: LanguageMode;
  lastTranscript: string;
  updatedAt: number;
}

class KiranaVoiceDatabase extends Dexie {
  bills!: Table<BillRecord, string>;
  draftSession!: Table<ActiveDraftSession, string>;

  constructor() {
    super('KiranaVoiceDB');
    this.version(1).stores({
      bills: 'id, billNumber, status, createdAt, completedAt',
      draftSession: 'id, updatedAt',
    });
  }
}

export const kiranaDb = new KiranaVoiceDatabase();

export async function saveCompletedBill(bill: BillRecord): Promise<void> {
  await kiranaDb.bills.put(bill);
}

export async function listCompletedBills(): Promise<BillRecord[]> {
  const all = await kiranaDb.bills.where('status').equals('COMPLETED').toArray();
  return all.sort((a, b) => (b.completedAt ?? b.createdAt) - (a.completedAt ?? a.createdAt));
}

export async function saveDraftSession(session: ActiveDraftSession): Promise<void> {
  await kiranaDb.draftSession.put(session);
}

export async function loadDraftSession(): Promise<ActiveDraftSession | undefined> {
  return kiranaDb.draftSession.get('current');
}

export async function clearDraftSession(): Promise<void> {
  await kiranaDb.draftSession.delete('current');
}