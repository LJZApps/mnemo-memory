<script setup lang="ts">
import { ref } from 'vue';
import ConfirmButton from './ConfirmButton.vue';
import { api, type Handoff, type Reminder } from '@/lib/api';
import { errorMessage, formatRelative } from '@/lib/utils';

const props = defineProps<{ item: Handoff | Reminder; open: boolean }>();
const emit = defineEmits<{ toggle: []; changed: [] }>();

const error = ref('');

async function remove() {
  try {
    await api.deleteOpen(props.item.id);
    emit('changed');
  } catch (err) {
    error.value = errorMessage(err);
  }
}
</script>

<template>
  <li class="border-b">
    <button type="button" class="block w-full py-4 text-left" :aria-expanded="open" @click="emit('toggle')">
      <span class="block wrap-break-word">{{ 'title' in item ? item.title : item.content }}</span>
      <span class="mt-0.5 block text-[13px] text-muted">
        <template v-if="'title' in item">
          Übergabe<template v-if="item.client"> aus {{ item.client }}</template> ·
          {{ item.resumedAt ? `fortgesetzt ${formatRelative(item.resumedAt)}` : `wartet, ${formatRelative(item.createdAt)}` }}
        </template>
        <template v-else>Taucht auf bei: {{ item.cue }}</template>
      </span>
    </button>

    <div v-if="open" class="pb-6 text-sm">
      <dl class="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5">
        <template v-if="'title' in item">
          <dt class="text-muted">Stand</dt>
          <dd class="wrap-break-word whitespace-pre-line">{{ item.state }}</dd>
          <template v-if="item.decisions.length">
            <dt class="text-muted">Entschieden</dt>
            <dd>
              <p v-for="d in item.decisions" :key="d" class="wrap-break-word">{{ d }}</p>
            </dd>
          </template>
          <dt class="text-muted">Als Nächstes</dt>
          <dd class="wrap-break-word">{{ item.nextStep }}</dd>
          <template v-if="item.resumedBy">
            <dt class="text-muted">Fortgesetzt in</dt>
            <dd>{{ item.resumedBy }}</dd>
          </template>
        </template>
        <template v-else>
          <template v-if="item.client">
            <dt class="text-muted">Gespeichert von</dt>
            <dd>{{ item.client }}</dd>
          </template>
          <dt class="text-muted">Gespeichert</dt>
          <dd>{{ formatRelative(item.createdAt) }}</dd>
        </template>
      </dl>
      <ConfirmButton class="mt-3 -ml-3.5" label="Löschen" confirm="Endgültig löschen?" @confirm="remove" />
      <p v-if="error" role="alert" class="mt-3 text-danger">{{ error }}</p>
    </div>
  </li>
</template>
