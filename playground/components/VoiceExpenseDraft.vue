<script setup lang="ts">
import { Capacitor, registerPlugin } from '@capacitor/core'
import { draftSpokenExpense } from '../../src/utils/spokenExpense'

interface SpeechInput {
  lang: string
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: (() => void) | null
  onend: (() => void) | null
  start(): void
  abort(): void
}

const { form, categories, todayKey, matchTransactionCategoryRule } = useBudgetyar()
const { amountsHidden } = usePrivacy()
const inbox = registerPlugin<{ recognizeExpense(): Promise<{ text: string }> }>('BudgetyarInbox')
const finished = ref(false)
const transcript = ref('')
const busy = ref(false)
const message = ref('')
const available = ref(false)
let speech: SpeechInput | undefined
let constructor: (new () => SpeechInput) | undefined
let active = true
const native = () => Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('BudgetyarInbox')

onMounted(() => {
  const browser = window as Window & { SpeechRecognition?: new () => SpeechInput; webkitSpeechRecognition?: new () => SpeechInput }
  constructor = browser.SpeechRecognition ?? browser.webkitSpeechRecognition
  available.value = Boolean(constructor) || native()
})
onBeforeUnmount(() => { active = false; speech?.abort() })

async function listen() {
  if (busy.value) return
  message.value = ''
  busy.value = true
  if (native()) {
    try {
      const result = await inbox.recognizeExpense()
      if (active && result.text) transcript.value = result.text
    } catch { if (active) message.value = '‏تشخیص گفتار روی این دستگاه در دسترس نیست.' }
    finally { busy.value = false }
    return
  }
  try {
    if (!constructor) return
    speech = new constructor()
    speech.lang = 'fa-IR'
    speech.onresult = (event) => { if (active) transcript.value = event.results[0]?.[0]?.transcript ?? '' }
    speech.onerror = () => { if (active) message.value = '‏صدا تشخیص داده نشد. دسترسی میکروفون را بررسی کنید.'; busy.value = false }
    speech.onend = () => { busy.value = false }
    speech.start()
  } catch { busy.value = false; message.value = '‏میکروفون فعال نشد.' }
}

function applyDraft() {
  const draft = draftSpokenExpense(transcript.value, todayKey.value)
  if (draft.title) form.title = draft.title
  if (draft.amount && !amountsHidden.value) form.amount = draft.amount
  if (draft.date) form.date = draft.date
  const category = categories.value.find((item) => item.label.length > 1 && transcript.value.includes(item.label))
    ?? categories.value.find((item) => item.key === matchTransactionCategoryRule({
      id: 0, type: 'expense', title: draft.title, amount: draft.amount, date: draft.date, description: transcript.value,
    })?.categoryId)
  if (category) form.category = category.key
  finished.value = true
}
</script>

<template>
  <details class="workspace-disclosure" @toggle="finished = false">
    <summary class="soft-button">‏ثبت با صدا</summary>
    <p>‏مثلاً «دیروز برای تاکسی صد و بیست هزار تومان». تشخیص گفتار ممکن است از سرویس مرورگر یا گوشی استفاده کند.</p>
    <button v-if="available" type="button" class="soft-button" :disabled="busy" @click="listen">
      {{ busy ? '‏در حال شنیدن' : '‏شروع ضبط' }}
    </button>
    <label>‏متن هزینه
      <input v-model="transcript" type="text" maxlength="500" autocomplete="off">
    </label>
    <button class="soft-button" type="button" :disabled="!transcript.trim() || busy" @click="applyDraft">‏پر کردن فرم</button>
    <p v-if="finished || message" role="status">{{ message || '‏پیش از ثبت، مبلغ، تاریخ و دسته را بررسی کنید.' }}</p>
  </details>
</template>
