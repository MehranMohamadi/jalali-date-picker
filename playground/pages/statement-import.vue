<script setup lang="ts">
import { MAX_STATEMENT_BYTES, parseStatementCsv, previewStatement } from '../../src/utils/statementCsv'

const { transactions, normalizeJalaliDate, importStatementEntries, formatMoney, deviceStorageError } = useBudgetyar()
const text = ref('')
const message = ref('')
const delimiter = ref(',')
const header = ref(true)
const dateColumn = ref(0)
const titleColumn = ref(1)
const amountColumn = ref(2)
const unit = ref<'' | 'rial' | 'toman'>('')
const calendar = ref<'jalali' | 'gregorian'>('jalali')
const positiveExpense = ref(false)
const busy = ref(false)
let fileSelection = 0

const document = computed(() => {
  if (!text.value) return { rows: [], error: '' }
  try { return { rows: parseStatementCsv(text.value, delimiter.value), error: '' } }
  catch (error) { return { rows: [], error: (error as Error).message } }
})
const rowCount = computed(() => document.value.rows.reduce((max, row) => Math.max(max, row.length), 0))
const mappingValid = computed(() => new Set([dateColumn.value, titleColumn.value, amountColumn.value]).size === 3
  && [dateColumn.value, titleColumn.value, amountColumn.value].every((index) => index >= 0 && index < rowCount.value))
const preview = computed(() => !mappingValid.value || !unit.value ? [] : previewStatement(document.value.rows.slice(Number(header.value)), {
  date: dateColumn.value, title: titleColumn.value, amount: amountColumn.value,
  unit: unit.value, calendar: calendar.value, positiveExpense: positiveExpense.value,
}, transactions.value.filter((item) => item.sourceType !== 'credit-payment')
  .map((item) => ({ ...item, date: normalizeJalaliDate(item.date) }))))
const eligible = computed(() => preview.value.flatMap(({ entry, duplicate }) => entry && !duplicate ? [entry] : []))
const invalid = computed(() => preview.value.filter(({ entry }) => !entry).length)
const duplicates = computed(() => preview.value.filter(({ duplicate }) => duplicate).length)

function columnLabel(index: number) {
  const label = header.value ? document.value.rows[0]?.[index]?.trim() : ''
  return label || `‏ستون ${index + 1}`
}

async function chooseFile(event: Event) {
  const selection = ++fileSelection
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  text.value = ''
  message.value = ''
  if (!file) return
  if (file.size > MAX_STATEMENT_BYTES) {
    message.value = '‏حجم فایل باید حداکثر یک مگابایت باشد.'
    return
  }
  try {
    const value = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
    if (selection === fileSelection) text.value = value
  } catch {
    if (selection === fileSelection) message.value = '‏فایل را با کدگذاری UTF-8 ذخیره کنید.'
  } finally {
    if (selection === fileSelection) input.value = ''
  }
}

async function submit() {
  if (!eligible.value.length || busy.value) return
  busy.value = true
  try {
    const count = await importStatementEntries(eligible.value)
    message.value = count ? `‏${count.toLocaleString('fa-IR')} تراکنش وارد شد.` : '‏هیچ تراکنشی وارد نشد.'
    if (count) text.value = ''
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section class="workspace-page">
    <div class="section-title">
      <h1>‏ورود گردش حساب</h1>
      <NuxtLink to="/transactions" class="soft-button">‏تراکنش‌ها</NuxtLink>
    </div>
    <form class="glass-panel installment-form planning-form" @submit.prevent="submit">
      <fieldset :disabled="busy">
        <label>‏فایل CSV با کدگذاری UTF-8
          <input type="file" accept=".csv,.tsv,text/csv,text/tab-separated-values" @change="chooseFile">
        </label>
        <label>‏جداکننده
          <select v-model="delimiter"><option value=",">‏ویرگول</option><option value=";">‏نقطه‌ویرگول</option><option :value="'\t'">‏تب</option></select>
        </label>
        <label><input v-model="header" type="checkbox"> ‏ردیف اول نام ستون‌هاست</label>
        <template v-if="rowCount">
          <label>‏ستون تاریخ
            <select v-model.number="dateColumn"><option v-for="index in rowCount" :key="index" :value="index - 1">{{ columnLabel(index - 1) }}</option></select>
          </label>
          <label>‏ستون شرح
            <select v-model.number="titleColumn"><option v-for="index in rowCount" :key="index" :value="index - 1">{{ columnLabel(index - 1) }}</option></select>
          </label>
          <label>‏ستون مبلغ
            <select v-model.number="amountColumn"><option v-for="index in rowCount" :key="index" :value="index - 1">{{ columnLabel(index - 1) }}</option></select>
          </label>
          <label>‏واحد مبلغ
            <select v-model="unit"><option disabled value="">‏انتخاب واحد</option><option value="rial">‏ریال</option><option value="toman">‏تومان</option></select>
          </label>
          <label>‏تقویم
            <select v-model="calendar"><option value="jalali">‏شمسی</option><option value="gregorian">‏میلادی</option></select>
          </label>
          <label>‏مبلغ مثبت در فایل
            <select v-model="positiveExpense"><option :value="false">‏واریز</option><option :value="true">‏برداشت</option></select>
          </label>
        </template>
      </fieldset>
      <p v-if="document.error" role="alert">{{ document.error }}</p>
      <p v-else-if="rowCount && !mappingValid" role="alert">‏سه ستون جدا برای تاریخ، شرح و مبلغ انتخاب کنید.</p>
      <template v-if="preview.length">
        <p>‏{{ eligible.length }} آمادهٔ ثبت · {{ duplicates }} تکراری · {{ invalid }} نامعتبر. فقط ردیف‌های آماده ثبت می‌شوند.</p>
        <div class="table-wrap">
          <table>
            <thead><tr><th>‏ردیف</th><th>‏تاریخ</th><th>‏شرح</th><th>‏مبلغ</th><th>‏وضعیت</th></tr></thead>
            <tbody>
              <tr v-for="({ entry, duplicate }, index) in preview.slice(0, 50)" :key="index">
                <td>{{ index + (header ? 2 : 1) }}</td><td><bdi>{{ entry?.date }}</bdi></td><td>{{ entry?.title }}</td>
                <td>{{ entry && formatMoney(entry.amount) }}</td>
                <td>{{ entry ? duplicate ? '‏تکراری' : entry.type === 'expense' ? '‏برداشت' : '‏واریز' : '‏نامعتبر' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="preview.length > 50">‏۵۰ ردیف اول نمایش داده شده‌اند.</p>
        <button type="submit" class="primary-button" :disabled="busy || !eligible.length || deviceStorageError">‏تأیید و ثبت {{ eligible.length }} تراکنش</button>
      </template>
      <p v-if="message" role="status">{{ message }}</p>
    </form>
  </section>
</template>

<style scoped>
fieldset { display: grid; gap: 8px; min-width: 0; }
</style>
