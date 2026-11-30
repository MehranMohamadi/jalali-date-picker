import assert from 'node:assert/strict'

const keys = {
  transactions: 'budgetyar-transactions-v1',
  budgets: 'budgetyar-budgets-v1',
  installments: 'budgetyar-installments-v1',
}

const read = (page, key) => page.evaluate((name) => JSON.parse(localStorage.getItem(name) ?? '[]'), key)
const confirm = (page) => page.getByRole('alertdialog')

export async function testFreeBeta(browser, origin) {
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' })
  const desktop = await browser.newContext({ viewport: { width: 1360, height: 900 }, serviceWorkers: 'block' })
  try {
    const first = await mobile.newPage()
    await first.goto(origin + '/')
    const start = first.getByRole('region', { name: /شروع با جیب‌طلا/ })
    await start.waitFor()
    assert.equal((await read(first, keys.budgets)).some(({ budget }) => budget > 0), false)
    await start.getByRole('link', { name: /بازیابی پشتیبان/ }).click()
    await first.waitForURL(/\/settings#device-backup$/)
    await first.locator('#device-backup').getByRole('button', { name: /بازیابی از فایل/ }).waitFor()
    await first.getByRole('link', { name: /حریم خصوصی/ }).click()
    await first.getByRole('heading', { name: /حریم خصوصی جیب‌طلا/ }).waitFor()
    await first.getByRole('link', { name: /شرایط نسخهٔ آزمایشی/ }).click()
    await first.getByRole('heading', { name: /شرایط استفاده از نسخهٔ آزمایشی/ }).waitFor()
    await first.getByRole('link', { name: /راهنما و پشتیبانی/ }).click()
    await first.getByRole('link', { name: /بخش عمومی گزارش خطا در GitHub/ }).waitFor()

    await first.goto(origin + '/')
    await start.getByRole('button', { name: /ثبت اولین هزینه/ }).click()
    await first.setViewportSize({ width: 390, height: 540 })
    const modal = first.locator('.transaction-modal')
    await modal.getByRole('textbox', { name: /مبلغ/ }).fill('۱۲۳۴۵۶۷')
    const title = 'خرید طولانی نمونه برای آزمون ثبت هزینه در صفحهٔ کوچک'
    await modal.getByRole('textbox', { name: /عنوان/ }).fill(title)
    await modal.getByRole('button', { name: /ثبت تراکنش/ }).click()
    await first.waitForFunction(
      (key) => JSON.parse(localStorage.getItem(key) ?? '[]').some((item) => item.amount === 1234567), keys.transactions,
    )
    assert.match(new URL(first.url()).pathname, /^\/$/)
    await start.waitFor({ state: 'hidden' })
    assert.equal((await read(first, keys.transactions))[0].title, title)
    console.log('PASS: mobile onboarding, support links, and first expense with reduced-height viewport')

    await desktop.addInitScript(({ budgets, installments }) => {
      if (sessionStorage.getItem('beta-fixture')) return
      localStorage.setItem(budgets, '[]')
      localStorage.setItem(installments, JSON.stringify([{
        id: 32, title: 'قسط پذیرش', amount: 200, category: 'other', startDate: '1404/06/01',
        dueDay: 20, totalCount: 1, paidCount: 0, paidIndexes: [], paymentMethod: 'cash',
      }]))
      sessionStorage.setItem('beta-fixture', '1')
    }, keys)
    const page = await desktop.newPage()
    await page.goto(origin + '/budgets')
    await page.locator('summary').filter({ hasText: 'ویرایش سقف بودجه' }).click()
    const amount = page.getByRole('textbox', { name: /بودجه \(تومان\)/ }).first()
    await amount.fill('۳۰۰۰۰۰')
    await amount.press('Tab')
    await page.waitForFunction((key) => JSON.parse(localStorage.getItem(key)).some(({ budget }) => budget === 300000), keys.budgets)
    const reset = page.getByRole('button', { name: /صفرکردن مبلغ بودجه‌ها/ })
    await reset.click()
    await confirm(page).getByRole('button', { name: /انصراف/ }).click()
    assert.equal((await read(page, keys.budgets))[0].budget, 300000)
    await reset.click()
    await confirm(page).getByRole('button', { name: /صفرکردن مبلغ‌ها/ }).click()
    await page.waitForFunction((key) => JSON.parse(localStorage.getItem(key)).every(({ budget }) => budget === 0), keys.budgets)

    await page.goto(origin + '/installments')
    await page.getByRole('button', { name: /ثبت پرداخت/ }).click()
    await confirm(page).getByRole('button', { name: /ثبت پرداخت/ }).click()
    await page.waitForFunction((key) => JSON.parse(localStorage.getItem(key)).some((item) => item.sourceId === '32'), keys.transactions)
    assert.equal((await read(page, keys.transactions)).filter((item) => item.sourceId === '32').length, 1)
    await page.getByRole('button', { name: /برگرداندن پرداخت آخر/ }).click()
    await confirm(page).getByRole('button', { name: /بازگردانی وضعیت/ }).click()
    await page.waitForFunction((key) => JSON.parse(localStorage.getItem(key)).length === 0, keys.transactions)
    assert.equal((await read(page, keys.installments))[0].paidCount, 0)
    console.log('PASS: desktop budget upsert/reset/cancel and installment pay/undo')
  } finally {
    await mobile.close()
    await desktop.close()
  }
}
