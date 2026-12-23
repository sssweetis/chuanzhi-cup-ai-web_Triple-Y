import { beforeEach, vi } from 'vitest'

function memoryStorage() {
  const values = new Map()
  return {
    get length() {
      return values.size
    },
    clear: () => values.clear(),
    getItem: (key) => (values.has(String(key)) ? values.get(String(key)) : null),
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => values.delete(String(key)),
    setItem: (key, value) => values.set(String(key), String(value)),
  }
}

// Node 26 exposes undefined experimental storage globals in Vitest's jsdom
// environment. Provide browser-compatible storage when jsdom cannot initialize it.
for (const storageName of ['localStorage', 'sessionStorage']) {
  if (typeof globalThis[storageName]?.clear === 'function') continue
  const storage = memoryStorage()
  Object.defineProperty(globalThis, storageName, {
    configurable: true,
    value: storage,
  })
  if (typeof window !== 'undefined' && window !== globalThis) {
    Object.defineProperty(window, storageName, {
      configurable: true,
      value: storage,
    })
  }
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  vi.useRealTimers()
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
})
