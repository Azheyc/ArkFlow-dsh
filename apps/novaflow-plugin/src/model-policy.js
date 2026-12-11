// Catalog models and the virtual route share the same context budget so the
// session can check history before automatic model selection runs.
export const MODEL_CAPACITY = Object.freeze({ contextWindow: 512_000, maxTokens: 128_000 })
export const AUTO_DEFAULT_EFFORT = 'high'
