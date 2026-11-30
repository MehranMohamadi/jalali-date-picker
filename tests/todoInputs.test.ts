import { describe, expect, it } from 'vitest'
import { draftInvoiceRows } from '../src/utils/invoiceRows'
import { draftSpokenExpense } from '../src/utils/spokenExpense'
import { parseStatementCsv, previewStatement } from '../src/utils/statementCsv'

describe('reviewable finance inputs', () => {
  it('reads quoted CSV, converts rials, and flags duplicates before import', () => {
    const text = '\uFEFFتاریخ,شرح,مبلغ\r\n۱۴۰۴/۱/۱,"تاکسی, تهران",-۱۲۰۰۰۰\r\n1404/01/01,"تاکسی, تهران",-120000\r\n1404/01/02,خطا,-120001'
    const rows = parseStatementCsv(text, ',')
    expect(previewStatement(rows.slice(1), {
      date: 0, title: 1, amount: 2, unit: 'rial', calendar: 'jalali', positiveExpense: false,
    }, [])).toEqual([
      { entry: { date: '1404/01/01', title: 'تاکسی, تهران', amount: 12000, type: 'expense' }, duplicate: false },
      { entry: { date: '1404/01/01', title: 'تاکسی, تهران', amount: 12000, type: 'expense' }, duplicate: true },
      { entry: null, duplicate: false },
    ])
    expect(() => parseStatementCsv('"invalid', ',')).toThrow()
  })

  it('recognizes Persian spoken units and crosses a Jalali month for yesterday', () => {
    expect(draftSpokenExpense('دیروز برای تاکسی صد و بیست هزار تومان', '1404/02/01'))
      .toEqual({ title: 'برای تاکسی', amount: 120000, date: '1404/01/31' })
    expect(draftSpokenExpense('خرید ۱۲۰۰۰۰ ریال امروز', '1404/02/01').amount).toBe(12000)
    expect(draftSpokenExpense('خرید ۱۲۰۰۰ تومان و ۳۰۰۰ تومان', '1404/02/01').amount).toBe(0)
  })

  it('proposes invoice items with unit conversion and ignores totals', () => {
    expect(draftInvoiceRows('نان ۱۲۰۰۰ تومان\n۹۰٬۰۰۰ پنیر\nجمع ۲۱۰۰۰ تومان', 'rial'))
      .toEqual([{ title: 'نان', amount: 12000, selected: false }, { title: 'پنیر', amount: 9000, selected: false }])
  })
})
