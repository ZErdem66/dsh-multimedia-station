/** Single offline ACE Music request. The caller validates request options against the active spec. */
export function musicBody(
  model: string,
  text: string,
  options: Record<string, unknown>,
): Record<string, unknown> {
  if (!model.trim()) throw new Error('Missing server model ID')
  if (!text.trim()) throw new Error('Missing music description')
  const { lyrics = '', stop_after } = options
  if (typeof lyrics !== 'string') throw new Error('Expected lyrics as text')
  if (stop_after === 'semantic') throw new Error('Music generation requires audio output')
  // Explicitly clear any server-side lyrics preset when requesting an instrumental track.
  return { model, request: { text, options: { ...options, lyrics } } }
}
