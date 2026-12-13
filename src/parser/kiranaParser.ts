import type { BillItem, ClarificationPrompt } from '../types/billing';
import { calculateLineTotalPaise, rupeesToPaise } from '../utils/money';

export interface ParsedAddItem {
  kind: 'ADD_ITEM';
  productName: string;
  normalizedKey: string;
  unitPricePaise: number | null;
  quantity: number | null;
  rawTranscript: string;
  validationError?: string;
}

export interface ParsedCorrection {
  kind: 'SET_QUANTITY' | 'ADD_QUANTITY' | 'SET_PRICE' | 'REMOVE_ITEM';
  targetKey: string;
  value?: number;
  pricePaise?: number;
  rawTranscript: string;
  validationError?: string;
}

export interface ParsedClarificationReply {
  kind: 'CLARIFICATION_REPLY';
  pricePaise?: number;
  quantity?: number;
  productName?: string;
  rawTranscript: string;
  validationError?: string;
}

export interface ParsedBillCommand {
  kind: 'GENERATE_BILL';
  rawTranscript: string;
}

export type ParseResult =
  | ParsedAddItem
  | ParsedCorrection
  | ParsedClarificationReply
  | ParsedBillCommand
  | { kind: 'UNCLEAR'; rawTranscript: string };

const KANNADA_DIGIT_MAP: Record<string, string> = {
  '೦': '0',
  '೧': '1',
  '೨': '2',
  '೩': '3',
  '೪': '4',
  '೫': '5',
  '೬': '6',
  '೭': '7',
  '೮': '8',
  '೯': '9',
};

function normalizeKannadaDigits(text: string): string {
  return text.replace(/[೦-೯]/g, (ch) => KANNADA_DIGIT_MAP[ch] ?? ch);
}

const NUMBER_WORDS: Record<string, number> = {
  // English
  one: 1, two: 2, three: 3, four: 4, five: 5,
  six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, twentyfive: 25, thirty: 30, thirtyfive: 35,
  forty: 40, fortyfive: 45, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100,
  // Kanglish & regional Karnataka colloquial variants (Mysuru / Bengaluru / North KA)
  ondu: 1, ondh: 1, ond: 1, ondakke: 1,
  eradu: 2, erad: 2, yeradu: 2, yerad: 2,
  mooru: 3, moor: 3, muru: 3, mur: 3,
  nalku: 4, naalku: 4, naaku: 4, naak: 4,
  aidu: 5, aid: 5, ayidu: 5,
  aaru: 6, aar: 6,
  elu: 7, yelu: 7, yol: 7,
  entu: 8, yentu: 8, ent: 8,
  ombattu: 9, ombhathu: 9,
  hattu: 10, hatthu: 10, hath: 10,
  hannondu: 11, hanneradu: 12, hadimooru: 13,
  hadinaalku: 14, hadinaku: 14, hadinaidu: 15,
  hadinaaru: 16, hadinelu: 17, hadinentu: 18, hattombattu: 19,
  ipattu: 20, ippattu: 20, ippattaidu: 25,
  moovattu: 30, muvattu: 30, nalavattu: 40, aivattu: 50,
  aravattu: 60, eppattu: 70, embattu: 80, tombattu: 90, nooru: 100,
  // Hindi common numbers
  ek: 1, do: 2, teen: 3, char: 4, paanch: 5, chhah: 6, saat: 7, aath: 8, nau: 9, das: 10,
  gyarah: 11, barah: 12, chaudah: 14, pandrah: 15, bees: 20, pachees: 25, tees: 30, chalis: 40, pachaas: 50, sau: 100,
  // Kannada script numbers & inflected spoken forms
  ಒಂದು: 1, ಒಂದ್: 1, ಒಂದಕ್ಕೆ: 1,
  ಎರಡು: 2, ಎರಡ್: 2, ಎರಡಕ್ಕೆ: 2,
  ಮೂರು: 3, ಮೂರ್: 3, ಮೂರಕ್ಕೆ: 3,
  ನಾಲ್ಕು: 4, ನಾಕು: 4, ನಾಲ್ಕ್: 4,
  ಐದು: 5, ಐದ್: 5,
  ಆರು: 6, ಆರ್: 6,
  ಏಳು: 7, ಏಳ್: 7,
  ಎಂಟು: 8, ಎಂಟ್: 8,
  ಒಂಬತ್ತು: 9, ಒಂಭತ್ತು: 9,
  ಹತ್ತು: 10, ಹತ್ತ್: 10,
  ಹನ್ನೊಂದು: 11, ಹನ್ನೆರಡು: 12, ಹದಿಮೂರು: 13,
  ಹದಿನಾಲ್ಕು: 14, ಹದಿನೈದು: 15, ಹದಿನಾರು: 16, ಹದಿನೇಳು: 17, ಹದಿನೆಂಟು: 18, ಹತ್ತೊಂಬತ್ತು: 19,
  ಇಪ್ಪತ್ತು: 20, ಇಪ್ಪತ್ತೈದು: 25,
  ಮೂವತ್ತು: 30, ಮೂವತ್ತೈದು: 35,
  ನಲವತ್ತು: 40, ನಲವತ್ತೈದು: 45,
  ಐವತ್ತು: 50, ಅರವತ್ತು: 60, ಎಪ್ಪತ್ತು: 70, ಎಂಬತ್ತು: 80, ತೊಂಬತ್ತು: 90, ನೂರು: 100,
};

