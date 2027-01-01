<script setup lang="ts">
import { ref } from 'vue';
import UiButton from './UiButton.vue';

defineProps<{ label: string; confirm: string }>();
const emit = defineEmits<{ confirm: [] }>();

const armed = ref(false);

function click() {
  if (armed.value) emit('confirm');
  armed.value = !armed.value;
}
</script>

<template>
  <UiButton variant="danger" :class="{ 'text-danger!': armed }" @click="click" @blur="armed = false" @keydown.esc="armed = false">
    {{ armed ? confirm : label }}
  </UiButton>
</template>
