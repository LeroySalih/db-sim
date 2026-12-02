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
