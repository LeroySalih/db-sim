// A corpus of realistic lesson bodies (iGCSE ICT database revision) used to check that the
// sanitiser's limits never touch the kind of HTML a teacher writes. Every body is already in the
// canonical form the sanitiser outputs, so the expected output is the input itself.

const TOPICS = [
  'Tables and records', 'Field names', 'Data types', 'Primary keys', 'Foreign keys', 'Relationships',
  'Validation rules', 'Validation text', 'Input masks', 'Field sizes', 'Default values', 'Required fields',
  'Indexes', 'Sorting records', 'Select queries', 'Criteria with AND', 'Criteria with OR', 'Wildcards with Like',
  'Ranges with Between', 'Parameter queries', 'Calculated fields', 'Totals queries', 'Count and Sum',
  'Forms', 'Form controls', 'Combo boxes', 'Reports', 'Grouping in reports', 'Report totals', 'Page setup',
  'Importing data', 'Referential integrity', 'Flat files and relational databases', 'Exam technique',
]

const TYPES = ['Short Text', 'Number', 'Currency', 'Date/Time', 'Yes/No', 'AutoNumber']
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function table(cols: number, rows: number, seed: number): string {
  const head = Array.from({ length: cols }, (_, c) => `<th>Column ${c + 1}</th>`).join('')
  const body = Array.from({ length: rows }, (_, r) =>
    '<tr>' + Array.from({ length: cols }, (_, c) => `<td>${c === 0 ? `Book${r + 1}` : c === 1 ? TYPES[(r + seed) % TYPES.length] : `${(r * 7 + c * 3 + seed) % 100}`}</td>`).join('') + '</tr>').join('')
  return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`
}

function lesson(topic: string, i: number): string {
  const slug = topic.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  const parts: string[] = []
  parts.push(`<h2>${topic}</h2>`)
  parts.push(`<p>In this lesson you will practise <strong>${topic.toLowerCase()}</strong> using the school library database. ` +
    `Read each step carefully, then try the exercise on the right. Remember to <em>save</em> your work before you press <span class="lesson-key">Check</span>.</p>`)
  if (i % 2 === 0) parts.push(`<p><img src="lesson-assets/${(0x1a2b3c4d + i).toString(16)}-${slug}.png" alt="${topic} in Design View" width="480" height="270"></p>`)
  parts.push('<h3>Steps</h3>')
  parts.push('<ol>' + Array.from({ length: 4 + (i % 5) }, (_, s) => `<li>Step ${s + 1}: open <code>tbl${['Books', 'Members', 'Loans'][s % 3]}</code> and look at the <u>${TYPES[(s + i) % TYPES.length]}</u> fields.</li>`).join('') + '</ol>')
  if (i % 3 === 0) parts.push(`<pre><code>${esc(`SELECT Title, Price\nFROM tblBooks\nWHERE Price > ${10 + i} AND Genre = "Sci-Fi"\nORDER BY Price DESC;`)}</code></pre>`)
  if (i % 4 === 1) parts.push('<ul>' + Array.from({ length: 3 }, (_, k) => `<li>Point ${k + 1}<ul><li>Detail a</li><li>Detail b</li></ul></li>`).join('') + '</ul>')
  if (i % 5 === 2) parts.push(table(6, 20, i))
  else if (i % 2 === 1) parts.push(table(3, 4 + (i % 6), i))
  parts.push(`<blockquote>Exam tip: questions about ${topic.toLowerCase()} often ask you to <strong>explain</strong>, not just name.</blockquote>`)
  parts.push(`<div class="lesson-tip"><p>Need help? See the <a href="https://example.com/igcse/${slug}" rel="noopener noreferrer" target="_blank">revision notes</a> or email <a href="mailto:teacher@example.com" rel="noopener noreferrer">your teacher</a>.</p></div>`)
  if (i % 7 === 3) parts.push('<p>Small diagram: <img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==" alt="dot"></p>')
  if (i % 6 === 5) parts.push(('<p>' + 'A database stores data in tables made of records and fields; each record describes one thing. '.repeat(6) + '</p>').repeat(8))
  parts.push('<h4>Check your understanding</h4><p>Answer these: <br>1. What is a field?<br>2. Why does a table need a key?<br>3. What does &amp; mean in a query?</p>')
  return parts.join('')
}

export const REALISTIC_LESSONS: { name: string; html: string }[] = TOPICS.map((t, i) => ({ name: t, html: lesson(t, i) }))

// Extras: content teachers and LLMs paste in (Word, Google Docs, legacy tags, embeds). These are not
// expected to come out unchanged; the tests check they are accepted, safe and stable, and the
// Task 1 report lists how the output differs from the b3bd2dd sanitiser.
const PNG_30K = 'data:image/png;base64,' + 'iVBORw0KGgo' + 'A'.repeat(30_000 - 33)
const t620 = (k: number) => table(6, 20, k)
const wordPara = (k: number) => `<p class="MsoNormal" style="margin-bottom:0cm;line-height:normal"><span style="font-size:12.0pt;font-family:&quot;Arial&quot;,sans-serif">Paragraph ${k}: a record is one row of a table.<o:p></o:p></span></p>`
const wordListItem = (k: number) => `<p class="MsoListParagraphCxSpMiddle" style="text-indent:-18.0pt;mso-list:l0 level1 lfo1"><![if !supportLists]><span style="font-family:Symbol">·<span style="font:7.0pt &quot;Times New Roman&quot;">&nbsp;&nbsp; </span></span><![endif]>Item ${k}: a field holds one piece of data<o:p></o:p></p>`
const steps = (n: number) => '<h2>Step-by-step</h2><ol>' + Array.from({ length: n }, (_, k) => `<li><p>Step ${k + 1}: click <strong>Create</strong>, then <em>Table Design</em>.</p><p>Type <code>Field${k}</code> and press <u>Enter</u>.</p></li>`).join('') + '</ol>'

export const REALISTIC_EXTRAS: { name: string; html: string }[] = [
  { name: '20-image lesson', html: Array.from({ length: 20 }, (_, k) => `<h3>Screen ${k + 1}</h3><p><img src="lesson-assets/${(0x10000000 + k).toString(16)}-screen-${k}.png" alt="Screen ${k + 1}" width="640" height="360"></p><p>Look at the highlighted field.</p>`).join('') },
  { name: 'Word paste with <o:p>', html: '<div class="WordSection1">' + Array.from({ length: 40 }, (_, k) => wordPara(k)).join('') + '</div>' },
  { name: 'Word list paste (100 items with <![if]> and <o:p>)', html: Array.from({ length: 100 }, (_, k) => wordListItem(k)).join('') },
  { name: 'Google Docs paste', html: '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1234abcd"><p dir="ltr" style="line-height:1.38;margin-top:0pt"><span style="font-size:11pt;font-family:Arial">Primary keys identify each record.</span></p><ul style="margin-top:0;margin-bottom:0"><li dir="ltr" style="list-style-type:disc"><p dir="ltr" role="presentation"><span style="font-size:11pt">Unique</span></p></li><li dir="ltr"><p dir="ltr" role="presentation"><span style="font-size:11pt">Never empty</span></p></li></ul><br></b>' },
  { name: 'three 6 × 20 tables', html: '<h2>Three tables</h2>' + t620(1) + t620(2) + t620(3) },
  { name: 'six 6 × 20 tables (about 1,700 tags)', html: '<h2>Six tables</h2>' + [1, 2, 3, 4, 5, 6].map(t620).join('') },
  { name: 'code blocks', html: Array.from({ length: 12 }, (_, k) => `<p>Query ${k}:</p><pre><code>SELECT * FROM tblBooks WHERE Price &lt; ${k} AND Title &lt;&gt; "";</code></pre>`).join('') },
  { name: 'inline svg diagram', html: '<p>Entity diagram:</p><svg width="200" height="80" viewBox="0 0 200 80"><rect x="5" y="5" width="80" height="40" fill="#eee"></rect><text x="10" y="30">tblBooks</text><line x1="85" y1="25" x2="120" y2="25" stroke="black"></line><rect x="120" y="5" width="75" height="40"></rect><text x="125" y="30">tblLoans</text></svg><p>One book has many loans.</p>' },
  { name: '30 KB data: image', html: `<p>Diagram:</p><p><img src="${PNG_30K}" alt="diagram"></p>` },
  { name: 'article/section/main wrappers', html: '<article><header><h1>Queries</h1></header><main><section><h2>Criteria</h2><p>Use <b>AND</b> and <i>OR</i>.</p></section><section><h2>Sorting</h2><p>Ascending or descending.</p></section></main><footer><p>End of lesson</p></footer></article>' },
  { name: '101 paragraphs with <b> and <i>', html: Array.from({ length: 101 }, (_, k) => `<p>Term ${k}: <b>field</b> means a <i>column</i> of the table.</p>`).join('') },
  { name: 'headings h1, h5, h6', html: '<h1>Unit 4</h1><h5>Note</h5><p>Small print.</p><h6>Smaller</h6><p>Smaller print.</p>' },
  { name: 'legacy <font> and <center>', html: '<center><font size="5" color="navy">Databases</font></center><p><font face="Arial">Revision notes.</font></p>' },
  { name: 'glossary with <dl>', html: '<dl>' + Array.from({ length: 30 }, (_, k) => `<dt>Word ${k}</dt><dd>Meaning of word ${k}.</dd>`).join('') + '</dl>' },
  { name: 'figure and figcaption', html: '<figure><img src="lesson-assets/0a1b2c3d-relationships.png" alt="Relationships window"><figcaption>The Relationships window.</figcaption></figure>' },
  { name: 'nested lists four deep', html: '<ul><li>One<ul><li>Two<ul><li>Three<ul><li>Four</li></ul></li></ul></li></ul></li></ul>' },
  { name: 'table with caption, colgroup and tfoot', html: '<table><caption>Books</caption><colgroup><col><col></colgroup><thead><tr><th>Title</th><th>Price</th></tr></thead><tbody><tr><td>A</td><td>£5</td></tr></tbody><tfoot><tr><td>Total</td><td>£5</td></tr></tfoot></table>' },
  { name: 'details and summary', html: '<details><summary>Show the answer</summary><p>The primary key is BookID.</p></details>' },
  { name: 'video iframe embed', html: '<p>Watch:</p><iframe width="560" height="315" src="https://www.youtube.com/embed/abc" allowfullscreen></iframe><p>Then try the task.</p>' },
  { name: 'step-by-step lesson (about 1,700 tags)', html: steps(85) },
  { name: 'inline styles everywhere', html: Array.from({ length: 20 }, (_, k) => `<p style="color:#333;font-size:14px"><span style="font-weight:bold">Point ${k}</span> <a href="https://example.com/${k}" style="color:blue">more</a></p>`).join('') },
  { name: 'comments and self-closing <br/>', html: '<!-- lesson start --><p>Line one<br/>Line two<br />Line three</p><!-- lesson end -->' },
  // Round 6: valueless attributes (the last one right before '>') and unquoted values, as real pastes have them.
  { name: 'Excel paste (x:num, unquoted classes)', html: '<table border=0 cellpadding=0 cellspacing=0 width=256>' + Array.from({ length: 60 }, (_, r) => `<tr height=20><td height=20 class=xl65 width=64 x:num>${r}</td><td class=xl66 x:str>Book ${r}</td><td class=xl65 align=right x:num="4.5">4.50</td><td nowrap>Fiction</td></tr>`).join('') + '</table>' },
  { name: 'checkbox steps (checked)', html: Array.from({ length: 30 }, (_, k) => `<p><input type=checkbox checked> step ${k}: ` + 'open the table and check the field type before you save it '.repeat(2) + '</p>').join('') },
  { name: 'nowrap cells then a long paragraph', html: '<table><tbody><tr><td nowrap>A</td><td nowrap>B</td></tr></tbody></table><p>' + 'word '.repeat(150) + '</p>' },
  { name: 'download link', html: '<p><a href="https://example.com/library.accdb" download>Download the database</a> and open it. ' + 'Then follow the steps below carefully. '.repeat(20) + '</p>' },
  // Round 7: content that switches the tokenizer (a Word <style> block, an svg diagram) next to long text,
  // data-*/aria-* attributes, an 80-row table, and text full of &lt; between tags.
  { name: 'Word paste with a <style> block and an 80-row table', html: '<style><!-- p.MsoNormal { margin:0cm; font-size:11.0pt; } td { border: 1px solid; } --></style><p class=MsoNormal>Books list</p><table class=MsoTableGrid border=1 cellspacing=0 cellpadding=0 style="border-collapse:collapse">' + Array.from({ length: 80 }, (_, r) => `<tr><td width=200 valign=top style="width:150pt"><p class=MsoNormal>Book ${r}<o:p></o:p></p></td><td nowrap><p class=MsoNormal>${r % 7}</p></td></tr>`).join('') + '</table><p>' + 'The table shows the books. '.repeat(40) + '</p>' },
  { name: 'data-* and aria-* attributes', html: Array.from({ length: 20 }, (_, k) => `<p data-step="${k}" aria-label="Step ${k}" data-x="a=b"><span aria-hidden="true" data-y>${k}.</span> Do step ${k}.</p>`).join('') },
  { name: 'text full of &lt; between tags', html: '<h2>Comparisons</h2>' + Array.from({ length: 30 }, (_, k) => `<p>If Price &lt; ${k} and Stock &lt;= ${k + 1} then ` + 'the record is shown in the query result and counted in the total. '.repeat(3) + `<strong>x &lt; y</strong></p>`).join('') },
  { name: 'svg diagram then a long paragraph with a data: image', html: '<svg width="100" height="40"><rect width="50" height="20"></rect><text x="5" y="15">tblBooks</text></svg><p><img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==" alt="dot"> ' + 'This diagram shows one table and its fields. '.repeat(30) + '</p>' },
  { name: 'details open', html: '<details open><summary>Answer</summary><p>' + 'The primary key is BookID because it is unique. '.repeat(20) + '</p></details>' },
]
