<script setup lang="ts">
import type { Network } from '~/components/sharing-panel.vue'

// The organiser's switch for letting people register themselves, and the way there for their phones.
defineProps<{ on: boolean }>()
const { info } = useFeed()
const { letPilots } = useTrainingControl()
const { busy, run } = useCommand()
const showing = ref(false)
const { data: network, error } = useResource<Network>(() => showing.value ? 'network' : null, 5000)
const addresses = computed(() => network.value?.shared ? network.value.addresses.map(address => `${address}training`) : [])
const bare = (address: string): string => address.replace(/^http:\/\//, '')
</script>

<template>
  <div>
    <USwitch
      :model-value="on" :disabled="busy" size="xl" label="Pilots register themselves" description="They add themselves and their details, and take a free channel. No sign-in."
      :ui="{ wrapper: 'text-[length:1em]', label: 'text-[length:1em] leading-tight font-semibold', description: 'text-[length:0.9em] leading-tight text-toned' }" @update:model-value="run(() => letPilots($event))"
    />
    <UButton v-if="on" size="md" color="neutral" variant="subtle" class="mt-[0.3em]" @click="showing = true">
      Show the code for phones
    </UButton>

    <UModal v-model:open="showing" title="Come and fly" description="Scan this with your phone, pick your name or add yourself, then take a free channel." :ui="{ content: 'max-w-3xl', title: 'text-3xl', description: 'text-xl text-toned' }">
      <template #body>
        <p v-if="!network" role="status" class="text-xl text-toned">
          {{ error ?? 'Looking at the network' }}
        </p>
        <div v-else-if="addresses[0]" class="flex flex-wrap items-center justify-center gap-x-8 gap-y-4">
          <QrCode :text="addresses[0]" class="w-full max-w-96 shrink-0" />
          <div class="min-w-0 flex-1 basis-60">
            <p class="text-xl text-toned">
              Or type this in a browser on the same Wi-Fi
            </p>
            <p class="text-3xl font-bold wrap-anywhere">
              {{ bare(addresses[0]) }}
            </p>
            <p v-if="addresses.length > 1" class="mt-3 text-toned">
              If that doesn't open, try {{ addresses.slice(1).map(bare).join(' or ') }}
            </p>
          </div>
        </div>
        <template v-else>
          <p class="text-2xl font-semibold">
            {{ network.shared ? 'This PC isn\'t on a network yet' : 'Phones can\'t open this page yet' }}
          </p>
          <p class="mt-1 text-xl text-toned">
            {{ network.shared ? 'Connect it to the venue\'s Wi-Fi or router.' : info?.signedInVia === 'this-computer' ? 'Share FPVTrackside on the network first.' : 'Share FPVTrackside on its own PC first, under Settings, Sharing.' }}
          </p>
          <UButton v-if="!network.shared" size="xl" to="/settings/sharing" class="mt-4">
            Go to sharing
          </UButton>
        </template>
      </template>
    </UModal>
  </div>
</template>
