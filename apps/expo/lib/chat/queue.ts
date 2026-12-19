/** Messages written while an answer is still running are sent as one message afterwards. Pure. */
export function mergeQueued<I>(
  first: { text: string; images: I[] } | null,
  next: { text: string; images: I[] },
): { text: string; images: I[] } {
  if (!first) return next;
  return {
    text: [first.text, next.text].filter(Boolean).join('\n'),
    images: [...first.images, ...next.images],
  };
}
