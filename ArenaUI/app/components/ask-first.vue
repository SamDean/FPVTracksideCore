<script setup lang="ts">
export interface Question { title: string, text: string, yes: string, act: () => unknown }
const question = defineModel<Question | null>({ required: true })

function accept(): void {
  const act = question.value?.act
  question.value = null
  act?.()
}
</script>

<template>
  <UModal :open="!!question" :title="question?.title" :description="question?.text" @update:open="question = null">
    <template #footer>
      <UButton size="xl" @click="accept">
        {{ question?.yes }}
      </UButton>
      <UButton size="xl" color="neutral" variant="subtle" @click="question = null">
        Cancel
      </UButton>
    </template>
  </UModal>
</template>
