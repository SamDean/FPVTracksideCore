<script setup lang="ts">
import type { Question } from '~/components/ask-first.vue'
import { COMMAND_GROUPS, CONFIRM } from '~/data/settings-map'
import { api } from '~/lib/api'
import type { Command } from '~/lib/settings'

// Things FPVTrackside's own window can be told to do.
const props = defineProps<{ commands: Command[], plain?: boolean }>()
const { marks, mark } = useSettings()
const { info } = useFeed()
const route = useRoute()
const question = shallowRef<Question | null>(null)
const groups = computed(() => Object.entries(Object.groupBy(props.commands, command => command.group)).map(([name, commands]) => ({ name: COMMAND_GROUPS[name] ?? name, commands: commands ?? [] })))

function run(command: Command): void {
  const act = (): Promise<boolean> => mark(`command/${command.name}`, async () => void await api.write('POST', `app/commands/${encodeURIComponent(command.name)}`), 'Done')
  const ask = CONFIRM[command.name]
  if (ask) question.value = { ...ask, act }
  else void act()
}
const blocked = (command: Command): boolean => command.raceControl && !info.value?.raceControlEnabled
</script>

<template>
  <div class="space-y-5">
    <p v-if="commands.some(blocked)" class="text-toned">
      Some of these need <NuxtLink to="/settings/sharing?option=application.hTTPServerRaceControl" class="underline underline-offset-4">
        running races from the browser
      </NuxtLink> to be on.
    </p>
    <section v-for="group in groups" :key="group.name">
      <h3 v-if="!plain" class="pb-1 text-xl font-semibold">
        {{ group.name }}
      </h3>
      <ul class="grid gap-0.5 sm:grid-cols-2">
        <li v-for="command in group.commands" :key="command.name" :data-option="`command/${command.name}`" class="bg-night-900/60" :class="{ 'bg-night-800! outline-2 outline-coral-500': route.query.option === `command/${command.name}` }">
          <button type="button" class="w-full cursor-pointer px-[0.9rem] py-2 text-left hover:bg-night-700 disabled:cursor-default disabled:text-night-400 disabled:hover:bg-transparent" :disabled="blocked(command)" @click="run(command)">
            {{ command.summary.replace(/ \([^)]*\)$/, '') }}
          </button>
          <div class="px-[0.9rem] not-empty:pb-1">
            <SaveMark :mark="marks[`command/${command.name}`]" />
          </div>
        </li>
      </ul>
    </section>
    <AskFirst v-model="question" />
  </div>
</template>
