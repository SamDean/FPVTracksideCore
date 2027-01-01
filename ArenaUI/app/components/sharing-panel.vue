<script setup lang="ts">
import { api } from '~/lib/api'

export interface Network { shared: boolean, asking: boolean, problem: string | null, addresses: string[] }

const data = defineModel<Network | null>({ required: true })
defineProps<{ error: string | null }>()
const { info } = useFeed()
const { marks, mark } = useSettings()
const here = computed(() => info.value?.signedInVia === 'this-computer')
const best = computed(() => data.value?.addresses[0])
const bare = (address: string): string => address.replace(/^http:\/\//, '')

async function share(shared: boolean): Promise<void> {
  await mark('sharing', async () => {
    data.value = await api.write<Network>('PUT', 'network', { shared })
  }, shared ? 'Asked FPVTrackside to share' : 'No longer shared')
}
</script>

<template>
  <div data-option="sharing">
    <p v-if="!data" role="status" class="text-xl text-toned">
      {{ error ? `Sharing can't be changed here. ${error}.` : 'Looking at the network' }}
    </p>
    <template v-else>
      <div v-if="data.asking" role="status" class="border-l-4 border-coral-500 bg-night-800 px-4 py-3">
        <p class="text-2xl font-semibold">
          Windows is asking for permission on the FPVTrackside PC
        </p>
        <p class="text-toned">
          Go to that PC and choose Yes. The question can be hidden behind another window. This page carries on by itself.
        </p>
      </div>
      <div v-else-if="data.shared && best" class="flex flex-wrap items-center gap-x-8 gap-y-4">
        <QrCode :text="best" class="w-56 shrink-0 sm:w-72" />
        <div class="min-w-0 flex-1 basis-72">
          <p class="text-xl text-toned">
            Scan this, or type it in a browser
          </p>
          <p class="address">
            {{ bare(best).split(':')[0] }}<wbr>:{{ bare(best).split(':')[1] }}
          </p>
          <p v-if="data.addresses.length > 1" class="mt-3 text-toned">
            If that doesn't open, try {{ data.addresses.slice(1).map(bare).join(' or ') }}
          </p>
        </div>
      </div>
      <p v-else-if="data.shared" class="text-xl">
        Shared, but this PC isn't on a network yet. Connect it to the venue's Wi-Fi or router.
      </p>
      <p v-else class="text-2xl font-semibold">
        Only the FPVTrackside PC can open these pages
      </p>

      <p v-if="data.problem && !data.asking" role="alert" class="mt-3 text-xl text-coral-400">
        {{ data.problem }}
      </p>
      <ul class="mt-4 list-disc space-y-0.5 pl-5">
        <li>Anyone on the same network can watch.</li>
        <li>
          <NuxtLink to="/settings/people" class="underline underline-offset-4">
            Helpers
          </NuxtLink> who sign in can run races.
        </li>
        <li>Nobody can change anything without signing in, except what pilots set for themselves in training.</li>
      </ul>
      <div class="mt-4 flex flex-wrap items-center gap-3">
        <UButton v-if="here && !data.shared && !data.asking" size="xl" @click="share(true)">
          Share on the network
        </UButton>
        <UButton v-if="here && data.shared" size="xl" color="neutral" variant="subtle" @click="share(false)">
          Stop sharing
        </UButton>
        <p v-if="!here" class="text-toned">
          Sharing can only be switched on or off on the FPVTrackside PC.
        </p>
      </div>
      <SaveMark v-if="marks.sharing?.state !== 'saved' || !data.shared" :mark="marks.sharing" />
    </template>
  </div>
</template>

<style scoped>
.address {
  font-weight: 700;
  font-size: clamp(2.2rem, 5.4vw, 4.6rem);
  line-height: 1;
}
</style>
