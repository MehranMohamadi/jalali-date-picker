import { describe, expect, it } from 'vitest'
import { draftSharedReceipt } from '../src/utils/sharedReceipt'

describe('shared receipt drafts', () => {
  it('prefills the expense amount in toman and keeps the shared text editable', () => {
    const text = 'رسید خرید\nمبلغ ۱٬۲۵۰٬۰۰۰ ریال\nموجودی ۹۰۰٬۰۰۰ تومان'
    expect(draftSharedReceipt(text)).toEqual({ title: 'رسید خرید', amount: 125000, description: text })
  })

  it.each(['رسید شماره 123450', '۱۰۰۰ تومان و ۲۵۰۰ تومان', 'مانده 123000 تومان', 'مبلغ -250000 ریال'])(
    'leaves the amount blank for ambiguous text %s',
    (text) => expect(draftSharedReceipt(text).amount).toBe(0),
  )
})
