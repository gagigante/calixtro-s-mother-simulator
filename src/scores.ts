export type Entry = { id: number; name: string; score: number; distance: number }

async function call<T>(init?: RequestInit): Promise<T> {
  const response = await fetch('/api/scores', { ...init, signal: AbortSignal.timeout(8000) })
  // Without the Worker, the Vite dev server answers with the page itself.
  if (!response.headers.get('Content-Type')?.includes('json')) throw new Error('offline')
  const data = await response.json()
  if (!response.ok) throw new Error(data.error)
  return data
}
export const topScores = () => call<Entry[]>()
export const sendScore = (result: { name: string; score: number; distance: number; passes: number }) =>
  call<{ id: number; rank: number }>({ method: 'POST', body: JSON.stringify(result) })
