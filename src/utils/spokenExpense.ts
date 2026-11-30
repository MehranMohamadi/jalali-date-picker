import { normalizeDigits } from './bankNotification'
import { addJalaliDays, parseJalaliInput } from './jalali'

const words: Record<string, number> = {
  صفر: 0, یک: 1, یه: 1, دو: 2, سه: 3, چهار: 4, پنج: 5, شش: 6, هفت: 7, هشت: 8, نه: 9, ده: 10,
  یازده: 11, دوازده: 12, سیزده: 13, چهارده: 14, پانزده: 15, شانزده: 16, هفده: 17, هجده: 18, نوزده: 19,
  بیست: 20, سی: 30, چهل: 40, پنجاه: 50, شصت: 60, هفتاد: 70, هشتاد: 80, نود: 90,
  صد: 100, یکصد: 100, دویست: 200, سیصد: 300, چهارصد: 400, پانصد: 500,
  ششصد: 600, هفتصد: 700, هشتصد: 800, نهصد: 900,
}
const scales: Record<string, number> = { هزار: 1000, میلیون: 1e6, میلیارد: 1e9 }

function parseSpokenNumber(text: string) {
  const tokens = text.split(/\s+/)
  let start = tokens.length
  while (start > 0 && (Object.hasOwn(words, tokens[start - 1]!) || Object.hasOwn(scales, tokens[start - 1]!)
    || tokens[start - 1] === 'و' || /^\d+(?:[,٬]\d{3})*$/.test(tokens[start - 1]!))) start -= 1
  if (tokens[start] === 'و') start += 1
  const number = tokens.slice(start).filter((token) => token !== 'و')
  let total = 0
  let chunk = 0
  let lastValue = Infinity
  let lastScale = Infinity
  for (const token of number) {
    const scale = scales[token]
    if (scale) {
      if (scale >= lastScale) return null
      total += (chunk || 1) * scale
      chunk = 0
      lastValue = Infinity
      lastScale = scale
      continue
    }
    const value = words[token] ?? Number(token.replace(/[,٬]/g, ''))
    if (value >= lastValue) return null
    chunk += value
    lastValue = value
  }
  const amount = total + chunk
  return Number.isSafeInteger(amount) && amount > 0 ? { amount, title: tokens.slice(0, start).join(' ') } : null
}

export function draftSpokenExpense(transcript: string, today: string) {
  const text = normalizeDigits(transcript.trim()).replace(/[\u200c\u200e\u200f]/g, ' ')
    .replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/\s+/g, ' ').slice(0, 500)
  const amounts = [...text.matchAll(/(تومان|تومن|تومَن|ریال|﷼)(?=\s|[،؛.!؟]|$)/g)]
  const match = amounts.length === 1 ? amounts[0] : undefined
  const parsed = match && parseSpokenNumber(text.slice(0, match.index).trim())
  const amount = parsed ? parsed.amount / (match?.[1] === 'ریال' || match?.[1] === '﷼' ? 10 : 1) : 0
  const explicit = text.match(/\d{3,4}[/-]\d{1,2}[/-]\d{1,2}/)?.[0]
  const current = parseJalaliInput(today)
  const date = explicit ? parseJalaliInput(explicit) : current
    ? addJalaliDays(current, /پریروز|پری روز/.test(text) ? -2 : /دیروز/.test(text) ? -1 : 0) : null
  const title = (parsed ? `${parsed.title} ${text.slice((match?.index ?? 0) + (match?.[0].length ?? 0))}` : text)
    .replace(/پریروز|پری روز|دیروز|امروز|\d{3,4}[/-]\d{1,2}[/-]\d{1,2}|پرداخت کردم|خرج کردم|شد/gu, '')
    .trim().slice(0, 100)
  return {
    amount: Number.isSafeInteger(amount) ? amount : 0,
    date: date ? `${date.year}/${String(date.month).padStart(2, '0')}/${String(date.day).padStart(2, '0')}` : '',
    title,
  }
}
