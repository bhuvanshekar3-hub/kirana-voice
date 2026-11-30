export type VoiceState =
  | 'READY'
  | 'LISTENING'
  | 'PROCESSING'
  | 'CLARIFICATION'
  | 'REVIEW'
  | 'COMPLETED'
  | 'ERROR';

export type LanguageMode = 'kn' | 'en';

export interface BillItem {
  id: string;
  productName: string;
  normalizedKey: string;
  unitPricePaise: number; // Always integer paise (e.g., ₹14 = 1400)
  quantity: number;       // Positive integer or step unit
  lineTotalPaise: number; // unitPricePaise * quantity
  rawTranscript: string;
  needsClarification?: 'price' | 'quantity' | 'product';
  createdAt: number;
  updatedAt: number;
}

export interface ClarificationPrompt {
  field: 'price' | 'quantity' | 'product';
  targetItemId?: string;
  questionKn: string;
  questionEn: string;
  rawContext: string;
}

export interface BillRecord {
  id: string;
  billNumber: string;
  items: BillItem[];
  totalPaise: number;
  status: 'DRAFT' | 'COMPLETED';
  language: LanguageMode;
  createdAt: number;
  completedAt?: number;
}