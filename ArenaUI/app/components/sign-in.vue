<script setup lang="ts">
import { ApiError } from '~/lib/api'

const { connection, info, canControl, signIn, signOut } = useFeed()
const { busy, run } = useCommand()
const open = ref(false)
const name = ref('')
const password = ref('')
const problem = ref<string | null>(null)
const checking = ref(false)
const signedIn = computed(() => info.value?.signedInVia === 'session')

async function submit(): Promise<void> {
  checking.value = true
  problem.value = null
  try {
    await signIn(name.value, password.value)
    open.value = false
    password.value = ''
  }
  catch (error) {
    problem.value = error instanceof ApiError ? error.message : String(error)
  }
  finally {
    checking.value = false
  }
}
</script>

<template>
  <p v-if="connection === 'online' && !info?.raceControlEnabled" class="text-lg text-toned">
    Race control is switched off in FPVTrackside
  </p>
  <UButton v-if="connection === 'online' && signedIn" variant="ghost" color="neutral" size="lg" :disabled="busy" :title="`Signed in as ${info?.signedInAs}`" @click="run(signOut)">
    Sign out
  </UButton>
  <UModal v-else-if="connection === 'online' && info?.raceControlEnabled && !canControl" v-model:open="open" title="Sign in" description="Use the name and password an admin gave you in FPVTrackside. Race control needs the Operator role.">
    <UButton size="lg" color="neutral" variant="subtle">
      Sign in
    </UButton>
    <template #body>
      <form class="space-y-4" @submit.prevent="submit">
        <UFormField label="Name" required>
          <UInput v-model="name" autocomplete="username" autofocus required size="xl" class="w-full" />
        </UFormField>
        <UFormField label="Password" required :error="problem ?? undefined">
          <UInput v-model="password" type="password" autocomplete="current-password" required size="xl" class="w-full" />
        </UFormField>
        <UButton type="submit" size="xl" :loading="checking">
          Sign in
        </UButton>
      </form>
    </template>
  </UModal>
</template>
