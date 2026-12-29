const reported = new Set<string>()

/** Log a fault the first time it happens. At sixty frames a second, repeats would bury everything else. */
export function reportOnce(where: string, error: unknown): void {
  const key = where + ': ' + (error instanceof Error ? error.message : String(error))
  if (reported.has(key)) return
  reported.add(key)
  console.error(`[puck-runner] ${where} failed`, error)
}
