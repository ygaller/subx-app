const NUMBERS = /\d+(?:[:.,]\d+)?(?:\s?[×x]\s?\d+(?:[:.]\d+)?)?(?:\s?(?:km|m|min|sec)\b)?/g;

/** Splits text so paces, repeats and distances can be isolated and keep their order inside Hebrew. */
export function splitNumbers(text: string): { text: string; number: boolean }[] {
  const parts: { text: string; number: boolean }[] = [];
  let end = 0;
  for (const m of text.matchAll(NUMBERS)) {
    if (m.index > end) parts.push({ text: text.slice(end, m.index), number: false });
    parts.push({ text: m[0], number: true });
    end = m.index + m[0].length;
  }
  if (end < text.length) parts.push({ text: text.slice(end), number: false });
  return parts;
}
