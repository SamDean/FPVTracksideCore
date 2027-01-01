<script setup lang="ts">
const { motion, setMotion } = useMotion()
</script>

<template>
  <USwitch :model-value="motion" label="Motion" size="sm" :ui="{ root: 'items-center', label: 'text-lg text-toned' }" @update:model-value="setMotion" />
</template>
