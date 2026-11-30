<script setup lang="ts">
defineProps<{ title: string }>()
</script>

<template>
  <article class="workspace-page info-page glass-panel">
    <h1>{{ title }}</h1>
    <slot />
    <nav class="info-links" aria-label="‏اسناد و راهنما">
      <NuxtLink to="/settings">‏تنظیمات</NuxtLink>
      <NuxtLink to="/privacy">‏حریم خصوصی</NuxtLink>
      <NuxtLink to="/terms">‏شرایط نسخهٔ آزمایشی</NuxtLink>
      <NuxtLink to="/support">‏راهنما و پشتیبانی</NuxtLink>
    </nav>
  </article>
</template>

<style>
.info-page { max-width: 760px; padding: clamp(14px, 3vw, 26px); line-height: 1.8; }
.info-page h1, .info-page h2, .info-page p { margin: 0; }
.info-page h1 { font-size: clamp(1.2rem, 3vw, 1.65rem); }
.info-page h2 { font-size: 1rem; color: var(--text); }
.info-page section { display: grid; gap: 5px; }
.info-page p { color: var(--muted); }
.info-page a { color: var(--text); text-decoration: underline; text-underline-offset: .25em; }
.info-links { display: flex; flex-wrap: wrap; gap: 8px 18px; border-top: 1px solid var(--line); padding-top: 14px; }
</style>
