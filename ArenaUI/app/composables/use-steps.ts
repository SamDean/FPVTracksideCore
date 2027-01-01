/** Left and right arrows step through things, unless the keys are wanted elsewhere. */
export function useSteps(step: (by: -1 | 1) => void): void {
  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    if (event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return
    if (event.target instanceof HTMLElement && event.target.closest('input, select, [role=slider], [role=dialog], [role=region]')) return
    event.preventDefault()
    step(event.key === 'ArrowLeft' ? -1 : 1)
  }
  onMounted(() => window.addEventListener('keydown', onKey))
  onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
}
