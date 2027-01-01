<script setup lang="ts">
import { inWords, isChanged, lookUp, type Option, usualFor } from '~/lib/settings'
import type { Mark } from '~/composables/use-settings'

// One setting: its name, a sentence, the control, and how the last change went.
const props = defineProps<{ option: Option, id: string, value: unknown, mark?: Mark, locked?: string | null, waiting?: boolean, offers?: string[] }>()
const emit = defineEmits<{ change: [value: unknown] }>()
const route = useRoute()
const lit = computed(() => route.query.option === props.option.id || route.query.option === props.id)
const changed = computed(() => isChanged(props.option, props.value))
const see = computed(() => {
  const [source, name] = props.option.entry.see?.split('.') ?? []
  return source && name ? lookUp(source, name) : undefined
})
</script>

<template>
  <div class="option" :class="{ lit }" :data-option="option.id">
    <div class="min-w-0">
      <h4>
        {{ option.name }}
        <NuxtLink :to="{ path: route.path, query: { option: id } }" replace class="link" :aria-label="`Link to ${option.name}`" title="Link to this setting">
          #
        </NuxtLink>
      </h4>
      <p :id="`${id}-text`" class="text-base leading-snug text-toned">
        {{ option.entry.text }}
        <NuxtLink v-if="see" :to="`/settings/${see.section.id}?option=${encodeURIComponent(option.entry.see!)}`" class="underline underline-offset-4 hover:text-white">
          See {{ see.entry.name.toLowerCase() }}
        </NuxtLink>
      </p>
      <p v-if="changed || option.field.needsRestart || locked" class="text-base leading-snug text-night-300">
        <template v-if="locked">
          {{ locked }}
        </template>
        <template v-else>
          <span v-if="changed">Changed. Usually {{ inWords(option.field, usualFor(option)) }}. </span>
          <b v-if="waiting" class="font-semibold text-white">Needs a restart to take effect.</b>
          <span v-else-if="option.field.needsRestart">Takes effect after a restart.</span>
        </template>
      </p>
    </div>
    <div class="min-w-0">
      <OptionField :id="id" :field="option.field" :value="value" :label="option.name" :unit="option.entry.unit" :offers="offers" :disabled="!!locked" @change="emit('change', $event)" />
      <SaveMark :mark="mark" />
    </div>
  </div>
</template>

<style scoped>
.option {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 17rem);
  gap: 0.25rem 1.5rem;
  align-items: start;
  padding: 0.7rem 0.9rem;
  border-left: 4px solid transparent;
  background: rgb(8 34 43 / 0.75);
  scroll-margin-block: 7rem;
}

.option + .option {
  margin-top: 2px;
}

.lit {
  border-color: var(--color-coral-500);
  background: var(--color-night-800);
}

h4 {
  font-weight: 600;
  font-size: 1.25rem;
  line-height: 1.3;
}

.link {
  padding: 0 0.3rem;
  color: var(--color-night-400);
}

.link:hover {
  color: #ffffff;
}

@media (max-width: 639px) {
  .option {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
