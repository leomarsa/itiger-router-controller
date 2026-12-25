/** The values between a pattern's fixed parts, or null when the text isn't of that pattern. */
function valuesIn(text: string, parts: string[]): string[] | null {
  const [first, ...rest] = parts;
  if (!text.startsWith(first!)) return null;
  const values: string[] = [];
  let at = first!.length;
  for (const [i, part] of rest.entries()) {
    const last = i === rest.length - 1;
    const end = last ? text.length - part.length : text.indexOf(part, at);
    if (end < at || (last && !text.endsWith(part))) return null;
    values.push(text.slice(at, end));
    at = end + part.length;
  }
  return values;
}

/**
 * From pairs of [message, translation], a function that translates those
 * messages and leaves any other text as it is. `{0}`, `{1}` stand for values,
 * which are translated too when they are themselves one of the messages. The
 * pattern with the most words of its own wins.
 */
export function translator(messages: ReadonlyArray<readonly [string, string]>): (text: string) => string {
  const exact = new Map(messages);
  const patterns = messages.filter(([from]) => from.includes('{0}'))
    .map(([from, to]) => ({ parts: from.split(/\{\d+\}/), to }))
    .sort((a, b) => b.parts.join('').length - a.parts.join('').length);
  const translate = (text: string): string => {
    const whole = exact.get(text);
    if (whole !== undefined) return whole;
    for (const { parts, to } of patterns) {
      const values = valuesIn(text, parts);
      if (values) return to.replace(/\{(\d+)\}/g, (_m, i: string) => translate(values[Number(i)] ?? ''));
    }
    return text;
  };
  return translate;
}