const KNOWN_PRODUCTS: Array<{ label: string; key: string; aliases: string[] }> = [
  { label: 'Maggi', key: 'maggi', aliases: ['maggi', 'maggie', 'ಮ್ಯಾಗಿ', 'ಮಾಗಿ', 'ಮ್ಯಾ ಗಿ'] },
  { label: 'Parle-G', key: 'parle-g', aliases: ['parle-g', 'parle g', 'parle', 'ಪಾರ್ಲೆ', 'ಪಾರ್ಲೆ ಜಿ', 'ಪಾರ್ಲೆ-ಜಿ'] },
  { label: 'Surf Excel', key: 'surf excel', aliases: ['surf excel', 'surf', 'ಸರ್ಫ್ ಎಕ್ಸೆಲ್', 'ಸರ್ಫ್'] },
  { label: 'Nandini Milk', key: 'nandini milk', aliases: ['nandini milk', 'haalu', 'halu', 'nandini', 'milk', 'ಹಾಲು', 'ನಂದಿನಿ', 'ನಂದಿನಿ ಹಾಲು'] },
  { label: 'Sugar', key: 'sugar', aliases: ['sugar', 'sakkare', 'ಸಕ್ಕರೆ', 'cheeni'] },
  { label: 'Rice', key: 'rice', aliases: ['rice', 'akki', 'ಅಕ್ಕಿ', 'chawal'] },
  { label: 'Toor Dal', key: 'toor dal', aliases: ['toor dal', 'togari bele', 'bele', 'ತೊಗರಿ ಬೇಳೆ', 'ಬೇಳೆ', 'dal'] },
  { label: 'Tea Powder', key: 'tea powder', aliases: ['tea powder', 'tea', 'chaa', 'ಚಹಾ', 'ಟೀ', 'ಟೀ ಪುಡಿ'] },
  { label: 'Good Day', key: 'good day', aliases: ['good day', 'ಗುಡ್ ಡೇ', 'ಗುಡ್ಡೇ'] },
  { label: 'Oil', key: 'oil', aliases: ['oil', 'enne', 'ಎಣ್ಣೆ', 'ಅಡುಗೆ ಎಣ್ಣೆ', 'tel'] },
  { label: 'Salt', key: 'salt', aliases: ['salt', 'uppu', 'ಉಪ್ಪು', 'namak'] },
  { label: 'Atta', key: 'atta', aliases: ['atta', 'godhi hittu', 'ಗೋಧಿ ಹಿಟ್ಟು', 'ಹಿಟ್ಟು'] },
  { label: 'Soap', key: 'soap', aliases: ['soap', 'sabu', 'ಸಾಬೂನು', 'ಸೋಪ್', 'lux', 'santoor'] },
  { label: 'Colgate', key: 'colgate', aliases: ['colgate', 'toothpaste', 'ಪೇಸ್ಟ್', 'ಕೋಲ್ಗೇಟ್'] },
  { label: 'Coffee', key: 'coffee', aliases: ['coffee', 'bru', 'ಕಾಫಿ', 'ಕಾಫಿ ಪುಡಿ'] },
  { label: 'Bisleri', key: 'bisleri', aliases: ['bisleri', 'water bottle', 'ನೀರು', 'ಬಿಸ್ಲೇರಿ'] },
  { label: 'Bread', key: 'bread', aliases: ['bread', 'ಬ್ರೆಡ್'] },
  { label: 'Curd', key: 'curd', aliases: ['curd', 'mosaru', 'ಮೊಸರು', 'dahi'] },
  { label: 'Boost', key: 'boost', aliases: ['boost', 'ಬೂಸ್ಟ್'] },
  { label: 'Biscuit', key: 'biscuit', aliases: ['biscuit', 'biscuits', 'ಬಿಸ್ಕತ್', 'ಬಿಸ್ಕೆಟ್'] },
  { label: 'Egg', key: 'egg', aliases: ['egg', 'eggs', 'motte', 'ಮೊಟ್ಟೆ'] },
  { label: 'Onion', key: 'onion', aliases: ['onion', 'eerulli', 'ಈರುಳ್ಳಿ'] },
  { label: 'Tomato', key: 'tomato', aliases: ['tomato', 'ಟೊಮೆಟೊ', 'ಟೊಮ್ಯಾಟೊ'] },
];

