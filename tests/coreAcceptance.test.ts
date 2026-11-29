import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useBudgetyar } from '../playground/composables/useBudgetyar'

const app = useBudgetyar()

beforeEach(() => {
  app.transactions.value = []
  app.installments.value = []
  vi.stubGlobal('window', { setTimeout: vi.fn() })
})
afterEach(() => {
  app.transactions.value = []
  app.isModalOpen.value = false
  vi.unstubAllGlobals()
})

describe('core transaction acceptance', () => {
  it('accepts Persian and Arabic grouped amounts and rejects sign, decimals and unsafe integers', () => {
    expect(app.parseMoneyInput('۱۲٬٣۴۵')).toBe(12345)
    expect(app.parseMoneyInput('۱۲٬٣۴')).toBe(1234)
    for (const rejected of ['-100', '12.5', '۱۲٫۵', '9007199254740992']) {
      expect(app.parseMoneyInput(rejected)).toBe(0)
    }
  })

  it('rejects invalid dates and only saves an open form once', () => {
    app.openModal('expense')
    Object.assign(app.form, { title: 'خرید آزمایشی', amount: 12000, date: '1404/12/30' })
    app.saveTransaction()
    expect(app.transactions.value).toHaveLength(0)
    app.form.date = '۱۴۰۳/۱۲/۳۰'
    app.saveTransaction()
    app.saveTransaction()
    expect(app.transactions.value).toHaveLength(1)
    expect(app.transactions.value[0]).toMatchObject({ date: '1403/12/30', amount: 12000 })
  })

  it('preserves numeric report amounts and renders imported spreadsheet text as data', () => {
    app.transactions.value = [{
      id: 1, type: 'expense', title: '=1+1', amount: 12000, date: '1403/12/30',
      description: '<b>متن فارسی</b>',
    }]
    const csv = app.buildCsvReport()
    const html = app.buildExcelReport()
    expect(csv).toContain('مبلغ (تومان)')
    expect(csv).toContain(`"'=1+1"`)
    expect(csv).toContain('"12000"')
    expect(html).toContain('<td>12000</td>')
    expect(html).toContain('&lt;b&gt;متن فارسی&lt;/b&gt;')
    expect(html).not.toContain('<b>متن فارسی</b>')
  })
})
