<script setup lang="ts">
import type { PilotPhoto } from '~/lib/api-types'
import { photoCrop } from '~/lib/arena-layout'
import { drawPhoto, dropPhoto, type PhotoUse, takePhoto } from '~/lib/photo-store'

// A still of a pilot, in whatever shape its class gives it. Nothing at all without a photo.
const props = defineProps<{ pilot: string }>()
const { photoOf } = usePilots()
const canvas = useTemplateRef('canvas')
const photo = computed(() => photoOf(props.pilot))
const shown = ref(false)
let use: PhotoUse | null = null
let stopLooking = (): void => {}

function drop(): void {
  stopLooking()
  if (use) dropPhoto(use, false)
  use = null
}
/** Only photos someone can see are read: a whole club's would be hundreds of megabytes over the venue's network. */
function seen(target: Element): Promise<void> {
  return new Promise((resolve) => {
    const observer = new IntersectionObserver((changes) => {
      if (!changes.some(change => change.isIntersecting)) return
      observer.disconnect()
      resolve()
    }, { rootMargin: '150px' })
    observer.observe(target)
    stopLooking = () => observer.disconnect()
  })
}
async function draw(next: PilotPhoto | null): Promise<void> {
  drop()
  shown.value = false
  const target = canvas.value
  if (!next || !target) return
  await seen(target)
  if (photo.value?.url !== next.url || canvas.value !== target) return
  const mine = use = takePhoto(next, false)
  const loaded = await mine.ready
  if (use !== mine || !loaded) return
  const sharp = Math.min(3, window.devicePixelRatio)
  target.width = Math.max(1, Math.round(target.clientWidth * sharp))
  target.height = Math.max(1, Math.round(target.clientHeight * sharp))
  drawPhoto(target, loaded, photoCrop(loaded.width / loaded.height, target.width / target.height), next)
  shown.value = true
}
// The canvas counts too: it arrives after the photo when the pilots were already read.
watch([() => photo.value?.url, canvas], () => void draw(photo.value), { flush: 'post' })
onBeforeUnmount(drop)
</script>

<template>
  <canvas v-if="photo" ref="canvas" aria-hidden="true" class="shrink-0 object-cover transition-opacity duration-300" :class="{ 'opacity-0': !shown }" />
</template>
