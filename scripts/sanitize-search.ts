// Dev tool, not part of the test suite: searches for lesson HTML that makes sanitizeLessonHtml slow.
//   node scripts/sanitize-search.ts [seconds=90] [seed=1]
// Method: random-restart hill climbing over genomes (prefix × a) + (unit × b) + (suffix × c), where each
// part is 1–6 tokens from a vocabulary of formatting elements, headings, blocks, implied-end-tag
// elements (li dd dt td tr tbody), unusable wrappers (dl center font section article header footer
// nav aside figure small big s strike), tables, select/option, ruby, <br>, </br>, </p>, stray closers,
// script-like elements, comments, images, text of several lengths and entities. b is chosen so the
// whole input fills a fraction of the tag and length limits. Every candidate is timed end to end; the
// slowest are timed again (median of 3). Prints the worst ACCEPTED input, the worst input REFUSED
// AFTER PARSING (> 2 ms; the scan refuses in ~0 ms), and a table of known shapes.
import { JSDOM } from 'jsdom'
import { SANITIZE_LIMITS, sanitizeLessonHtml, type SanitizeStats } from '../src/content/sanitize.ts'

const seconds = Number(process.argv[2] ?? 90)
let seed = Number(process.argv[3] ?? 1)
const rand = () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]

const window = new JSDOM('').window as unknown as Window & typeof globalThis
const names36 = (n: number) => Array.from({ length: n }, (_, i) => `n${i.toString(36)}`).join(' ')
const attrList = (n: number) => Array.from({ length: n }, (_, i) => `a${i}="v"`).join(' ')
const WRAPPERS = ['dl', 'dt', 'dd', 'center', 'font', 'section', 'article', 'header', 'footer', 'nav', 'aside', 'figure', 'small', 'big', 's', 'strike', 'main', 'label', 'o:p']
const VOCAB = [
  ...WRAPPERS.map(w => `<${w}>`), ...WRAPPERS.map(w => `</${w}>`),
  '<b>', '</b>', '<i>', '</i>', '<em>', '</em>', '<strong>', '</strong>', '<a href="https://e.example">', '</a>', '<nobr>', '</nobr>',
  '<u>', '</u>', '<code>', '</code>', '<tt>',
  '<h1>', '<h2>', '</h2>', '<h3>', '</h3>', '<h5>', '<div>', '</div>', '<p>', '</p>', '<span>', '</span>', '<blockquote>', '<pre>',
  '<li>', '</li>', '<ul>', '</ul>', '<ol>',
  '<table>', '</table>', '<tbody>', '<tr>', '</tr>', '<td>', '</td>', '<th>', '<caption>', '<colgroup>', '<col>',
  '<select>', '<option>', '</select>', '<ruby>', '<rt>', '<rp>', '<marquee>', '<object>', '<applet>', '<button>', '<form>',
  '<br>', '</br>', '<hr>', '<img src="lesson-assets/a.png">', '<img src="x">', '<svg>', '<math>', '<noscript>', '<template>', '<textarea>',
  '<script>x</script>', '<style>p{}</style>', '<p onclick="a">', '<p class="dialog-backdrop">', '<!-- c -->', '<![if !x]>', '<p is="x-y">',
  '</x>', '</span>', '</td>', '</li>',
  'x', 'text ', 'word &amp;', '&amp;', '&lt;', 'y'.repeat(40), ' ',
  // Round 5: long runs of spaces/control characters inside links, long attribute lists.
  '<a href="https://e.x/a' + ' '.repeat(20_000) + 'b">', '<a href="https://e.x/a' + '\u0001'.repeat(5_000) + 'b">', '<a href="  https://e.x/' + 'q'.repeat(1990) + '  ">',
  '<p ' + attrList(99) + '>', '<p ' + attrList(150) + '>',
  // Round 6: valueless attributes before '>', a leading '=', fake tags in comments and raw text.
  // Round 7: tokenizer confusers and quoted values containing '>'.
  '<script><!--<script></script><!--</script>', '<svg><p><textarea></svg><style></textarea>', '<svg><![CDATA[ > <!-- ]]>', '<math><mi><textarea></math><style></textarea>',
  'a=">" ', "a='>' ", '-->', '</style>', '</textarea>', '<p a=">" ' + 'abc '.repeat(60),
  '<td nowrap>', '<input type=checkbox checked>', '<td class=xl65 x:num>', '<p ="' + 'abc '.repeat(120) + '">', "<!-- <p a='-->", "<script><p a='</script>", "' x='>'>", '<img src="lesson-assets/a.png" ' + attrList(98) + '>', '<p title="' + '&amp;'.repeat(200) + '">',
]
const tagCount = (s: string) => (s.match(/<[a-zA-Z/!?]/g) ?? []).length

