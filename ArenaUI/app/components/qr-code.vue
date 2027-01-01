<script setup lang="ts">
import { qrCode } from '~/lib/qr'

const props = defineProps<{ text: string }>()
const grid = computed(() => qrCode(props.text))
const path = computed(() => grid.value?.map((row, y) => row.map((dark, x) => dark ? `M${x + 4} ${y + 4}h1v1h-1z` : '').join('')).join(''))
</script>

<template>
  <svg v-if="grid" role="img" :aria-label="`QR code for ${text}`" :viewBox="`0 0 ${grid.length + 8} ${grid.length + 8}`" shape-rendering="crispEdges">
    <rect width="100%" height="100%" fill="#ffffff" />
    <path :d="path" fill="#000000" />
  </svg>
</template>
