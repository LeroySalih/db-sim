// Dev tool, not part of the test suite: searches for lesson HTML that makes sanitizeLessonHtml slow.
//   node scripts/sanitize-search.ts [seconds=60] [seed=1]
// Method: random-restart hill climbing over a short "unit" of tokens (formatting elements, headings,
// blocks, implied-end-tag elements, tables, select/option, ruby, <br>/</br>, </p>, text, entities),
// repeated to fill the tag and length limits (repetition is what makes parsers slow). Each candidate
// is timed end to end; the slowest are timed again (median of 3). Prints the worst ACCEPTED input and
// the worst REFUSED input (inputs refused by the pre-parse scan take ~0 ms and are not interesting).
import { JSDOM } from 'jsdom'
import { SANITIZE_LIMITS, sanitizeLessonHtml } from '../src/content/sanitize.ts'

const seconds = Number(process.argv[2] ?? 60)
let seed = Number(process.argv[3] ?? 1)
const rand = () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]

const window = new JSDOM('').window as unknown as Window & typeof globalThis
const VOCAB = [
  '<b>', '</b>', '<i>', '</i>', '<em>', '</em>', '<strong>', '</strong>', '<a href="https://e.example">', '</a>', '<nobr>', '</nobr>',
  '<u>', '</u>', '<code>', '</code>', '<s>', '<font>', '<small>', '<tt>',
  '<h2>', '</h2>', '<h3>', '</h3>', '<div>', '</div>', '<p>', '</p>', '<span>', '</span>', '<blockquote>', '<pre>',
  '<li>', '</li>', '<ul>', '</ul>', '<ol>', '<dl>', '<dd>', '<dt>', '</dd>',
  '<table>', '</table>', '<tbody>', '<tr>', '</tr>', '<td>', '</td>', '<th>', '<caption>', '<colgroup>', '<col>',
  '<select>', '<option>', '</select>', '<ruby>', '<rt>', '<rp>', '<marquee>', '<object>', '<applet>', '<button>', '<form>',
  '<br>', '</br>', '<hr>', '<img src="lesson-assets/a.png">', '<svg>', '<math>', '<noscript>', '<template>', '<textarea>',
  '<img src="x">', '<img src="lesson-assets/a.png" onerror="x">', '<p onclick="a">', '<a href="javascript:x">', '<p class="dialog-backdrop">',
  '<div class="lesson-a lesson-b">', '<!-- c -->', '<p title="' + 'z'.repeat(60) + '">', '<p is="x-y">', '<frameset>', '<h1>', '<center>',
  'x', 'text ', '&amp;', '&lt;', 'y'.repeat(40), ' ',
]
const tagCount = (s: string) => (s.match(/<[a-zA-Z/!?]/g) ?? []).length

/** The unit repeated to fill the limits (optionally to a fraction of them). */
function fill(unit: string[], fraction: number): string {
  const u = unit.join('')
  const perUnit = Math.max(1, tagCount(u))
  const reps = Math.max(1, Math.min(Math.floor((SANITIZE_LIMITS.maxTags * fraction) / perUnit), Math.floor((SANITIZE_LIMITS.maxChars * fraction) / Math.max(1, u.length))))
  return u.repeat(reps)
}
// jsdom keeps WeakRef targets alive until the current job ends, so a long synchronous loop grows the
// heap (and slows down) without bound: yield to the event loop before every measurement.
const tick = () => new Promise<void>(r => setImmediate(r))
async function time(html: string): Promise<{ ms: number; error?: string }> {
  await tick()
  const t0 = performance.now()
  const r = sanitizeLessonHtml(html, { window })
  return { ms: performance.now() - t0, error: r.error }
}
async function median3(html: string): Promise<{ ms: number; error?: string }> {
  const runs = [await time(html), await time(html), await time(html)].sort((a, b) => a.ms - b.ms)
  return runs[1]
}
function mutate(unit: string[]): string[] {
  const u = [...unit]
  const r = rand()
  if (r < 0.4 && u.length > 1) u[Math.floor(rand() * u.length)] = pick(VOCAB)
  else if (r < 0.7 && u.length < 12) u.splice(Math.floor(rand() * (u.length + 1)), 0, pick(VOCAB))
  else if (u.length > 1) u.splice(Math.floor(rand() * u.length), 1)
  else u.push(pick(VOCAB))
  return u
}

interface Found { ms: number; error?: string; unit: string[]; fraction: number; length: number; tags: number }
const worstAccepted: Found[] = []
const worstRefused: Found[] = []
const keep = (list: Found[], f: Found) => { list.push(f); list.sort((a, b) => b.ms - a.ms); list.length = Math.min(list.length, 8) }

