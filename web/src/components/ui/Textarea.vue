<script setup lang="ts">
import { type HTMLAttributes, computed } from 'vue';
import { cn } from '@/lib/utils';

const props = defineProps<{
  modelValue?: string;
  placeholder?: string;
  rows?: number;
  class?: HTMLAttributes['class'];
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void;
}>();

const classes = computed(() =>
  cn(
    'flex w-full rounded-xl border border-input bg-card px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground/70 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring resize-none',
    props.class,
  ),
);
</script>

<template>
  <textarea
    :rows="rows ?? 3"
    :value="modelValue"
    :placeholder="placeholder"
    :class="classes"
    @input="emit('update:modelValue', ($event.target as HTMLTextAreaElement).value)"
  />
</template>
