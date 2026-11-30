<script setup lang="ts">
import { draftInvoiceRows } from '../../src/utils/invoiceRows'
import { parseJalaliInput } from '../../src/utils/jalali'

const MAX_IMAGE_BYTES = 5 * 1024 * 1024
const { categories, todayKey, normalizeJalaliDate, openSharedReceipt, importStatementEntries, parseMoneyInput, deviceStorageError, matchTransactionCategoryRule } = useBudgetyar()
const { amountsHidden } = usePrivacy()
const sharedImage = useSharedReceiptImage()
const image = shallowRef<Blob | null>(null)
const imagePreview = ref('')
watch(image, (blob, _, onCleanup) => {
  imagePreview.value = blob ? URL.createObjectURL(blob) : ''
  const url = imagePreview.value
  if (url) onCleanup(() => URL.revokeObjectURL(url))
})
const text = ref('')
const unit = ref<'' | 'rial' | 'toman'>('')
const date = ref('')
const message = ref('')
const progress = ref(0)
const busy = ref(false)
const rows = ref<Array<{ title: string; amount: string; category: string; selected: boolean }>>([])
const selectedRows = computed(() => rows.value.filter((row) => row.selected))
const validRows = computed(() => selectedRows.value.every((row) => row.title.trim() && row.title.length <= 200
  && parseMoneyInput(row.amount) > 0 && parseMoneyInput(row.amount) <= 1e13))
let active = true

function acceptImage(blob: Blob) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(blob.type) || blob.size > MAX_IMAGE_BYTES || !blob.size) {
    message.value = '‏تصویر باید JPEG، PNG یا WebP و حداکثر ۵ مگابایت باشد.'
    return
  }
  image.value = blob
  message.value = ''
  rows.value = []
  text.value = ''
}

watch([sharedImage, busy], ([blob]) => {
  if (!blob || busy.value) return
  acceptImage(blob)
  sharedImage.value = null
})

onMounted(() => {
  date.value = todayKey.value
  if (sharedImage.value) {
    acceptImage(sharedImage.value)
    sharedImage.value = null
  }
})
onBeforeUnmount(() => { active = false })

function chooseImage(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) acceptImage(file)
  input.value = ''
}

