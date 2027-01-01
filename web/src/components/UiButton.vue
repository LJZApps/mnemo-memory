<script setup lang="ts">
withDefaults(defineProps<{ variant?: 'solid' | 'plain' | 'danger'; type?: 'button' | 'submit' }>(), {
  variant: 'plain',
  type: 'button',
});
</script>

<template>
  <button
    :type="type"
    class="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-lg px-3.5 text-sm font-medium whitespace-nowrap transition-colors disabled:opacity-40"
    :class="{
      'bg-fg text-bg hover:opacity-85': variant === 'solid',
      'border hover:bg-soft': variant === 'plain',
      '-mr-3.5 text-muted hover:text-danger': variant === 'danger',
    }"
  >
    <slot />
  </button>
</template>
