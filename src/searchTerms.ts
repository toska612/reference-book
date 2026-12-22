export const emptyFilter = { q: '', whole: false }
export type Filter = typeof emptyFilter

// Match literal text, including punctuation. JS \b treats many German letters
// as word breaks. Keep digits connected across decimals and VSV codes as well.
function boundary(text: string, start: number, end: number) {
  const left = text.slice(Math.max(0, start - 2), start)
  const right = text.slice(end, end + 2)
  return !(
    /[\p{L}\p{M}\p{N}_]$/u.test(left) ||
    /^[\p{L}\p{M}\p{N}_]/u.test(right) ||
    (/\d/.test(text[start]) && /\d[.,/‐‑–-]$/.test(left)) ||
    (/\d/.test(text[end - 1]) && /^[.,/‐‑–-]\d/.test(right))
  )
}

export function findTerm(text: string, term: string, whole: boolean, from = 0) {
  let at = text.indexOf(term, from)
  if (whole && term) {
    while (at !== -1 && !boundary(text, at, at + term.length)) at = text.indexOf(term, at + 1)
  }
  return at
}

export function contains(text: string, { q, whole }: Filter) {
  return findTerm(text.toLocaleLowerCase('de'), q.trim().toLocaleLowerCase('de'), whole) >= 0
}
