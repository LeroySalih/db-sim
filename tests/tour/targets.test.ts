// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { conditionMet, nameOf, resolveTarget, roleOf, valueMatches, visibleBox } from '../../src/tour/targets'

function page(html: string) {
  document.body.innerHTML = html
}
afterEach(() => {
  document.body.innerHTML = ''
})

describe('roleOf / nameOf', () => {
  it('reads written and implied roles', () => {
    page('<button id="a">Go</button><input id="b"><select id="c"></select><select id="d" multiple></select><div id="e" role="tab">T</div><nav id="f"></nav>')
    const r = (id: string) => roleOf(document.getElementById(id)!)
    expect([r('a'), r('b'), r('c'), r('d'), r('e'), r('f')]).toEqual(['button', 'textbox', 'combobox', 'listbox', 'tab', 'navigation'])
  })

  it('names from aria-label, labelledby, a label, then the text, ignoring case and spacing', () => {
    page(`<button id="a" aria-label="  Close   Box ">x</button><span id="s">Table Name</span>
      <input id="b" aria-labelledby="s"><label for="c">Field Size</label><input id="c"><button id="d">  Primary
      Key </button>`)
    const n = (id: string) => nameOf(document.getElementById(id)!)
    expect([n('a'), n('b'), n('c'), n('d')]).toEqual(['close box', 'table name', 'field size', 'primary key'])
  })
})

describe('resolveTarget', () => {
  it('finds by data-tour, by role and name, and by nth', () => {
    page('<div data-tour="x" id="x"></div><button>One</button><button>Two</button><button>Two</button>')
    expect(resolveTarget({ tour: 'x' })?.id).toBe('x')
    expect(resolveTarget({ role: 'button', name: 'one' })?.textContent).toBe('One')
    expect(resolveTarget({ role: 'button', name: 'Two', nth: 1 })).toBe(document.querySelectorAll('button')[2])
    expect(resolveTarget({ role: 'button', name: 'Two', nth: 2 })).toBeNull()
    expect(resolveTarget({ role: 'button', name: 'Nothing' })).toBeNull()
  })

  it('matches names exactly by default, or by prefix or contains', () => {
    page('<div role="grid" aria-label="Fields of tblLoans"></div>')
    expect(resolveTarget({ role: 'grid', name: 'Fields of' })).toBeNull()
    expect(resolveTarget({ role: 'grid', name: 'Fields of', match: 'prefix' })).not.toBeNull()
    expect(resolveTarget({ role: 'grid', name: 'tblLoans', match: 'contains' })).not.toBeNull()
  })

  it('searches only within another target', () => {
    page('<section aria-label="A"><button>Go</button></section><section aria-label="B"><button id="b">Go</button></section>')
    expect(resolveTarget({ role: 'button', name: 'Go', within: { role: 'region', name: 'B' } })?.id).toBe('b')
    expect(resolveTarget({ role: 'button', name: 'Go', within: { role: 'region', name: 'C' } })).toBeNull()
  })

  it('ignores elements in a hidden document tab (hidden but still mounted) and in inert parts', () => {
    page(`<div role="tabpanel" hidden><button>Save</button></div>
      <div role="tabpanel"><button id="live">Save</button></div>
      <div inert><button>Save</button></div>
      <div style="display:none"><button>Save</button></div>`)
    expect(resolveTarget({ role: 'button', name: 'Save' })?.id).toBe('live')
    expect(resolveTarget({ role: 'button', name: 'Save', nth: 1 })).toBeNull()
  })

  it('finds nothing once the only match is hidden', () => {
    page('<div hidden><button>Save</button></div>')
    expect(resolveTarget({ role: 'button', name: 'Save' })).toBeNull()
  })

  it('is not fooled by a quote in the value', () => {
    page('<div data-tour="a&quot;b"></div>')
    expect(resolveTarget({ tour: 'a"b' })).not.toBeNull()
  })
})

describe('conditions', () => {
  const btn = { role: 'button', name: 'Go' }
  it('visible, hidden and enabled', () => {
    page('<button disabled>Go</button>')
    expect(conditionMet({ target: btn, is: 'visible' })).toBe(true)
    expect(conditionMet({ target: btn, is: 'hidden' })).toBe(false)
    expect(conditionMet({ target: btn, is: 'enabled' })).toBe(false)
    page('')
    expect(conditionMet({ target: btn, is: 'hidden' })).toBe(true)
    expect(conditionMet({ target: btn, is: 'visible' })).toBe(false)
  })

  it('selected, pressed, checked and unchecked', () => {
    page('<div role="tab" aria-selected="true">Create</div><button aria-pressed="true">Key</button><input type="checkbox" aria-label="Show" checked>')
    expect(conditionMet({ target: { role: 'tab', name: 'Create' }, is: 'selected' })).toBe(true)
    expect(conditionMet({ target: { role: 'button', name: 'Key' }, is: 'pressed' })).toBe(true)
    expect(conditionMet({ target: { role: 'checkbox', name: 'Show' }, is: 'checked' })).toBe(true)
    expect(conditionMet({ target: { role: 'checkbox', name: 'Show' }, is: 'unchecked' })).toBe(false)
  })

  it('a value: text of a box, or the chosen option of a list', () => {
    page('<input aria-label="Name" value=" TblAuthors "><select aria-label="Type"><option value="x">Short Text</option><option value="y" selected>AutoNumber</option></select>')
    expect(conditionMet({ target: { role: 'textbox', name: 'Name' }, is: { value: 'tblauthors' } })).toBe(true)
    expect(conditionMet({ target: { role: 'combobox', name: 'Type' }, is: { value: 'AutoNumber' } })).toBe(true)
    expect(conditionMet({ target: { role: 'combobox', name: 'Type' }, is: { value: 'Short Text' } })).toBe(false)
  })

  it('an empty wanted value is never met by a condition', () => {
    page('<input aria-label="Name" value="">')
    expect(conditionMet({ target: { role: 'textbox', name: 'Name' }, is: { value: '' } })).toBe(false)
  })

  it('valueMatches: any text when none is wanted', () => {
    expect(valueMatches('  ', undefined)).toBe(false)
    expect(valueMatches('a', undefined)).toBe(true)
    expect(valueMatches(' A  b ', 'a b')).toBe(true)
  })
})

describe('visibleBox', () => {
  const rect = (left: number, top: number, width: number, height: number) => () =>
    ({ left, top, width, height, right: left + width, bottom: top + height }) as DOMRect

  it('is cut down to what a scrolling or clipping ancestor shows', () => {
    page('<div id="pane" style="overflow: auto"><button id="bar">Detail</button></div>')
    const bar = document.getElementById('bar')!
    document.getElementById('pane')!.getBoundingClientRect = rect(100, 50, 300, 200)
    bar.getBoundingClientRect = rect(100, 60, 900, 20)
    expect(visibleBox(bar)).toEqual({ left: 100, top: 60, width: 300, height: 20 })
  })

  it('is the whole box when nothing clips it', () => {
    page('<div><button id="b">x</button></div>')
    const b = document.getElementById('b')!
    b.getBoundingClientRect = rect(1, 2, 3, 4)
    expect(visibleBox(b)).toEqual({ left: 1, top: 2, width: 3, height: 4 })
  })
})
