import { normalizeDigits } from './bankNotification'
import { parseJalaliInput, toJalali } from './jalali'
import { parseDateOnly } from './dateOnly'

export const MAX_STATEMENT_BYTES = 1024 * 1024
const MAX_ROWS = 3000

export function parseStatementCsv(source: string, delimiter: string): string[][] {
  if (![',', ';', '\t'].includes(delimiter) || source.length > MAX_STATEMENT_BYTES) throw new Error('‏فایل یا جداکننده معتبر نیست.')
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  let closedQuote = false
  const text = source.replace(/^\uFEFF/, '')
  function column() {
    row.push(field)
    field = ''
    closedQuote = false
    if (row.length > 100) throw new Error('‏تعداد ستون‌ها بیش از حد مجاز است.')
  }
  function record() {
    column()
    if (row.some((value) => value.trim())) rows.push(row)
    row = []
    if (rows.length > MAX_ROWS + 1) throw new Error('‏فایل بیش از ۳۰۰۰ ردیف دارد.')
  }
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]!
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') { field += '"'; index += 1 }
      else if (character === '"') { quoted = false; closedQuote = true }
      else field += character
    } else if (character === delimiter) column()
    else if (character === '\n' || character === '\r') {
      if (character === '\r' && text[index + 1] === '\n') index += 1
      record()
    } else if (character === '"' && !field && !closedQuote) quoted = true
    else if (closedQuote || character === '"') throw new Error('‏نقل‌قول‌های فایل CSV معتبر نیستند.')
    else field += character
  }
  if (quoted) throw new Error('‏یکی از خانه‌های فایل CSV بسته نشده است.')
  if (field || row.length || closedQuote) record()
  if (!rows.length) throw new Error('‏فایل خالی است.')
  return rows
}

interface StatementMapping {
  date: number
  title: number
  amount: number
  unit: 'rial' | 'toman'
  calendar: 'jalali' | 'gregorian'
  positiveExpense: boolean
}

export interface StatementEntry {
  date: string
  title: string
  amount: number
  type: 'expense' | 'income'
}

function jalaliKey(value: string, calendar: StatementMapping['calendar']) {
  const normalized = normalizeDigits(value.trim()).replace(/\//g, '-')
  if (calendar === 'gregorian' && !/^\d{4}-\d{1,2}-\d{1,2}$/.test(normalized)) return ''
  const parts = normalized.split('-')
  const iso = parts.map((part, index) => index ? part.padStart(2, '0') : part).join('-')
  const date = calendar === 'jalali' ? parseJalaliInput(normalized) : parseDateOnly(iso) ? toJalali(iso) : null
  return date ? `${date.year}/${String(date.month).padStart(2, '0')}/${String(date.day).padStart(2, '0')}` : ''
}

export function statementEntryKey(entry: StatementEntry) {
  return JSON.stringify([entry.date, entry.type, entry.amount,
    entry.title.normalize('NFKC').replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/\s+/g, ' ').trim().toLowerCase()])
}

export function previewStatement(rows: string[][], mapping: StatementMapping, existing: StatementEntry[]) {
  const keys = new Set(existing.map(statementEntryKey))
  return rows.map((row) => {
    const title = (row[mapping.title] ?? '').trim()
    let date = ''
    try { date = jalaliKey(row[mapping.date] ?? '', mapping.calendar) } catch { /* An unsupported calendar year is an invalid row. */ }
    const raw = normalizeDigits((row[mapping.amount] ?? '').trim()).replace(/−/g, '-')
    const numeric = /^[+-]?(?:\d+|\d{1,3}(?:[,٬، \u00a0]\d{3})+)$/.test(raw)
      ? Number(raw.replace(/[,٬، \u00a0]/g, '')) : NaN
    const amount = Math.abs(numeric) / (mapping.unit === 'rial' ? 10 : 1)
    if (!date || !title || title.length > 200 || !Number.isSafeInteger(numeric) || !Number.isSafeInteger(amount) || !amount || amount > 1e13) {
      return { entry: null, duplicate: false }
    }
    const entry: StatementEntry = {
      date, title, amount, type: (numeric > 0) === mapping.positiveExpense ? 'expense' : 'income',
    }
    const key = statementEntryKey(entry)
    const duplicate = keys.has(key)
    keys.add(key)
    return { entry, duplicate }
  })
}
