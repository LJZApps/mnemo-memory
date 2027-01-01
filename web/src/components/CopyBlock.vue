<script setup lang="ts">
import { Check, Copy } from 'lucide-vue-next';
import { useCopy } from '@/lib/utils';

defineProps<{ text: string; label: string }>();
const { copied, copy } = useCopy();
</script>

<template>
  <div class="flex items-start rounded-lg bg-soft">
    <pre class="min-w-0 flex-1 overflow-x-auto px-4 py-3 font-mono text-[13px] leading-relaxed" tabindex="0">{{ text }}</pre>
    <button
      type="button"
      class="m-1 flex size-9 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:text-fg"
      :aria-label="copied ? 'Kopiert' : `${label} kopieren`"
      @click="copy(text)"
    >
      <Check v-if="copied" class="size-4 text-fg" />
      <Copy v-else class="size-4" />
    </button>
  </div>
</template>
