<script setup lang="ts">
import { api } from '~/lib/api'
import { csvOf, type ExportTable, fileName, isBlank } from '~/lib/csv'

// The event's tables as files for a spreadsheet.
const props = defineProps<{ /** Whether a race has been finished. Until then the results only list who flies. */ finished: boolean }>()
const { event } = useFeed()
const { busy, run } = useCommand()
const toast = useToast()
/** Every lap of a long event takes a while to put together. */
const TIMEOUT_MS = 60000

function save(table: string, name: string): void {
  void run(async () => {
    const data = await api.get<ExportTable>(`export/${table}`, TIMEOUT_MS)
    if (table === 'race-results' ? !props.finished : isBlank(data)) {
      toast.add({ title: 'Nothing to save yet', description: 'This fills up as races are flown.', icon: 'i-lucide-info' })
      return
    }
    const url = URL.createObjectURL(new Blob([csvOf(data)], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = fileName(event.value?.name ?? '', name)
    link.click()
    // Some browsers only start reading it after the click.
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  })
}
const items = [
  { label: 'Results of every race', onSelect: () => save('race-results', 'results of every race') },
  { label: 'Every lap', onSelect: () => save('raw-laps', 'every lap') },
  { label: 'Best laps', onSelect: () => save('pbs', 'best laps') },
]
</script>

<template>
  <UDropdownMenu :items="items" :ui="{ content: 'min-w-60', item: 'text-lg py-2' }">
    <UButton size="xl" color="neutral" variant="subtle" trailing-icon="i-lucide-chevron-down" :disabled="busy">
      {{ busy ? 'Reading' : 'Download' }}
    </UButton>
  </UDropdownMenu>
</template>