const FRACTION = /\b(?:half|ardha|aadha|kaalu|quarter)\b|ಅರ್ಧ|ಕಾಲು/i;

function findAlias(lower: string, alias: string): number {
  const a = alias.toLowerCase();
  if (!/^[a-z]/.test(a)) return lower.indexOf(a);
  return lower.search(new RegExp('(?<![a-z])' + a + 's?(?![a-z])'));
}

const CURRENCY_TOKENS = new Set([
  'rupee', 'rupees', 'rupaayi', 'rupayi', 'rs', 'inr', 'price', 'rate', 'cost', 'each', 'per',
  'ರೂಪಾಯಿ', 'ರೂಪಾಯಿಗೆ', 'ರುಪಾಯಿ', 'ಬೆಲೆ', 'ದರ', 'ka', 'ke',
]);

const QUANTITY_UNIT_TOKENS = new Set([
  'packet', 'packets', 'pack', 'packs', 'pkt', 'pkts',
  'piece', 'pieces', 'pc', 'pcs', 'nos', 'no', 'number', 'numbers',
  'bottle', 'bottles', 'box', 'boxes', 'bag', 'bags', 'bar', 'bars',
  'kilo', 'kg', 'litre', 'liter', 'ಕೆಜಿ', 'ಲೀಟರ್', 'item', 'items', 'quantity', 'qty', 'count',
  'ಪ್ಯಾಕೆಟ್', 'ಪ್ಯಾಕೆಟ್ಸ್', 'ಪ್ಯಾಕ್', 'ಕಟ್ಟು', 'ಪೀಸ್', 'ನಂ', 'ಬಾಟಲ್',
]);

