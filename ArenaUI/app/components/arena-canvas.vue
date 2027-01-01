<script setup lang="ts">
import type { Stage } from '~/composables/use-arena'
import { ArenaScene } from '~/lib/arena-scene'

const props = defineProps<{ stage: Stage }>()
const canvas = useTemplateRef('canvas')
const { videoFor } = useVideo()
const { photoOf } = usePilots()
const { motion } = useMotion()
let scene: ArenaScene | null = null

onMounted(() => {
  try {
    scene = new ArenaScene(canvas.value!, videoFor, photoOf)
  }
  catch (error) {
    console.warn('The 3D arena can\'t be drawn here', error)
    canDraw.value = false
    return
  }
  const arena = scene
  watchEffect(() => arena.setMotion(motion.value))
  watchEffect(() => 'live' in props.stage ? arena.setLive(props.stage.live) : arena.setShow(props.stage.show))
  if (import.meta.dev) Object.assign(window, { arena })
})
onBeforeUnmount(() => scene?.dispose())
</script>

<template>
  <div class="fixed inset-x-0 top-0" :style="{ bottom: `${stage.inset ?? 0}px` }">
    <canvas ref="canvas" class="absolute inset-0 size-full" aria-hidden="true" />
  </div>
</template>
