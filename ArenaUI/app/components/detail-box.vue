<script setup lang="ts">
defineProps<{ label: string, hint?: string, autocomplete?: string, value: string, problem?: string, saved: boolean }>()
const emit = defineEmits<{ type: [event: Event], leave: [] }>()
const id = useId()
</script>

<template>
  <div>
    <div class="flex items-baseline justify-between gap-3">
      <label :for="id" class="text-xl font-semibold">{{ label }}</label>
      <span role="status" class="text-toned">{{ saved ? 'Saved' : '' }}</span>
    </div>
    <input :id="id" type="text" maxlength="80" :autocomplete="autocomplete ?? 'off'" :value="value" :aria-invalid="!!problem" :aria-describedby="problem || hint ? `${id}-more` : undefined" class="w-full border border-night-400 bg-night-950 px-3 py-2 text-xl" @input="emit('type', $event)" @change="emit('leave')">
    <p v-if="problem || hint" :id="`${id}-more`" :role="problem ? 'alert' : undefined" :class="problem ? 'font-semibold text-coral-400' : 'text-toned'">
      {{ problem ?? hint }}
    </p>
  </div>
</template>
