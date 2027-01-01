export default defineAppConfig({
  ui: {
    colors: { primary: 'coral', neutral: 'night' },
    modal: { slots: { body: 'relative', title: 'text-2xl', description: 'text-lg leading-snug' } },
    toast: { slots: { title: 'text-lg', description: 'text-lg leading-snug' } },
    formField: { slots: { label: 'text-lg', error: 'text-lg' } },
    switch: { slots: { base: 'ring ring-night-400' } },
    button: {
      slots: { base: 'font-semibold' },
      variants: { size: { lg: { base: 'px-3 py-1.5 text-lg' }, xl: { base: 'px-4 py-2 text-xl' } } },
    },
  },
})
