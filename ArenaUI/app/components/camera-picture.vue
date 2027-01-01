<script setup lang="ts">
// A camera's picture, or one channel's part of it, as it arrives. Any number can show the same camera.
// `within` is the shape of the space it has to fit in.
const props = defineProps<{ id: string, ratio?: number, flipX?: boolean, flipY?: boolean, within?: number }>()
const { videoFor } = useVideo()
const feed = computed(() => videoFor(props.id))
const video = useTemplateRef('video')

const shape = computed(() => {
  const { element, crop } = feed.value ?? {}
  return props.ratio ?? (element?.videoWidth && crop ? crop.width * element.videoWidth / (crop.height * element.videoHeight) : 16 / 9)
})
const place = computed(() => {
  const { x, y, width, height } = feed.value?.crop ?? { x: 0, y: 0, width: 1, height: 1 }
  return { left: `${-x / width * 100}%`, top: `${-y / height * 100}%`, width: `${100 / width}%`, height: `${100 / height}%` }
})
const turned = computed(() => `scale(${!!feed.value?.flipX !== !!props.flipX ? -1 : 1}, ${props.flipY ? -1 : 1})`)

watch([() => feed.value?.element.srcObject, video] as const, ([stream, element]) => {
  if (!element || !stream || element.srcObject === stream) return
  element.muted = true
  element.srcObject = stream
  element.play().catch((error: unknown) => console.debug('Picture not ready', error))
}, { immediate: true, flush: 'post' })
onBeforeUnmount(() => {
  if (video.value) video.value.srcObject = null
})
</script>

<template>
  <div class="relative overflow-hidden bg-black" :style="{ aspectRatio: shape, ...(within ? shape < within ? { height: '100%' } : { width: '100%' } : {}) }">
    <div v-show="feed" class="absolute inset-0 overflow-hidden" :style="{ transform: turned }">
      <video ref="video" playsinline class="absolute max-w-none object-fill" :style="place" aria-hidden="true" />
    </div>
    <div v-if="!feed" class="absolute inset-0 grid place-items-center p-2 text-center text-toned">
      <slot name="none" />
    </div>
    <slot />
  </div>
</template>