const end = performance.now() + seconds * 1000
let evaluated = 0
while (performance.now() < end) {
  let unit = Array.from({ length: 1 + Math.floor(rand() * 6) }, () => pick(VOCAB))
  const fraction = pick([1, 1, 0.98, 0.9, 0.75])
  let best = (await time(fill(unit, fraction))).ms
  for (let step = 0; step < 40 && performance.now() < end; step++) {
    const next = mutate(unit)
    const html = fill(next, fraction)
    const r = await time(html)
    evaluated++
    const f: Found = { ...r, unit: next, fraction, length: html.length, tags: tagCount(html) }
    if (r.ms > 20) keep(r.error ? worstRefused : worstAccepted, f)
    if (r.ms >= best) { unit = next; best = r.ms }
  }
}
async function confirm(list: Found[]): Promise<Found[]> {
  const out: Found[] = []
  for (const f of list) out.push({ ...f, ...(await median3(fill(f.unit, f.fraction))) })
  return out.sort((a, b) => b.ms - a.ms)
}
const show = (title: string, list: Found[]) => {
  console.log(`\n${title}`)
  console.log('| ms (median of 3) | unit (repeated) | fraction | chars | tags | result |')
  console.log('|---|---|---|---|---|---|')
  for (const f of list) console.log(`| ${f.ms.toFixed(0)} | \`${f.unit.join('').replace(/\|/g, '\\|')}\` | ${f.fraction} | ${f.length} | ${f.tags} | ${f.error ?? 'accepted'} |`)
}
// Known shapes from the reviews, timed the same way.
const fmt = (n: number) => Array.from({ length: n }, (_, i) => `<b class="lesson-f${i}">`).join('')
const KNOWN: [string, string][] = [
  ['<div><dd><div><h2><li><h2></i><i> × 373', '<div><dd><div><h2><li><h2></i><i>'.repeat(373)],
  ['<h2></nobr><nobr><rt> × 747', '<h2></nobr><nobr><rt>'.repeat(747)],
  ['<br><h2>x</em><em> × 747', '<br><h2>x</em><em>'.repeat(747)],
  ['<h2><li><dd><div><div></i><i> × 427', '<h2><li><dd><div><div></i><i>'.repeat(427)],
  ['<li><div><h2><div><dd></i><i> × 427', '<li><div><h2><div><dd></i><i>'.repeat(427)],
  ['<noscript> + 15,000 <div>', '<noscript>' + '<div>'.repeat(15000)],
  ['<svg><title> + 3,000 <div>', '<svg><title>' + '<div>'.repeat(3000)],
  ['<div></span> × 2,499', '<div></span>'.repeat(2499)],
  ['</p> × 1,000 (output 2,000 tags)', '</p>'.repeat(1000)],
  ['</br> × 1,500', '</br>'.repeat(1500)],
  ['<br>x × 750', '<br>x'.repeat(750)],
  ['<br>&amp; × 750', '<br>&amp;'.repeat(750)],
  ['<p>a</p> × 750', '<p>a</p>'.repeat(750)],
  ['100 KB text with 1,490 <br>', ('y'.repeat(64) + '<br>').repeat(1490).slice(0, 102400)],
  ['<hr>x × 200', '<hr>x'.repeat(200)],
  ['<!-- c --> × 200', '<!-- c -->'.repeat(200)],
  ['<img src="x"> × 100', '<img src="x">'.repeat(100)],
  ['<p> + 30 formatting + </p> + <p>x</p> × 100', '<p>' + fmt(30) + '</p>' + '<p>x</p>'.repeat(100)],
  ['20 nested tables', '<table><tr><td>'.repeat(20) + 'x'],
  ['26 nested tables (refused after parsing)', '<table><tr><td>'.repeat(26) + 'x'],
  ['<textarea> + "< " × 51,000 (refused: output > 200 KB)', '<textarea>' + '< '.repeat(51000)],
  ['<textarea> + "< " × 40,000', '<textarea>' + '< '.repeat(40000)],
  ['6 × 20 table', '<table><tbody>' + ('<tr>' + '<td>cell</td>'.repeat(6) + '</tr>').repeat(21) + '</tbody></table>'],
]
console.log('\nKnown shapes (median of 3)')
console.log('| input | chars | ms | result |')
console.log('|---|---|---|---|')
for (const [name, html] of KNOWN) { const r = await median3(html); console.log(`| ${name.replace(/\|/g, '\\|')} | ${html.length} | ${r.ms.toFixed(0)} | ${r.error ?? 'accepted'} |`) }

console.log(`\nlimits ${JSON.stringify(SANITIZE_LIMITS)}; ${evaluated} inputs in ${seconds} s`)
show('Worst accepted', await confirm(worstAccepted))
show('Worst refused', await confirm(worstRefused))