interface Genome { prefix: string[]; a: number; unit: string[]; suffix: string[]; c: number; fraction: number }
function build(g: Genome): string {
  const pre = g.prefix.join('').repeat(g.a)
  const suf = g.suffix.join('').repeat(g.c)
  const u = g.unit.join('')
  const tagBudget = SANITIZE_LIMITS.maxTags * g.fraction - tagCount(pre) - tagCount(suf)
  const charBudget = SANITIZE_LIMITS.maxChars * g.fraction - pre.length - suf.length
  const b = Math.max(1, Math.min(Math.floor(tagBudget / Math.max(1, tagCount(u))), Math.floor(charBudget / Math.max(1, u.length))))
  return pre + u.repeat(b) + suf
}
const tokens = (n: number) => Array.from({ length: n }, () => pick(VOCAB))
const randomGenome = (): Genome => ({
  prefix: tokens(1 + Math.floor(rand() * 3)), a: Math.floor(rand() * 120), unit: tokens(1 + Math.floor(rand() * 4)),
  suffix: tokens(1 + Math.floor(rand() * 2)), c: Math.floor(rand() * 3), fraction: pick([1, 1, 0.98, 0.9, 0.75]),
})
function mutateTokens(xs: string[]): string[] {
  const u = [...xs]
  const r = rand()
  if (r < 0.45 && u.length > 0) u[Math.floor(rand() * u.length)] = pick(VOCAB)
  else if (r < 0.75 && u.length < 6) u.splice(Math.floor(rand() * (u.length + 1)), 0, pick(VOCAB))
  else if (u.length > 1) u.splice(Math.floor(rand() * u.length), 1)
  return u
}
function mutate(g: Genome): Genome {
  const n = { ...g }
  const r = rand()
  if (r < 0.25) n.prefix = mutateTokens(g.prefix)
  else if (r < 0.55) n.unit = mutateTokens(g.unit)
  else if (r < 0.65) n.suffix = mutateTokens(g.suffix)
  else if (r < 0.85) n.a = Math.max(0, Math.min(150, g.a + Math.round((rand() - 0.5) * 40)))
  else if (r < 0.92) n.c = Math.floor(rand() * 4)
  else n.fraction = pick([1, 0.98, 0.9, 0.75])
  return n
}

// jsdom keeps WeakRef targets alive until the current job ends, so a long synchronous loop grows the
// heap (and slows down) without bound: yield to the event loop before every measurement.
const tick = () => new Promise<void>(r => setImmediate(r))
interface Timed { ms: number; error?: string; stats: SanitizeStats }
async function time(html: string): Promise<Timed> {
  await tick()
  const stats: SanitizeStats = { prepassNodes: 0, createdNodes: 0, purifiedElements: 0, passes: 0 }
  const t0 = performance.now()
  const r = sanitizeLessonHtml(html, { window, stats })
  return { ms: performance.now() - t0, error: r.error, stats }
}
async function median3(html: string): Promise<Timed> {
  const runs = [await time(html), await time(html), await time(html)].sort((x, y) => x.ms - y.ms)
  return runs[1]
}

interface Found extends Timed { g: Genome; length: number; tags: number }
const worstAccepted: Found[] = []
const worstRefused: Found[] = []
const keep = (list: Found[], f: Found) => { list.push(f); list.sort((x, y) => y.ms - x.ms); list.length = Math.min(list.length, 8) }

const end = performance.now() + seconds * 1000
let evaluated = 0
while (performance.now() < end) {
  let g = randomGenome()
  let best = (await time(build(g))).ms
  for (let step = 0; step < 50 && performance.now() < end; step++) {
    const next = mutate(g)
    const html = build(next)
    const r = await time(html)
    evaluated++
    const f: Found = { ...r, g: next, length: html.length, tags: tagCount(html) }
    if (!r.error) keep(worstAccepted, f)
    else if (r.ms > 2) keep(worstRefused, f)
    if (r.ms >= best) { g = next; best = r.ms }
  }
}
async function confirm(list: Found[]): Promise<Found[]> {
  const out: Found[] = []
  for (const f of list) out.push({ ...f, ...(await median3(build(f.g))) })
  return out.sort((x, y) => y.ms - x.ms)
}
const esc = (s: string) => s.replace(/\|/g, '\\|')
const show = (title: string, list: Found[]) => {
  console.log(`\n${title}`)
  console.log('| ms (median of 3) | prefix × a + unit × b + suffix × c | chars | tags | DOMPurify elements | created | result |')
  console.log('|---|---|---|---|---|---|---|')
  for (const f of list) {
    const shape = `\`${esc(f.g.prefix.join(''))}\` × ${f.g.a} + \`${esc(f.g.unit.join(''))}\` × b + \`${esc(f.g.suffix.join(''))}\` × ${f.g.c} (fill ${f.g.fraction})`
    console.log(`| ${f.ms.toFixed(0)} | ${shape} | ${f.length} | ${f.tags} | ${f.stats.purifiedElements} | ${f.stats.createdNodes} | ${f.error ?? 'accepted'} |`)
  }
}

