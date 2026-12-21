import type {
  CanonicalUnitCode,
  ImportFieldKey,
  ImportNameTemplatePart,
} from '../types/purchase-import';

export const DEFAULT_NAME_TEMPLATE: ImportNameTemplatePart[] = [
  'name',
  'color',
  'size',
  'variant',
];

/**
 * Built-in synonym groups for matching across Uzbek, Russian, and Latin/Cyrillic
 * spellings (TZ §5.2). Can be extended per supplier template.
 */
export const DEFAULT_SYNONYMS: Readonly<Record<string, string>> = {
  // Colors
  черный: 'qora',
  чёрный: 'qora',
  черная: 'qora',
  чёрная: 'qora',
  черное: 'qora',
  чёрное: 'qora',
  черн: 'qora',
  black: 'qora',
  qora: 'qora',
  белый: 'oq',
  белая: 'oq',
  белое: 'oq',
  бел: 'oq',
  white: 'oq',
  oq: 'oq',
  серый: 'kulrang',
  серая: 'kulrang',
  серое: 'kulrang',
  gray: 'kulrang',
  grey: 'kulrang',
  kulrang: 'kulrang',
  красный: 'qizil',
  красная: 'qizil',
  red: 'qizil',
  qizil: 'qizil',
  синий: 'kok',
  синяя: 'kok',
  blue: 'kok',
  kok: 'kok',
  "ko'k": 'kok',
  зеленый: 'yashil',
  зелёный: 'yashil',
  green: 'yashil',
  yashil: 'yashil',
  желтый: 'sariq',
  жёлтый: 'sariq',
  yellow: 'sariq',
  sariq: 'sariq',
  коричневый: 'jigarrang',
  brown: 'jigarrang',
  jigarrang: 'jigarrang',
  золотой: 'oltin',
  золото: 'oltin',
  gold: 'oltin',
  oltin: 'oltin',
  серебристый: 'kumush',
  серебро: 'kumush',
  silver: 'kumush',
  kumush: 'kumush',
  графит: 'grafit',
  графитовый: 'grafit',
  graphite: 'grafit',
  grafit: 'grafit',
  // Common variants
  мама: 'mama',
  mama: 'mama',
  папа: 'papa',
  papa: 'papa',
};

/** Visually similar Cyrillic characters mapped to Latin for matching keys only. */
const CYRILLIC_LOOKALIKES: Readonly<Record<string, string>> = {
  а: 'a',
  в: 'b',
  е: 'e',
  ё: 'e',
  к: 'k',
  м: 'm',
  н: 'h',
  о: 'o',
  р: 'p',
  с: 'c',
  т: 't',
  у: 'y',
  х: 'x',
  і: 'i',
  ї: 'i',
};

const DIMENSION_SEP_REGEX = /(\d)\s*[*×xхXХ]\s*(?=\d)/g;

/**
 * Unifies whitespace, apostrophes, ё/е, dimension separators (*, x, х, ×),
 * visually similar Latin/Cyrillic characters, and synonym tokens.
 * Used strictly as a matching key — never modifies display text.
 */
