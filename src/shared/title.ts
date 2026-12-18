/** Decode literal escaped references without parsing website text as markup. */
export function pageTitle(text: string) {
  const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", bull: "•", middot: "·", commat: "@" };
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (raw, key: string) => {
    if (!key.startsWith("#")) return named[key] ?? raw;
    const point = Number(key.slice(1).replace(/^x/i, "0x"));
    return point > 0 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff) ? String.fromCodePoint(point) : raw;
  });
}
