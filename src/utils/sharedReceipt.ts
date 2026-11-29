import { normalizeDigits } from './bankNotification'

export function draftSharedReceipt(text: string) {
  const description = text.trim().slice(0, 8000)
  const amounts = new Set<number>()
  for (const line of normalizeDigits(description).split('\n')) {
    if (/مانده|موجودی/.test(line)) continue
    for (const [, digits, unit] of line.matchAll(/(?<![\d,٬،.\-])(\d{1,3}(?:[,٬،]\d{3})+|\d+)\s*(تومان|تومن|ریال|﷼)/g)) {
      const raw = Number(digits.replace(/\D/g, ''))
      const amount = unit === 'ریال' || unit === '﷼' ? raw / 10 : raw
      if (Number.isSafeInteger(amount) && amount > 0) amounts.add(amount)
    }
  }
  return {
    title: description.split(/\r?\n/, 1)[0].slice(0, 100),
    description,
    amount: amounts.size === 1 ? [...amounts][0] : 0,
  }
}