async function scan() {
  if (!image.value || busy.value || amountsHidden.value) return
  const file = image.value
  busy.value = true
  message.value = ''
  rows.value = []
  progress.value = 0
  let bitmap: ImageBitmap | undefined
  try {
    bitmap = await createImageBitmap(file)
    const scale = Math.min(1, 2200 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas unavailable')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const prepared = await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject()))
    if (!active) return
    const { recognizeReceipt } = await import('../utils/receiptOcr.client')
    const result = await recognizeReceipt(prepared, (value) => { if (active) progress.value = value })
    if (!active || amountsHidden.value) return
    text.value = result.slice(0, 8000)
    if (!text.value) message.value = '‏متنی پیدا نشد. عکس واضح‌تری بگیرید یا متن را وارد کنید.'
  } catch {
    if (active) message.value = '‏خواندن تصویر انجام نشد. تصویر دیگری انتخاب کنید یا متن را وارد کنید.'
  } finally {
    bitmap?.close()
    busy.value = false
  }
}

function prepareItems() {
  if (!unit.value) return
  rows.value = draftInvoiceRows(text.value, unit.value).map((item) => {
    const rule = matchTransactionCategoryRule({ ...item, id: 0, date: date.value, type: 'expense', paymentMethod: 'cash' })
    return { ...item, amount: String(item.amount), category: rule?.categoryId ?? 'other' }
  })
  message.value = rows.value.length ? '' : '‏ردیف قابل تشخیصی پیدا نشد. متن را اصلاح کنید.'
}

async function saveItems() {
  if (busy.value || amountsHidden.value || !selectedRows.value.length || !validRows.value || !parseJalaliInput(date.value)) return
  busy.value = true
  try {
    const entries = selectedRows.value.map((row) => ({
      title: row.title.trim(), date: normalizeJalaliDate(date.value), amount: parseMoneyInput(row.amount),
      category: row.category, type: 'expense' as const,
    }))
    const count = await importStatementEntries(entries)
    message.value = `‏${count.toLocaleString('fa-IR')} ردیف ثبت شد. ردیف‌های تکراری جا افتادند.`
    if (count) rows.value = []
  } finally { busy.value = false }
}
</script>

<template>
  <section class="workspace-page">
    <div class="section-title"><h1>‏اسکن رسید یا فاکتور</h1><NuxtLink to="/transactions" class="soft-button">‏تراکنش‌ها</NuxtLink></div>
    <p v-if="amountsHidden">‏برای بررسی مبلغ‌ها، نمایش مبلغ را فعال کنید.</p>
    <template v-else>
      <div class="glass-panel installment-form planning-form">
        <label>‏تصویر رسید
          <input type="file" accept="image/jpeg,image/png,image/webp" :disabled="busy" @change="chooseImage">
        </label>
        <img v-if="imagePreview" class="receipt-preview" :src="imagePreview" alt="‏تصویر انتخاب‌شدهٔ رسید">
        <button class="soft-button" type="button" :disabled="!image || busy" @click="scan">
          {{ busy ? `‏در حال پردازش ${Math.round(progress * 100)}٪` : '‏خواندن تصویر روی دستگاه' }}
        </button>
        <label>‏متن قابل ویرایش رسید
          <textarea v-model="text" rows="7" maxlength="8000" :disabled="busy" @input="rows = []" />
        </label>
        <p>‏نتیجهٔ تشخیص فارسی ممکن است خطا داشته باشد. قبل از ثبت، مبلغ و شرح را با تصویر اصلی مقایسه کنید.</p>
        <button class="soft-button" type="button" :disabled="!text.trim() || busy" @click="openSharedReceipt(text)">‏باز کردن فرم یک هزینه</button>
        <label>‏واحد مبلغ ردیف‌های بدون واحد
          <select v-model="unit" :disabled="busy" @change="rows = []">
            <option disabled value="">‏انتخاب واحد</option><option value="rial">‏ریال</option><option value="toman">‏تومان</option>
          </select>
        </label>
        <button class="soft-button" type="button" :disabled="!text.trim() || !unit || busy" @click="prepareItems">‏پیشنهاد ردیف‌های فاکتور</button>
      </div>
      <form v-if="rows.length" class="glass-panel installment-form planning-form" @submit.prevent="saveItems">
        <label>‏تاریخ شمسی خرید
          <input v-model="date" type="text" dir="ltr" required :disabled="busy">
        </label>
        <p>‏ردیف‌هایی را که می‌خواهید ثبت شوند انتخاب کنید. جمع کل و اطلاعات پرداخت در فهرست ردیف‌ها نیستند.</p>
        <fieldset v-for="(row, index) in rows" :key="index" :disabled="busy">
          <label><input v-model="row.selected" type="checkbox"> ‏ثبت ردیف {{ index + 1 }}</label>
          <label>‏شرح <input v-model="row.title" type="text" maxlength="200"></label>
          <label>‏مبلغ (تومان) <input v-model="row.amount" type="text" inputmode="numeric"></label>
          <label>‏دسته <select v-model="row.category"><option v-for="category in categories" :key="category.key" :value="category.key">{{ category.label }}</option></select></label>
        </fieldset>
        <button class="primary-button" type="submit" :disabled="busy || deviceStorageError || !selectedRows.length || !validRows || !parseJalaliInput(date)">
          ‏تأیید و ثبت {{ selectedRows.length }} ردیف
        </button>
      </form>
      <p v-if="message" role="status">{{ message }}</p>
    </template>
  </section>
</template>

<style scoped>
.receipt-preview { display: block; max-width: 100%; max-height: 18rem; object-fit: contain; }
fieldset { display: grid; gap: 8px; min-width: 0; }
</style>
