<script setup lang="ts">
import { SwitchRoot, SwitchThumb } from 'reka-ui';

defineProps<{ modelValue: boolean; disabled?: boolean }>();
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>();
</script>

<template>
  <SwitchRoot
    :model-value="modelValue"
    :disabled="disabled"
    class="inline-flex h-6 w-10 shrink-0 items-center rounded-full bg-muted/50 p-0.5 transition-colors disabled:opacity-40 data-[state=checked]:bg-fg"
    @update:model-value="(value) => emit('update:modelValue', value)"
  >
    <SwitchThumb class="size-5 rounded-full bg-bg transition-transform data-[state=checked]:translate-x-4" />
  </SwitchRoot>
</template>
