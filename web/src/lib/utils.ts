import { ref } from 'vue';

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatRelative(iso: string): string {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return 'gerade eben';
  if (mins < 60) return `vor ${mins} Min.`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `vor ${hours} Std.`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'gestern';
  if (days < 30) return `vor ${days} Tagen`;
  return formatDate(iso);
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'Etwas ist schiefgelaufen.';
}

/** Clipboard-API gibt es nur über HTTPS oder localhost, daher der Fallback. */
async function writeClipboard(text: string) {
  if (navigator.clipboard) return navigator.clipboard.writeText(text);
  const area = document.createElement('textarea');
  area.value = text;
  area.style.position = 'fixed';
  document.body.append(area);
  area.select();
  document.execCommand('copy');
  area.remove();
}

export function useCopy() {
  const copied = ref(false);
  let timer = 0;
  async function copy(text: string) {
    await writeClipboard(text);
    copied.value = true;
    clearTimeout(timer);
    timer = window.setTimeout(() => (copied.value = false), 1600);
  }
  return { copied, copy };
}
