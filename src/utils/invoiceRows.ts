import { normalizeDigits } from './bankNotification'

export function draftInvoiceRows(text: string, unit: 'rial' | 'toman') {
  return text.split(/\r?\n/).slice(0, 200).flatMap((line) => {
    const normalized = normalizeDigits(line).replace(/[\u200e\u200f\u202a-\u202e]/g, '').trim()
    if (/جمع|مجموع|تخفیف|مالیات|مانده|موجودی|پایانه|کارت|تلفن|تاریخ|پرداخت|فاکتور/.test(normalized)) return []
    const trailing = normalized.match(/^(.+?)\s+([\d,٬]+)\s*(ریال|تومان|تومن|﷼)?$/)
    const leading = trailing ? null : normalized.match(/^([\d,٬]+)\s+([^\d]+)$/)
    if (!trailing && !leading) return []
    const title = (trailing?.[1] ?? leading![2]!).trim().slice(0, 200)
    const value = Number((trailing?.[2] ?? leading![1]!).replace(/[,٬]/g, ''))
    const currency = trailing?.[3] ? /ریال|﷼/.test(trailing[3]) ? 'rial' : 'toman' : unit
    const amount = value / (currency === 'rial' ? 10 : 1)
    return /[آ-یa-z]/i.test(title) && Number.isSafeInteger(amount) && amount > 0 && amount <= 1e13
      ? [{ title, amount, selected: false }] : []
  })
}