// Known shapes from the reviews, timed the same way.
const table620 = '<table><tbody>' + ('<tr>' + '<td>cell</td>'.repeat(6) + '</tr>').repeat(21) + '</tbody></table>'
const KNOWN: [string, string][] = [
  ['<dl> × 99 + <br>x × 1,401 (review 3)', '<dl>'.repeat(99) + '<br>x'.repeat(1401)],
  ['<dl> × 3 + <br>x × 1,496', '<dl>'.repeat(3) + '<br>x'.repeat(1496)],
  ['<dl> × 50 + <br> × 1,450', '<dl>'.repeat(50) + '<br>'.repeat(1450)],
  ['<b> + x</p> × 1,495 (review 3)', '<b>' + 'x</p>'.repeat(1495)],
  ['<b> + word &amp;</p> × 1,495', '<b>' + 'word &amp;</p>'.repeat(1495)],
  ['<div><dd><div><h2><li><h2></i><i> × 373', '<div><dd><div><h2><li><h2></i><i>'.repeat(373)],
  ['<noscript> + 15,000 <div>', '<noscript>' + '<div>'.repeat(15000)],
  ['</br> × 1,500', '</br>'.repeat(1500)],
  ['<br>x × 750', '<br>x'.repeat(750)],
  ['<p>a</p> × 750', '<p>a</p>'.repeat(750)],
  ['<hr>x × 1,500', '<hr>x'.repeat(1500)],
  ['<center>x</center> × 750', '<center>x</center>'.repeat(750)],
  ['<b>x</b> × 750 (renamed)', '<b>x</b>'.repeat(750)],
  ['<script>x</script> × 200', '<script>x</script>'.repeat(200)],
  ['<!-- c --> × 200', '<!-- c -->'.repeat(200)],
  ['<img src="x"> × 100', '<img src="x">'.repeat(100)],
  ['100 KB text with 1,490 <br>', ('y'.repeat(64) + '<br>').repeat(1490).slice(0, 102400)],
  ['<p> + "< " × 51,000 (output > 100 KB)', '<p>' + '< '.repeat(51000)],
  ['26 nested tables', '<table><tr><td>'.repeat(26) + 'x'],
  ['five 6 × 20 tables', table620.repeat(5)],
  ['<a href> with 100,000 spaces inside (review 4, C1)', '<a href="https://e.x/a' + ' '.repeat(100_000) + 'b">x</a>'],
  ['<a href> with 100,000 \\u0001 inside', '<a href="https://e.x/a' + '\u0001'.repeat(100_000) + 'b">x</a>'],
  ['<p> with 14,000 attributes (review 4, I1)', '<p ' + Array.from({ length: 14_000 }, (_, i) => `a${i}`).join(' ') + '>x</p>'],
  ['<p> with 100 attributes × 100', ('<p ' + attrList(100) + '>x</p>').repeat(100)],
  ['<p ="…25,000 names…"> (review 5, leading =)', '<p ="' + 'abc '.repeat(25_000) + '">x</p>'],
  ['comment confuser + 20,000 names (review 5)', "<!-- <p a='--><p " + 'abc '.repeat(20_000) + " x='>'>x</p>"],
  ['script confuser + 14,000 names (review 5)', "<script><p a='</script><p " + 'abc '.repeat(14_000) + " x='>'>x</p>"],
  ['<td nowrap> + 99 words × 60 (review 5)', ('<td nowrap>A</td><p>' + 'word '.repeat(99) + '</p>').repeat(60)],
  ['script-comment confuser + 20,000 names (review 6)', `<script><!--<script></script><!--</script><p ${names36(20_000)}>-->`],
  ['svg/textarea/style confuser + 12,000 names (review 6)', `<svg><p><textarea></svg><style></textarea><p ${names36(12_000)}></style>`],
  ['CDATA confuser + 20,000 names (review 6)', `<svg><![CDATA[ > <!-- ]]><p ${names36(20_000)}>-->`],
  ['<p a=">" …> filled to 100 KB (residual)', '<p ' + Array.from({ length: 9_000 }, (_, i) => `a${i}=">"`).join(' ') + '>x</p>'],
  ['confuser + <p a=">" + 15,000 names (residual)', `<script><!--<script></script><!--</script><p a=">" ${names36(15_000)}>-->`],
  ['stray < before 250 words (hint)', '<p>for (i=0;i<n;i++) total += x; ' + 'word '.repeat(250) + '</p>'],
  ['Word list, 150 items with <![if]>', Array.from({ length: 150 }, (_, k) => `<p class="MsoListParagraph"><![if !supportLists]>·&nbsp;<![endif]>Item ${k}<o:p></o:p></p>`).join('')],
]
console.log('\nKnown shapes (median of 3)')
console.log('| input | chars | ms | DOMPurify elements | created | result |')
console.log('|---|---|---|---|---|---|')
for (const [name, html] of KNOWN) {
  const r = await median3(html)
  console.log(`| ${esc(name)} | ${html.length} | ${r.ms.toFixed(0)} | ${r.stats.purifiedElements} | ${r.stats.createdNodes} | ${r.error ?? 'accepted'} |`)
}
console.log(`\nlimits ${JSON.stringify(SANITIZE_LIMITS)}; ${evaluated} inputs in ${seconds} s (seed ${process.argv[3] ?? 1})`)
show('Worst accepted', await confirm(worstAccepted))
show('Worst refused after parsing', await confirm(worstRefused))
