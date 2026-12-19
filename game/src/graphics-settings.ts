let reduced: boolean | undefined
export function reducedEffects(): boolean {
  if (reduced !== undefined) return reduced
  const system = typeof window !== 'undefined' && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false)
  try {
    const saved = localStorage.getItem('puck-runner-reduced-effects')
    reduced = saved === null ? system : saved === 'true'
  } catch { reduced = system }
  return reduced
}
export function setReducedEffects(value: boolean): void {
  reduced = value
  if (typeof document !== 'undefined') document.documentElement.dataset.reducedEffects = String(value)
  try { localStorage.setItem('puck-runner-reduced-effects', String(value)) } catch { /* Session setting still works. */ }
}