const FILLER_TOKENS = new Set([
  'half', 'ardha', 'aadha', 'kaalu', 'quarter', 'add', 'give', 'put', 'include', 'want', 'need', 'please', 'pls', 'for', 'of', 'at', 'is', 'the', 'a', 'an',
  'beku', 'haku', 'haaku', 'kodi', 'kodri', 'idhe', 'ide', 'ru', 'anne', 'annu',
  'ಬೇಕು', 'ಹಾಕು', 'ಹಾಕಿ', 'ಕೊಡಿ', 'ಕೊಡ್ರಿ', 'ಇದೆ', 'ಅನ್ನು', 'ಮತ್ತೆ',
  'chahiye', 'dena', 'do', 'ek', 'aur', 'mein',
]);

interface NumberOccurrence {
  value: number;
  roleHint: 'price' | 'quantity' | 'unknown';
  tokenIndex: number;
}

function tokenize(text: string): string[] {
  const normalized = normalizeKannadaDigits(text);
  return normalized
    .toLowerCase()
    .replace(/₹/g, ' rs ')
    .replace(/(\d+(?:\.\d+)?)\s*(rs|rupees?|rupaayi|pkts?|packets?|pcs?|pieces?|ರೂಪಾಯಿ|ಪ್ಯಾಕೆಟ್)/gi, '$1 $2')
    .replace(/(rs|rupees?|rupaayi|ರೂಪಾಯಿ)\s*(\d+(?:\.\d+)?)/gi, '$1 $2')
    .replace(/\.(?!\d)|[,!?;:()[\]"']/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

function parseNumericToken(tok: string): number | null {
  const clean = normalizeKannadaDigits(tok);
  if (/^\d+(?:\.\d+)?$/.test(clean)) {
    const val = Number(clean);
    return Number.isFinite(val) ? val : null;
  }
  if (Object.prototype.hasOwnProperty.call(NUMBER_WORDS, clean)) {
    return NUMBER_WORDS[clean];
  }
  return null;
}

function extractNumberOccurrences(tokens: string[]): NumberOccurrence[] {
  const occurrences: NumberOccurrence[] = [];

  for (let i = 0; i < tokens.length; i += 1) {
    const val = parseNumericToken(tokens[i]);
    if (val === null) continue;

    const prev = tokens[i - 1] ?? '';
    const next = tokens[i + 1] ?? '';
    const next2 = tokens[i + 2] ?? '';

    let roleHint: NumberOccurrence['roleHint'] = 'unknown';

    if (
      CURRENCY_TOKENS.has(next) ||
      CURRENCY_TOKENS.has(prev) ||
      (prev === 'of' && CURRENCY_TOKENS.has(tokens[i - 2] ?? ''))
    ) {
      roleHint = 'price';
    } else if (
      QUANTITY_UNIT_TOKENS.has(next) ||
      QUANTITY_UNIT_TOKENS.has(next2) ||
      QUANTITY_UNIT_TOKENS.has(prev)
    ) {
      roleHint = 'quantity';
    }

    occurrences.push({ value: val, roleHint, tokenIndex: i });
  }

  return occurrences;
}

function extractFirstNumber(text: string): number | null {
  const tokens = tokenize(text);
  for (const t of tokens) {
    const n = parseNumericToken(t);
    if (n !== null) return n;
  }
  return null;
}

function matchKnownProduct(text: string): { label: string; key: string } | null {
  const lower = text.toLowerCase();
  for (const prod of KNOWN_PRODUCTS) {
    for (const alias of prod.aliases) {
      if (findAlias(lower, alias) !== -1) {
        return { label: prod.label, key: prod.key };
      }
    }
  }
  return null;
}

function extractProductName(rawText: string): { label: string; key: string } | null {
  const known = matchKnownProduct(rawText);
  if (known) return known;

  const rawWords = normalizeKannadaDigits(rawText)
    .replace(/₹/g, ' ')
    .replace(/[.,!?;:()[\]"']/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  const keptWords: string[] = [];
  for (const w of rawWords) {
    const clean = w
      .toLowerCase()
      .replace(/(\d+(?:\.\d+)?)(rs|rupees?|pkts?|packets?|pcs?|ರೂಪಾಯಿ|ಪ್ಯಾಕೆಟ್)/gi, '');
    if (!clean) continue;
    if (parseNumericToken(clean) !== null) continue;
    if (CURRENCY_TOKENS.has(clean)) continue;
    if (QUANTITY_UNIT_TOKENS.has(clean)) continue;
    if (FILLER_TOKENS.has(clean)) continue;
    if (clean === 'maadu' || clean === 'ಮಾಡು' || clean === 'ಮಾಡಿ' || clean === 'innu' || clean === 'ಇನ್ನೂ') {
      continue;
    }
    keptWords.push(w);
  }

  if (keptWords.length === 0) return null;

  const label = keptWords
    .map((w) => (/^[a-zA-Z]/.test(w) ? w.charAt(0).toUpperCase() + w.slice(1) : w))
    .join(' ')
    .trim();

  return {
    label,
    key: label.toLowerCase().replace(/\s+/g, ' '),
  };
}

export function normalizeProductKey(name: string): string {
  const known = matchKnownProduct(name);
  if (known) return known.key;
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

function resolvePriceAndQuantity(occurrences: NumberOccurrence[]): {
  pricePaise: number | null;
  quantity: number | null;
} {
  if (occurrences.length === 0) {
    return { pricePaise: null, quantity: null };
  }

  let explicitPrice: number | null = null;
  let explicitQty: number | null = null;
  const unknowns: number[] = [];

  for (const occ of occurrences) {
    if (occ.roleHint === 'price' && explicitPrice === null) {
      explicitPrice = occ.value;
    } else if (occ.roleHint === 'quantity' && explicitQty === null) {
      explicitQty = Math.round(occ.value);
    } else {
      unknowns.push(occ.value);
    }
  }

  if (explicitPrice !== null && explicitQty === null && unknowns.length > 0) {
    explicitQty = Math.round(unknowns[0]);
  } else if (explicitQty !== null && explicitPrice === null && unknowns.length > 0) {
    explicitPrice = unknowns[0];
  } else if (explicitPrice === null && explicitQty === null) {
    if (unknowns.length >= 2) {
      const [a, b] = unknowns;
      if (a <= 10 && b > a) {
        explicitQty = Math.round(a);
        explicitPrice = b;
      } else if (b <= 10 && a > b) {
        explicitPrice = a;
        explicitQty = Math.round(b);
      } else {
        explicitPrice = a;
        explicitQty = Math.round(b);
      }
    } else if (unknowns.length === 1) {
      const single = unknowns[0];
      if (single >= 10) {
        explicitPrice = single;
      } else {
        explicitQty = Math.round(single);
      }
    }
  }

  return {
    pricePaise: explicitPrice !== null ? rupeesToPaise(explicitPrice) : null,
    quantity: explicitQty,
  };
}

function splitUtteranceSegments(rawTranscript: string): string[] {
  const byDelimiters = rawTranscript.replace(/,\s*(?=₹?\d+(?:\.\d+)?\s*(?:rupees?|rs\b))/gi, ' ')
    .split(/(?:[,\n;!?]|\.(?!\d))+|\b(?:and|then|matte|ಮತ್ತೆ|ಹಾಗೂ|aur)\b/gi)
    .map((s) => s.trim())
    .filter(Boolean);

  const segments: string[] = [];

  for (const chunk of byDelimiters) {
    const lower = chunk.toLowerCase();
    const hits: Array<{ index: number }> = [];

    for (const prod of KNOWN_PRODUCTS) {
      let earliest = -1;
      for (const alias of prod.aliases) {
        const idx = findAlias(lower, alias);
        if (idx !== -1 && (earliest === -1 || idx < earliest)) {
          earliest = idx;
        }
      }
      if (earliest !== -1) {
        hits.push({ index: earliest });
      }
    }

    hits.sort((a, b) => a.index - b.index);

    if (hits.length <= 1) {
      segments.push(chunk);
    } else {
      for (let i = 0; i < hits.length; i += 1) {
        let start = i === 0 ? 0 : hits[i].index;
        if (i > 0) {
          const before = chunk.slice(hits[i - 1].index, hits[i].index);
          const leadingQtyMatch = before.match(
            /((?:\d+|one|two|three|four|five|ondu|eradu|mooru|nalku|aidu|ಒಂದು|ಎರಡು|ಮೂರು|ನಾಲ್ಕು|ಐದು)\s*(?:packets?|packs?|pcs?|ಪ್ಯಾಕೆಟ್)?\s*)$/i
          );
          if (leadingQtyMatch && leadingQtyMatch.index !== undefined) {
            const candidateStart = hits[i - 1].index + leadingQtyMatch.index;
            if (candidateStart > hits[i - 1].index + 2) {
              start = candidateStart;
            }
          }
        }
        const end = i + 1 < hits.length ? hits[i + 1].index : chunk.length;
        const slice = chunk.slice(start, end).replace(/^[,\s]+|[,\s]+$/g, '');
        if (slice) {
          segments.push(slice);
        }
      }
    }
  }

  return segments.length > 0 ? segments : [rawTranscript.trim()];
}

function parseSingleSegment(
  rawTranscript: string,
  activeClarification: ClarificationPrompt | null
): ParseResult {
  const trimmed = rawTranscript.trim();
  if (!trimmed) {
    return { kind: 'UNCLEAR', rawTranscript };
  }

  const lower = normalizeKannadaDigits(trimmed).toLowerCase();

  if (/-\s*\d+/.test(lower) || /\bzero\b|\bsunne\b|ಶೂನ್ಯ/.test(lower)) {
    const product = extractProductName(trimmed);
    return {
      kind: 'ADD_ITEM',
      productName: product?.label ?? 'Item',
      normalizedKey: product?.key ?? 'item',
      unitPricePaise: null,
      quantity: null,
      rawTranscript,
      validationError: 'Price must be non-negative and quantity must be at least 1.',
    };
  }

  if (activeClarification) {
    const num = extractFirstNumber(trimmed);
    if (activeClarification.field === 'price') {
      const paise = num !== null && num > 0 ? rupeesToPaise(num) : null;
      if (paise === null) {
        return {
          kind: 'CLARIFICATION_REPLY',
          rawTranscript,
          validationError: 'Please state a valid positive price in rupees.',
        };
      }
      return { kind: 'CLARIFICATION_REPLY', pricePaise: paise, rawTranscript };
    }

    if (activeClarification.field === 'quantity') {
      if (num === null || num <= 0) {
        return {
          kind: 'CLARIFICATION_REPLY',
          rawTranscript,
          validationError: 'Please state a valid quantity of 1 or more.',
        };
      }
      return { kind: 'CLARIFICATION_REPLY', quantity: Math.round(num), rawTranscript };
    }
  }

  if (
    lower.includes('bill generate') ||
    lower.includes('generate bill') ||
    lower.includes('finish bill') ||
    lower.includes('close bill') ||
    lower.includes('ಬಿಲ್ ಜನರೇಟ್') ||
    lower.includes('ಬಿಲ್ ಮಾಡು') ||
    lower.includes('ಬಿಲ್ ಮಾಡಿ')
  ) {
    return { kind: 'GENERATE_BILL', rawTranscript };
  }

  const productMatch = extractProductName(trimmed);
  const targetKey = productMatch?.key ?? '';
  const num = extractFirstNumber(trimmed);

  if (
    targetKey &&
    (lower.includes('remove') ||
      lower.includes('delete') ||
      lower.includes('cancel') ||
      lower.includes('ತೆಗೆ') ||
      lower.includes('ತೆಗಿ') ||
      lower.includes('ಬೇಡ'))
  ) {
    return { kind: 'REMOVE_ITEM', targetKey, value: 0, rawTranscript };
  }

  if (
    targetKey &&
    (lower.includes('innu') || lower.includes('more') || lower.includes('extra') || lower.includes('ಇನ್ನೂ')) &&
    num !== null &&
    num > 0
  ) {
    return { kind: 'ADD_QUANTITY', targetKey, value: Math.round(num), rawTranscript };
  }

  if (
    targetKey &&
    (lower.includes('price') || lower.includes('rate') || lower.includes('ಬೆಲೆ')) &&
    (lower.includes('maadu') ||
      lower.includes('change') ||
      lower.includes('set') ||
      lower.includes('ಮಾಡು') ||
      lower.includes('ಮಾಡಿ')) &&
    num !== null &&
    num > 0
  ) {
    const paise = rupeesToPaise(num);
    if (paise !== null) {
      return { kind: 'SET_PRICE', targetKey, pricePaise: paise, rawTranscript };
    }
  }

  if (
    targetKey &&
    (lower.includes('maadu') ||
      lower.includes('change') ||
      lower.includes('set') ||
      lower.includes('ಮಾಡು') ||
      lower.includes('ಮಾಡಿ')) &&
    num !== null &&
    num > 0
  ) {
    return { kind: 'SET_QUANTITY', targetKey, value: Math.round(num), rawTranscript };
  }

  if (!productMatch || (!matchKnownProduct(trimmed) && num === null)) {
    return { kind: 'UNCLEAR', rawTranscript };
  }

  const frac = trimmed.match(FRACTION);
  if (frac) {
    const rest = tokenize(trimmed.replace(FRACTION, ' '));
    const r = resolvePriceAndQuantity(extractNumberOccurrences(rest));
    const size = /half|ardha|aadha|ಅರ್ಧ/i.test(frac[0]) ? '½' : '¼';
    const unit = /litre|liter|ಲೀಟರ್/i.test(trimmed) ? ' L' : /kilo|\bkg\b|ಕೆಜಿ/i.test(trimmed) ? ' kg' : '';
    return {
      kind: 'ADD_ITEM',
      productName: productMatch.label + ' (' + size + unit + ')',
      normalizedKey: productMatch.key,
      unitPricePaise: r.pricePaise,
      quantity: r.quantity ?? 1,
      rawTranscript,
    };
  }

  const tokens = tokenize(trimmed);
  const occurrences = extractNumberOccurrences(tokens);
  const { pricePaise, quantity } = resolvePriceAndQuantity(occurrences);

  return {
    kind: 'ADD_ITEM',
    productName: productMatch.label,
    normalizedKey: productMatch.key,
    unitPricePaise: pricePaise,
    quantity,
    rawTranscript,
  };
}

export function parseUtterance(
  rawTranscript: string,
  activeClarification: ClarificationPrompt | null
): ParseResult {
  const results = parseUtteranceBatch(rawTranscript, activeClarification);
  return results[0] ?? { kind: 'UNCLEAR', rawTranscript };
}

export function parseUtteranceBatch(
  rawTranscript: string,
  activeClarification: ClarificationPrompt | null
): ParseResult[] {
  if (activeClarification) {
    return [parseSingleSegment(rawTranscript, activeClarification)];
  }
  const segments = splitUtteranceSegments(rawTranscript);
  return segments.map((seg) => parseSingleSegment(seg, null));
}

export function buildBillItem(params: {
  id: string;
  productName: string;
  normalizedKey: string;
  unitPricePaise: number;
  quantity: number;
  rawTranscript: string;
  now?: number;
}): BillItem {
  const ts = params.now ?? Date.now();
  return {
    id: params.id,
    productName: params.productName,
    normalizedKey: params.normalizedKey,
    unitPricePaise: params.unitPricePaise,
    quantity: params.quantity,
    lineTotalPaise: calculateLineTotalPaise(params.unitPricePaise, params.quantity),
    rawTranscript: params.rawTranscript,
    createdAt: ts,
    updatedAt: ts,
  };
}