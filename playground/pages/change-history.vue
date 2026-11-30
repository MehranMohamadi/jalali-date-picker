<script setup lang="ts">
const { getLocalHistory, undoLocalHistory, localHistoryRevision, backupImportBusy, deviceReadBlocked } = useBudgetyar()
const { amountsHidden } = usePrivacy()
const ready = ref(false)
const labels = { delete: '‏حذف تراکنش', 'amount-edit': '‏ویرایش مبلغ', 'cloud-download': '‏دریافت نسخهٔ ابری' }
const historyEntries = computed(() => {
  void localHistoryRevision.value
  return ready.value && !deviceReadBlocked.value ? getLocalHistory() : []
})
onMounted(() => { ready.value = true })
const formatDate = new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium', timeStyle: 'short' })
</script>

<template>
  <section class="workspace-page">
    <div class="section-title">
      <h1>‏تاریخچهٔ تغییرات</h1>
      <NuxtLink to="/transactions" class="soft-button">‏تراکنش‌ها</NuxtLink>
    </div>
    <p>‏تاریخچه برای حساب فعلی روی همین دستگاه نگه داشته می‌شود. تا وقتی اطلاعات دوباره تغییر نکرده‌اند، آخرین تغییر ثبت‌شده قابل بازگردانی است.</p>
    <div v-if="historyEntries.length" class="notification-list">
      <article v-for="(entry, index) in historyEntries" :key="`${entry.createdAt}:${index}`" class="notification-suggestion">
        <div>
          <small>{{ formatDate.format(new Date(entry.createdAt)) }}</small>
          <strong>{{ labels[entry.kind] }}</strong>
          <span v-if="entry.title && !amountsHidden">{{ entry.title }}</span>
        </div>
        <button v-if="entry.canUndo" class="soft-button" type="button" :disabled="backupImportBusy" @click="undoLocalHistory">‏بازگردانی</button>
      </article>
    </div>
    <p v-else-if="ready">‏تغییری در تاریخچه ثبت نشده است.</p>
  </section>
</template>
