<script setup lang="ts">
useSeoMeta({ title: 'راهنما و پشتیبانی | جیب‌طلا' })
</script>

<template>
  <InfoPage title="‏راهنما و پشتیبانی">
    <section>
      <h2>‏شروع روی همین دستگاه</h2>
      <p>‏از <NuxtLink to="/">نمای امروز</NuxtLink> اولین هزینه را ثبت کنید یا از <NuxtLink to="/budgets">بودجه‌ها</NuxtLink> برای دسته‌های خرج سقف بگذارید. برای این کار به ورود یا ثبت‌نام نیاز ندارید.</p>
    </section>
    <section>
      <h2>‏بازیابی یا انتقال اطلاعات</h2>
      <p>‏فایل JSON را از <NuxtLink to="/settings#device-backup">پشتیبان‌گیری در تنظیمات</NuxtLink> بگیرید. اگر ذخیره خطا داد، قبل از پاک‌کردن دادهٔ مرورگر، از دکمهٔ ذخیرهٔ فایل نجات در پیام خطا استفاده کنید.</p>
    </section>
    <section>
      <h2>‏ثبت تسویه یا قسط</h2>
      <p>‏خرید در گزارش ماه خودش باقی می‌ماند. بدهی اعتبار همهٔ ماه‌ها و اقساط سررسیدشده تا پایان ماه در ماندهٔ پس از تعهدات لحاظ می‌شوند. <NuxtLink to="/debts#credit-settlement">تسویهٔ اعتبار</NuxtLink> و <NuxtLink to="/installments">ثبت پرداخت قسط</NuxtLink> از همین مسیرها در دسترس‌اند.</p>
    </section>
    <section>
      <h2>‏گزارش خطا</h2>
      <p>‏نسخهٔ برنامه، نوع دستگاه یا مرورگر و مراحل بازتولید با مبلغ فرضی را در <a href="https://github.com/MehranMohamadi/jalali-date-picker/issues" target="_blank" rel="noopener noreferrer">بخش عمومی گزارش خطا در GitHub</a> بنویسید. رمز، فایل پشتیبان و اطلاعات واقعی مالی را در گزارش عمومی قرار ندهید.</p>
    </section>
  </InfoPage>
</template>