export function normalizeForMatch(
  input: string | null | undefined,
  customSynonyms?: Record<string, string> | null,
): string {
  if (!input) return '';

  let s = String(input)
    .toLowerCase()
    .replace(/[\u00a0\u200b\u202f]/g, ' ')
    .replace(/[‘’`ʻʼʹ]/g, "'")
    .replace(/ё/g, 'e');

  // Unify dimension separators (e.g., 10*10*40, 10×10×40, 10х10х40 → 10x10x40)
  // Run twice to handle overlapping adjacent digits like 10*10*40.
  s = s.replace(DIMENSION_SEP_REGEX, '$1x').replace(DIMENSION_SEP_REGEX, '$1x');

  // Collapse punctuation into spaces except 'x', '.', '-' inside words/numbers
  s = s.replace(/[,;|/\\()[\]{}:!?"«»„“]+/g, ' ');
  s = s.replace(/\s+/g, ' ').trim();

  if (!s) return '';

  // Build effective synonym map (lowercased keys)
  const synonymMap = new Map<string, string>();
  for (const [k, v] of Object.entries(DEFAULT_SYNONYMS)) {
    synonymMap.set(k.toLowerCase().replace(/ё/g, 'e'), v.toLowerCase());
  }
  if (customSynonyms) {
    for (const [k, v] of Object.entries(customSynonyms)) {
      const ck = k.trim().toLowerCase().replace(/ё/g, 'e');
      const cv = String(v ?? '')
        .trim()
        .toLowerCase()
        .replace(/ё/g, 'e');
      if (ck && cv) synonymMap.set(ck, cv);
    }
  }

  const tokens = s.split(' ').map((token) => {
    const mapped = synonymMap.get(token) ?? token;
    // Map visually identical Cyrillic letters to Latin so mixed-script text matches
    let out = '';
    for (const ch of mapped) {
      out += CYRILLIC_LOOKALIKES[ch] ?? ch;
    }
    return out;
  });

  return tokens.filter(Boolean).join(' ');
}

/**
 * Formats a dimension string cleanly for display (e.g. `10*10*40` or `10x10x40` → `10×10×40`).
 */
export function formatDimensionDisplay(value: string): string {
  return value
    .replace(/(\d)\s*[*xхXХ×]\s*(?=\d)/g, '$1×')
    .replace(/(\d)\s*[*xхXХ×]\s*(?=\d)/g, '$1×')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface ProductNameFields {
  name?: string | null;
  color?: string | null;
  size?: string | null;
  variant?: string | null;
  extra1?: string | null;
  extra2?: string | null;
  extra3?: string | null;
}

/**
 * Assembles the canonical product display name from mapped fields according to
 * the chosen template (default: name, color, size, variant).
 * Example: `Грильято, чёрный, 10×10×40, мама`
 */
export function buildProductDisplayName(
  fields: ProductNameFields,
  template: ImportNameTemplatePart[] = DEFAULT_NAME_TEMPLATE,
): string {
  const order = template.length > 0 ? template : DEFAULT_NAME_TEMPLATE;
  const parts: string[] = [];

  for (const key of order) {
    const raw = fields[key];
    if (!raw) continue;
    let cleaned = String(raw)
      .replace(/[\u00a0\u200b\u202f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned) continue;
    if (key === 'size') {
      cleaned = formatDimensionDisplay(cleaned);
    }
    parts.push(cleaned);
  }

  return parts.join(', ');
}

export interface ParsedNumberResult {
  value: number | null;
  hadText: boolean;
  strippedText?: string;
}

/**
 * Parses numbers in Uzbek/Russian/English formats:
 * `"1 245"`, `"1 245,50"`, `"1245.5"`, `"1,245.50"`, `"12 dona"`, `"12,5 шт"`.
 */
export function parseLocalizedNumber(raw: unknown): ParsedNumberResult {
  if (raw === null || raw === undefined) {
    return { value: null, hadText: false };
  }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return { value: null, hadText: false };
    return { value: raw, hadText: false };
  }

  const original = String(raw).replace(/[\u00a0\u200b\u202f]/g, ' ').trim();
  if (!original) {
    return { value: null, hadText: false };
  }

  // Strip currency codes / unit suffixes / leading text only if a numeric token exists
  const numMatch = original.match(
    /^([^\d\-+]*?)(-?\s*[\d\s]+(?:[.,]\d+)?)\s*(.*)$/,
  );
  if (!numMatch) {
    return { value: null, hadText: true, strippedText: original };
  }

  const prefix = numMatch[1].trim();
  let numStr = numMatch[2].replace(/\s+/g, '');
  const suffix = numMatch[3].trim();

  // Check if remaining suffix actually contains unexpected garbage vs unit text
  const hadText = Boolean(prefix || suffix);

  // Decide decimal vs thousands separator
  const lastComma = numStr.lastIndexOf(',');
  const lastDot = numStr.lastIndexOf('.');

  if (lastComma !== -1 && lastDot !== -1) {
    if (lastComma > lastDot) {
      // 1.245,50 → decimal is comma
      numStr = numStr.replace(/\./g, '').replace(',', '.');
    } else {
      // 1,245.50 → decimal is dot
      numStr = numStr.replace(/,/g, '');
    }
  } else if (lastComma !== -1) {
    const parts = numStr.split(',');
    if (parts.length > 2) {
      // 1,245,000 → thousands
      numStr = numStr.replace(/,/g, '');
    } else if (parts[1].length === 3 && parts[0].replace('-', '').length >= 1) {
      // Ambiguous like "1,000" — treat as decimal only if leading part is 0, else thousands
      numStr =
        parts[0] === '0' || parts[0] === '-0'
          ? numStr.replace(',', '.')
          : numStr.replace(',', '');
    } else {
      numStr = numStr.replace(',', '.');
    }
  } else if (lastDot !== -1) {
    const parts = numStr.split('.');
    if (parts.length > 2) {
      numStr = numStr.replace(/\./g, '');
    }
  }

  const value = Number(numStr);
  if (!Number.isFinite(value)) {
    return { value: null, hadText, strippedText: original };
  }

  return {
    value,
    hadText,
    strippedText: hadText ? [prefix, suffix].filter(Boolean).join(' ') : undefined,
  };
}

const UNIT_ALIASES: ReadonlyArray<[CanonicalUnitCode, readonly string[]]> = [
  ['piece', ['dona', 'dn', 'sht', 'шт', 'шт.', 'штук', 'штука', 'штуки', 'pcs', 'pc', 'piece', 'pieces', 'ta', 'дона', 'ед', 'ед.']],
  ['kg', ['kg', 'кг', 'кг.', 'kilogram', 'kilogramm', 'килограмм', 'кило', 'kilo']],
  ['liter', ['l', 'л', 'л.', 'litr', 'литр', 'литров', 'liter', 'litre', 'liters']],
  ['meter', ['m', 'м', 'м.', 'metr', 'метр', 'метров', 'meter', 'metre', 'п.м', 'п.м.', 'пог.м', 'пог. м', 'pm']],
  ['box', ['quti', 'korobka', 'коробка', 'кор', 'кор.', 'box', 'boxes', 'karobka', 'qut']],
  ['pack', ['pachka', 'upakovka', 'упаковка', 'упак', 'уп', 'уп.', 'pack', 'pkg', 'пачка', 'пач', 'qop', 'мешок']],
];

export function normalizeUnitCode(raw: string | null | undefined): {
  code: CanonicalUnitCode | null;
  matched: boolean;
} {
  if (!raw) return { code: null, matched: false };
  const cleaned = String(raw)
    .toLowerCase()
    .replace(/[\u00a0\u200b]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return { code: null, matched: false };

  for (const [code, aliases] of UNIT_ALIASES) {
    if (aliases.includes(cleaned)) {
      return { code, matched: true };
    }
  }
  // Try stripping trailing dot
  const noDot = cleaned.replace(/\.+$/, '');
  for (const [code, aliases] of UNIT_ALIASES) {
    if (aliases.includes(noDot)) {
      return { code, matched: true };
    }
  }
  return { code: null, matched: false };
}

export function normalizeCurrencyCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = String(raw).trim().toLowerCase();
  if (!s) return null;
  if (['uzs', 'sum', "so'm", 'som', 'сум', 'сўм', 'сӯм'].some((t) => s === t || s.includes(t))) {
    return 'UZS';
  }
  if (['usd', '$', 'dollar', 'доллар', 'долл', 'у.е', 'у.е.'].some((t) => s === t || s.includes(t))) {
    return 'USD';
  }
  if (/^[a-z]{3}$/.test(s)) {
    return s.toUpperCase();
  }
  return null;
}

const COLUMN_SYNONYMS: ReadonlyArray<[ImportFieldKey, readonly string[]]> = [
  ['barcode', ['shtrix-kod', 'shtrix', 'штрихкод', 'штрих-код', 'штрих код', 'barcode', 'ean', 'upc']],
  ['supplierCode', ['artikul', 'артикул', 'код товара', 'код', 'sku', 'code', 'article', 'арт', 'арт.', 'item code', 'vendor code']],
  ['color', ['rang', 'rangi', 'цвет', 'color', 'colour', 'оттенок']],
  ['size', ["o'lcham", 'olcham', "o'lchami", 'размер', 'габариты', 'size', 'dimension', 'dimensions']],
  ['variant', ['tur', 'turi', 'тип', 'модель', 'variant', 'вариант', 'type', 'model', 'вид', 'исполнение']],
  ['quantity', ['miqdor', 'miqdori', 'soni', 'son', 'количество', 'кол-во', 'кол во', 'кол.', 'qty', 'quantity', 'count', 'объем', 'объём']],
  ['unit', ['birlik', 'birligi', "o'lchov birligi", 'ед. изм.', 'ед.изм.', 'ед.изм', 'ед изм', 'единица', 'единица измерения', 'unit', 'uom']],
  ['totalPrice', ['summa', 'summasi', 'jami', 'сумма', 'итого', 'всего', 'стоимость', 'total', 'amount', 'line total', 'sum']],
  ['unitPrice', ['narx', 'narxi', 'birlik narxi', 'цена', 'цена за ед', 'цена за ед.', 'цена ед', 'price', 'unit price', 'rate', 'cost', 'себестоимость']],
  ['currency', ['valyuta', 'валюта', 'currency', 'curr']],
  ['category', ['kategoriya', 'guruh', 'turkum', 'категория', 'группа', 'раздел', 'category', 'group']],
  ['name', ['mahsulot', 'mahsulot nomi', 'nomi', 'nom', 'tovar', 'наименование', 'товар', 'номенклатура', 'название', 'name', 'product', 'product name', 'item', 'item name', 'description']],
];

/**
 * Guesses mapping from raw header strings to ImportFieldKey using
 * multilingual (UZ/RU/EN) synonym matching. Each field is assigned at most once
 * (highest confidence column wins).
 */
export function guessColumnMapping(
  headers: string[],
): Record<string, ImportFieldKey> {
  const result: Record<string, ImportFieldKey> = {};
  const assignedFields = new Set<ImportFieldKey>();

  const normalizedHeaders = headers.map((h) =>
    String(h ?? '')
      .toLowerCase()
      .replace(/[\u00a0\u200b]/g, ' ')
      .replace(/[‘’`ʻʼ]/g, "'")
      .replace(/\s+/g, ' ')
      .trim(),
  );

  // Score every (colIndex, field) pair
  const candidates: Array<{ colIndex: number; field: ImportFieldKey; score: number }> = [];

  for (let colIndex = 0; colIndex < normalizedHeaders.length; colIndex++) {
    const h = normalizedHeaders[colIndex];
    if (!h || h === '№' || h === '#' || h === 'n' || h === 'no' || h === 'no.' || h === 'п/п' || h === '№ п/п') {
      continue;
    }

    for (const [field, synonyms] of COLUMN_SYNONYMS) {
      let best = 0;
      for (const syn of synonyms) {
        if (h === syn) {
          best = Math.max(best, 100);
        } else if (
          h.startsWith(syn + ' ') ||
          h.endsWith(' ' + syn) ||
          h.includes(`(${syn})`) ||
          h.includes(` ${syn} `)
        ) {
          best = Math.max(best, 80);
        } else if (syn.length >= 4 && h.includes(syn)) {
          best = Math.max(best, 60);
        }
      }
      if (best > 0) {
        candidates.push({ colIndex, field, score: best });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score || a.colIndex - b.colIndex);

  for (const c of candidates) {
    const key = String(c.colIndex);
    if (result[key] || assignedFields.has(c.field)) continue;
    result[key] = c.field;
    assignedFields.add(c.field);
  }

  // Mark unmapped columns as 'ignore'
  for (let i = 0; i < headers.length; i++) {
    const key = String(i);
    if (!result[key]) {
      result[key] = 'ignore';
    }
  }

  return result;
}

/**
 * Checks whether a row is likely a summary / footer row ("Jami", "Итого", "Total").
 */
export function isSummaryRow(cells: string[]): boolean {
  const nonEmpty = cells.map((c) => c.trim().toLowerCase()).filter(Boolean);
  if (nonEmpty.length === 0) return true;
  const firstMeaningful = nonEmpty.slice(0, 3).join(' ');
  return /^(жами|jami|итого|всего|total|subtotal|итог|в т\.ч\.|в том числе|ндс|qqs|vat)(?=$|[\s:.,;])/i.test(
    firstMeaningful.trim(),
  );
}

/**
 * Computes normalized similarity between two normalized strings (0..1).
 * Combines token Jaccard overlap with character bigram Dice coefficient.
 */
export function computeStringSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;

  const tokensA = new Set(a.split(' ').filter(Boolean));
  const tokensB = new Set(b.split(' ').filter(Boolean));
  let tokenInter = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) tokenInter++;
  }
  const tokenUnion = new Set([...tokensA, ...tokensB]).size;
  const jaccard = tokenUnion > 0 ? tokenInter / tokenUnion : 0;

  // Bigram Dice coefficient (good for typos and dimension variations)
  const bigrams = (s: string) => {
    const clean = s.replace(/\s+/g, ' ');
    const map = new Map<string, number>();
    for (let i = 0; i < clean.length - 1; i++) {
      const bg = clean.slice(i, i + 2);
      map.set(bg, (map.get(bg) ?? 0) + 1);
    }
    return map;
  };
  const bgA = bigrams(a);
  const bgB = bigrams(b);
  let totalA = 0;
  let totalB = 0;
  let overlap = 0;
  for (const count of bgA.values()) totalA += count;
  for (const count of bgB.values()) totalB += count;
  for (const [bg, countA] of bgA.entries()) {
    const countB = bgB.get(bg);
    if (countB) overlap += Math.min(countA, countB);
  }
  const dice = totalA + totalB > 0 ? (2 * overlap) / (totalA + totalB) : 0;

  return Math.max(jaccard, dice, jaccard * 0.55 + dice * 0.45);
}

/**
 * Prevents spreadsheet formula injection when exporting user-supplied text (TZ §14).
 */
export function csvFormulaGuard(value: string | null | undefined): string {
  if (value === null || value === undefined) return '';
  const s = String(value);
  if (/^[=+\-@\t\r]/.test(s)) {
    return `'${s}`;
  }
  return s;
}
