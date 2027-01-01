<script setup lang="ts">
// Text that changes every frame, written straight to the page so nothing else has to re-render.
const props = defineProps<{ read: () => string }>()
const element = useTemplateRef('element')
let frame = 0

function update(): void {
  const text = props.read()
  if (element.value && element.value.textContent !== text) element.value.textContent = text
  frame = requestAnimationFrame(update)
}
onMounted(update)
onBeforeUnmount(() => cancelAnimationFrame(frame))
</script>

<template>
  <span ref="element" />
</template>
