export function marketHue(s: string) {
  if (s === 'santa') return 161
  if (s === 'TRUMP') return 217
  return Array.from(s).reduce((h, c) => (h * 37 + c.charCodeAt(0)) % 360, 139)
}
