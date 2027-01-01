<script setup lang="ts">
import type { Question } from '~/components/ask-first.vue'
import { api } from '~/lib/api'

interface Key { id: string, label: string, prefix: string, created: string }
interface User { id: string, name: string, role: string, disabled: boolean, hasPassword: boolean, keys: Key[] }

const ROLES = [
  { value: 'seeder', label: 'Seeder', text: 'plans rounds and line-ups' },
  { value: 'operator', label: 'Operator', text: 'also runs races' },
  { value: 'admin', label: 'Admin', text: 'also changes settings' },
]
const { marks, mark } = useSettings()
const { data: users, error, refresh } = useResource<User[]>('users', 15000)
const question = shallowRef<Question | null>(null)
const open = ref<string | null>(null)
const name = ref('')
const password = ref('')
const role = ref('operator')
const newPassword = ref('')
const keyName = ref('')
/** Shown once. FPVTrackside keeps no copy. */
const key = ref<{ user: string, text: string } | null>(null)

async function change(id: string, work: () => Promise<unknown>, done?: string): Promise<boolean> {
  const went = await mark(`people.${id}`, async () => void await work(), done)
  await refresh()
  return went
}
async function add(): Promise<void> {
  if (!await change('new', () => api.write('POST', 'users', { name: name.value.trim(), role: role.value, password: password.value }), `${name.value.trim()} can sign in now`)) return
  name.value = ''
  password.value = ''
}
const edit = (user: User, body: Partial<User> & { password?: string }): Promise<boolean> => change(user.id, () => api.write('PATCH', `users/${user.id}`, body))
async function setPassword(user: User): Promise<void> {
  if (await edit(user, { password: newPassword.value })) newPassword.value = ''
}
async function makeKey(user: User): Promise<void> {
  await change(user.id, async () => {
    const made = await api.write<{ key: string }>('POST', `users/${user.id}/keys`, { label: keyName.value.trim() || 'Key' })
    key.value = { user: user.id, text: made.key }
  })
  keyName.value = ''
}
function remove(user: User): void {
  question.value = { title: `Remove ${user.name}?`, text: 'They are signed out everywhere and can\'t sign in again. It can\'t be undone.', yes: 'Remove', act: () => change(user.id, () => api.write('DELETE', `users/${user.id}`)) }
}
function toggle(id: string): void {
  open.value = open.value === id ? null : id
  newPassword.value = ''
}
</script>

<template>
  <div class="space-y-6" data-option="people">
    <p v-if="error && !users" class="text-xl text-toned">
      Helpers can't be shown. {{ error }}.
    </p>
    <ul v-if="users?.length" class="space-y-0.5">
      <li v-for="user in users" :key="user.id" class="bg-night-900/60 px-[0.9rem] py-2">
        <div class="flex flex-wrap items-center gap-2">
          <p class="min-w-0 grow truncate text-xl font-semibold" :class="{ 'text-night-300': user.disabled }">
            {{ user.name }}<span v-if="user.disabled" class="font-normal">, can't sign in</span>
          </p>
          <USelect :model-value="user.role" :items="ROLES" :aria-label="`What ${user.name} may do`" size="lg" class="w-32" @update:model-value="edit(user, { role: String($event) })" />
          <UButton size="lg" color="neutral" variant="subtle" :aria-expanded="open === user.id" :aria-label="`More for ${user.name}`" @click="toggle(user.id)">
            {{ open === user.id ? 'Close' : 'More' }}
          </UButton>
        </div>
        <SaveMark :mark="marks[`people.${user.id}`]" />
        <div v-if="open === user.id" class="space-y-3 py-3">
          <form class="flex flex-wrap gap-2" @submit.prevent="setPassword(user)">
            <UInput v-model="newPassword" type="password" autocomplete="new-password" minlength="8" required placeholder="New password" :aria-label="`New password for ${user.name}`" size="lg" />
            <UButton type="submit" size="lg" color="neutral" variant="subtle">
              Change password
            </UButton>
          </form>
          <div class="flex flex-wrap gap-2">
            <UButton size="lg" color="neutral" variant="subtle" @click="edit(user, { disabled: !user.disabled })">
              {{ user.disabled ? 'Let them sign in' : 'Stop them signing in' }}
            </UButton>
            <UButton size="lg" color="neutral" variant="subtle" @click="remove(user)">
              Remove
            </UButton>
          </div>
          <div>
            <p class="text-toned">
              Keys let another program, such as a stream overlay, act as {{ user.name }}.
            </p>
            <ul>
              <li v-for="item in user.keys" :key="item.id" class="flex items-center gap-3 py-1">
                {{ item.label }} <span class="text-toned">{{ item.prefix }}…</span>
                <UButton size="lg" color="neutral" variant="subtle" :aria-label="`Remove the key ${item.label}`" @click="change(user.id, () => api.write('DELETE', `users/${user.id}/keys/${item.id}`))">
                  Remove
                </UButton>
              </li>
            </ul>
            <p v-if="key?.user === user.id" role="status" class="my-2 border-l-4 border-coral-500 bg-night-800 px-3 py-2">
              Copy this key now. It isn't shown again.
              <b class="block wrap-anywhere select-all">{{ key.text }}</b>
            </p>
            <form class="flex flex-wrap gap-2" @submit.prevent="makeKey(user)">
              <UInput v-model="keyName" placeholder="What it's for" :aria-label="`What the key for ${user.name} is for`" size="lg" />
              <UButton type="submit" size="lg" color="neutral" variant="subtle">
                Make a key
              </UButton>
            </form>
          </div>
        </div>
      </li>
    </ul>
    <p v-else-if="users" class="text-xl text-toned">
      No helpers yet, so only the FPVTrackside PC can run races.
    </p>

    <form v-if="users" class="space-y-3" @submit.prevent="add">
      <h3 class="text-xl font-semibold">
        Add a helper
      </h3>
      <div class="flex flex-wrap gap-2">
        <UInput v-model="name" required autocomplete="off" placeholder="Name" aria-label="Name" size="xl" class="w-44" />
        <UInput v-model="password" required type="password" minlength="8" autocomplete="new-password" placeholder="Password, 8 or more" aria-label="Password, at least 8 characters" size="xl" class="w-56" />
        <USelect v-model="role" :items="ROLES" aria-label="What they may do" size="xl" class="w-36" />
        <UButton type="submit" size="xl">
          Add helper
        </UButton>
      </div>
      <p class="text-toned">
        {{ ROLES.map(({ label, text }) => `${label} ${text}`).join(', ') }}.
      </p>
      <SaveMark :mark="marks['people.new']" />
    </form>
    <AskFirst v-model="question" />
  </div>
</template>
