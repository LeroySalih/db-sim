// Print Preview of a report (Plan 4 Task 9): the pages buildReport makes, drawn as white A4 boxes
// on a grey desk, with a page navigator, zoom, the report's warnings and printing.
//
// The report shown is the document's draft when there is one (an unsaved design), else the saved
// report. Building follows the shell rules (./../viewHost): nothing is built while the document is
// hidden; it is built when the document is shown and there is no result yet, and again whenever it
// is shown after the workspace (or the definition) changed. A source query with parameter prompts
// asks them once (the Enter Parameter Value box); later rebuilds reuse the answers, and only
// Refresh All asks again. Cancel shows a message instead of pages; a missing source or field, or a
// broken query, shows its message there too (never a blank document).
//
// Every page is in the DOM (one is shown at a time on screen) so print.css can print them all, one
// per sheet. Zoom scales the pages with a CSS transform inside a wrapper sized to the scaled page;
// the placed geometry itself is never changed. Print sets `@page { size: A4 <orientation> }` in a
// <style data-print-page> element (removed when the preview goes) and calls window.print().
// Portrait/Landscape change the saved report through saveReport, or the draft when there is one.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { useApp } from '../../app/store'
import { reportsOf, type ReportDef } from '../../model/types'
import { buildReport, type BuildResult } from '../../reports/build'
import { PAGE_MARGIN, type Orientation } from '../../reports/paginate'
import type { PlacedBand, PlacedControl, RenderedPage } from '../../reports/types'
import { resolveRecordSource } from '../../exprs/recordSource'
import { sameName } from '../../workspace/forms'
import { saveReport } from '../../workspace/reports'
import type { Workspace } from '../../workspace/types'
import { useCommands } from '../commands'
import { useModalHost } from '../ModalHost'
import { ParameterDialog } from '../query/ParameterDialog'
import { uniquePrompts } from '../query/queryRunner'
import type { ViewProps } from '../Shell'
import { useIsActiveDoc, useRibbonGroups, type RibbonGroup } from '../viewHost'
import './preview.css'
import './print.css'

// Drafted wording (see docs/superpowers/plans/ui-wording-for-review.md).
export const PARAMETERS_CANCELLED = "No parameter value was entered, so the report can't be shown. Click Refresh All to enter it."
export const MISSING_REPORT = (name: string) => `The report '${name}' does not exist.`

export type Zoom = 'fit' | 1 | 0.5

/** The CSS that sets the printed sheet: A4 in the report's orientation, no browser margins. */
export const pageRule = (orientation: Orientation) => `@page { size: A4 ${orientation}; margin: 0; }`

interface Built {
  ws: Workspace
  def: ReportDef
  answers: Record<string, string>
  /** The Refresh All count the build was for. */
  refresh: number
  /** null: the pupil cancelled the parameter prompts. */
  result: BuildResult | null
}

const DESK_PADDING = 16

export function ReportPreview({ doc }: ViewProps) {
  const app = useApp()
  const { state, dispatch, run } = app
  const commands = useCommands()
  const { modalOpen } = useModalHost()
  const isActive = useIsActiveDoc(doc.id)
  const name = doc.kind === 'relationships' ? '' : doc.name
  const draft = doc.kind === 'report' ? doc.draft : undefined
  const def: ReportDef | undefined = draft ?? reportsOf(state.ws.model).find((r) => sameName(r.name, name))

  const [built, setBuilt] = useState<Built | null>(null)
  const [refresh, setRefresh] = useState(0)
  const [pageIndex, setPageIndex] = useState(0)
  const [zoom, setZoom] = useState<Zoom>('fit')
  const [asking, setAsking] = useState<{ prompts: string[]; resolve: (a: Record<string, string> | null) => void } | null>(null)

  const latest = useRef({ ws: state.ws, def })
  useLayoutEffect(() => {
    latest.current = { ws: state.ws, def }
  })
  const mounted = useRef(true)
  const building = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  // Build when shown and there is nothing yet, or the workspace/definition changed, or Refresh All.
  useEffect(() => {
    if (!isActive || building.current || !def) return
    if (built && built.refresh === refresh && (built.result === null || (built.ws === state.ws && built.def === def))) return
    building.current = true
    const previous = built
    const askAgain = !previous || previous.refresh !== refresh
    void (async () => {
      try {
        const { ws, def: d } = latest.current
        if (!d) return
        let answers = previous?.answers ?? {}
        const rs = resolveRecordSource(ws, d.source)
        const prompts = rs.ok ? uniquePrompts(rs.rs.prompts) : []
        const answered = (p: string) => Object.keys(answers).some((k) => k.toLowerCase() === p.toLowerCase())
        if (prompts.length && (askAgain || prompts.some((p) => !answered(p)))) {
          const given = await new Promise<Record<string, string> | null>((resolve) => setAsking({ prompts, resolve }))
          if (!mounted.current) return
          if (given === null) {
            setBuilt({ ws, def: d, answers, refresh, result: null })
            return
          }
          answers = given
        }
        const result = await buildReport(ws, d, answers)
        if (!mounted.current) return
        setBuilt({ ws, def: d, answers, refresh, result })
      } finally {
        building.current = false
      }
    })()
  }, [isActive, state.ws, def, built, refresh])

  const report = built?.result?.ok ? built.result.report : null
  const pageCount = report?.pages.length ?? 0
  const current = Math.max(0, Math.min(pageIndex, pageCount - 1))
  const orientation: Orientation = def?.page.orientation ?? 'portrait'

  // ---- focus: the pages take it once built when the preview was opened in front ----
  const deskRef = useRef<HTMLDivElement>(null)
  const wantFocus = useRef(isActive)
  useLayoutEffect(() => {
    if (!wantFocus.current || !report || !isActive || state.dialog || state.menu || modalOpen || asking) return
    wantFocus.current = false
    deskRef.current?.focus()
  })

  // ---- fit page: follows the desk's size ----
  const [deskSize, setDeskSize] = useState({ width: 0, height: 0 })
  const hasReport = report !== null
  useEffect(() => {
    const el = deskRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setDeskSize({ width: el.clientWidth, height: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [hasReport])

  const shownPage = report?.pages[current]
  const scale = (() => {
    if (zoom !== 'fit') return zoom
    if (!shownPage || deskSize.width <= 0 || deskSize.height <= 0) return 1
    const fit = Math.min((deskSize.width - 2 * DESK_PADDING) / shownPage.width, (deskSize.height - 2 * DESK_PADDING) / shownPage.height)
    return Math.max(0.1, Math.round(fit * 1000) / 1000)
  })()

  // ---- printing ----
  // The page size rule is kept while this preview is in front (so the browser's own Print command
  // gets it too) and refreshed just before Print; it goes when the preview is hidden or closed.
  const printStyle = useRef<HTMLStyleElement | null>(null)
  const setPageStyle = (o: Orientation) => {
    let el = printStyle.current
    if (!el) {
      el = document.createElement('style')
      el.setAttribute('data-print-page', '')
      printStyle.current = el
    }
    el.textContent = pageRule(o)
    // (Re)appended last, so this preview's page size wins over any other.
    if (el.parentNode !== document.head || document.head.lastElementChild !== el) document.head.appendChild(el)
  }
  const dropPageStyle = () => {
    printStyle.current?.remove()
    printStyle.current = null
  }
  useEffect(() => {
    if (isActive && hasReport) setPageStyle(orientation)
    else dropPageStyle()
  }, [isActive, hasReport, orientation])
  useEffect(() => dropPageStyle, [])
  const print = () => {
    if (!report) return
    setPageStyle(orientation)
    window.print()
  }

  // ---- commands ----
  const goTo = (i: number) => setPageIndex(Math.max(0, Math.min(i, pageCount - 1)))
  const setOrientation = (o: Orientation) => {
    if (!def || def.page.orientation === o) return
    const next: ReportDef = { ...def, page: { ...def.page, orientation: o } }
    if (draft) dispatch({ type: 'setDraft', id: doc.id, draft: next })
    else void run((ws) => saveReport(ws, next, def.name))
  }
  const closePreview = () => {
    // From an unsaved design, back to Design view; a saved report's preview closes.
    if (draft) dispatch({ type: 'setView', id: doc.id, view: 'design' })
    else void commands.closeDocument(doc.id)
  }

  const groups: RibbonGroup[] = [
    { id: 'print', label: 'Print', tab: 'Print Preview', commands: [{ id: 'print', label: 'Print', onClick: print, disabled: !report }] },
    {
      id: 'layout',
      label: 'Page Layout',
      tab: 'Print Preview',
      commands: [
        { id: 'portrait', label: 'Portrait', onClick: () => setOrientation('portrait'), pressed: orientation === 'portrait', disabled: !def },
        { id: 'landscape', label: 'Landscape', onClick: () => setOrientation('landscape'), pressed: orientation === 'landscape', disabled: !def },
      ],
    },
    {
      id: 'zoom',
      label: 'Zoom',
      tab: 'Print Preview',
      commands: [
        { id: 'fit', label: 'Fit Page', onClick: () => setZoom('fit'), pressed: zoom === 'fit' },
        { id: 'z100', label: '100%', onClick: () => setZoom(1), pressed: zoom === 1 },
        { id: 'z50', label: '50%', onClick: () => setZoom(0.5), pressed: zoom === 0.5 },
      ],
    },
    {
      id: 'navigation',
      label: 'Navigation',
      tab: 'Print Preview',
      commands: [
        { id: 'first', label: 'First Page', onClick: () => goTo(0), disabled: current <= 0 },
        { id: 'previous', label: 'Previous Page', onClick: () => goTo(current - 1), disabled: current <= 0 },
        { id: 'next', label: 'Next Page', onClick: () => goTo(current + 1), disabled: current >= pageCount - 1 },
        { id: 'last', label: 'Last Page', onClick: () => goTo(pageCount - 1), disabled: current >= pageCount - 1 },
      ],
    },
    { id: 'data', label: 'Data', tab: 'Print Preview', commands: [{ id: 'refresh', label: 'Refresh All', onClick: () => setRefresh((n) => n + 1), disabled: !def }] },
    { id: 'close', label: 'Close Preview', tab: 'Print Preview', commands: [{ id: 'close', label: 'Close Print Preview', onClick: closePreview }] },
  ]
  useRibbonGroups(doc.id, groups)

  const onKeyDown = (e: KeyboardEvent) => {
    if (!isActive || modalOpen || state.dialog || state.menu) return
    if (e.target instanceof Element && e.target.closest('[role="dialog"], [role="menu"]')) return
    const ctrl = e.ctrlKey || e.metaKey
    if (ctrl && !e.altKey && e.key.toLowerCase() === 'p') {
      e.preventDefault()
      print()
    } else if (e.key === 'PageDown' && !ctrl) {
      e.preventDefault()
      goTo(current + 1)
    } else if (e.key === 'PageUp' && !ctrl) {
      e.preventDefault()
      goTo(current - 1)
    }
  }

  const label = `${name}: Print Preview`
  const problem = !def ? MISSING_REPORT(name) : built?.result === null ? PARAMETERS_CANCELLED : built?.result && !built.result.ok ? built.result.message : null

  return (
    <section aria-label={label} data-testid="doc-body" data-doc-kind="report" data-doc-view="preview" className="report-preview" onKeyDown={onKeyDown}>
      {report && <PageNavigator current={current} count={pageCount} goTo={goTo} afterClick={() => deskRef.current?.focus()} />}
      <div className="rp-warnings" role="status">
        {report && report.warnings.length > 0 && (
          <ul>
            {report.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        )}
      </div>
      {problem !== null ? (
        <p className="rp-problem" role="alert">
          {problem}
        </p>
      ) : (
        <div ref={deskRef} className="rp-desk" role="document" aria-label="Report pages" tabIndex={0}>
          {report && shownPage && (
            <div className="rp-sizer" style={{ width: shownPage.width * scale, height: shownPage.height * scale }}>
              <div className="rp-scale" style={{ transform: `scale(${scale})`, width: shownPage.width }}>
                {report.pages.map((p, i) => (
                  <PageView key={p.number} page={p} shown={i === current} orientation={orientation} />
                ))}
              </div>
            </div>
          )}
        </div>
      )}
      {asking && (
        <ParameterDialog
          prompts={asking.prompts}
          onSubmit={(a) => {
            setAsking(null)
            asking.resolve(a)
          }}
          onCancel={() => {
            setAsking(null)
            asking.resolve(null)
          }}
        />
      )}
    </section>
  )
}

function PageNavigator({ current, count, goTo: goToPage, afterClick }: { current: number; count: number; goTo: (i: number) => void; afterClick: () => void }) {
  const [typed, setTyped] = useState<string | null>(null)
  // A button that becomes disabled (Next on the last page) would drop the focus to the page body:
  // give it to the pages instead, where PageUp/PageDown work.
  const go = (i: number) => {
    goToPage(i)
    afterClick()
  }
  return (
    <div role="toolbar" aria-label="Page navigation" className="rp-toolbar">
      <span className="rp-nav-label">Page:</span>
      <button type="button" aria-label="First page" title="First page" disabled={current <= 0} onClick={() => go(0)}>
        |◀
      </button>
      <button type="button" aria-label="Previous page" title="Previous page" disabled={current <= 0} onClick={() => go(current - 1)}>
        ◀
      </button>
      <input
        aria-label="Current Page"
        className="rp-nav-current"
        value={typed ?? String(current + 1)}
        onChange={(e) => setTyped(e.target.value)}
        onBlur={() => setTyped(null)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            const n = Number((typed ?? '').trim())
            setTyped(null)
            if (Number.isInteger(n) && n >= 1) goToPage(n - 1)
          } else if (e.key === 'Escape') setTyped(null)
        }}
      />
      <span className="rp-nav-count">{`of ${count}`}</span>
      <button type="button" aria-label="Next page" title="Next page" disabled={current >= count - 1} onClick={() => go(current + 1)}>
        ▶
      </button>
      <button type="button" aria-label="Last page" title="Last page" disabled={current >= count - 1} onClick={() => go(count - 1)}>
        ▶|
      </button>
    </div>
  )
}

/** One A4 page: bands stacked from the top margin, the Page Footer at the bottom margin. */
function PageView({ page, shown, orientation }: { page: RenderedPage; shown: boolean; orientation: Orientation }) {
  const placed: { band: PlacedBand; y: number }[] = []
  for (let i = 0, top = PAGE_MARGIN; i < page.bands.length; i++) {
    const band = page.bands[i]
    if (band.kind === 'pageFooter') placed.push({ band, y: page.height - PAGE_MARGIN - band.height })
    else {
      placed.push({ band, y: top })
      top += band.height
    }
  }
  return (
    <div
      role="group"
      aria-label={`Page ${page.number}`}
      data-current={shown ? 'true' : 'false'}
      className={`page rp-page ${orientation}${shown ? '' : ' rp-page-off'}`}
      style={{ width: page.width, height: page.height }}
    >
      {placed.map(({ band, y }, i) => (
        <BandView key={i} band={band} y={y} width={page.width - 2 * PAGE_MARGIN} />
      ))}
    </div>
  )
}

function BandView({ band, y, width }: { band: PlacedBand; y: number; width: number }) {
  return (
    <div className="rp-band" data-band={band.kind} style={{ left: PAGE_MARGIN, top: y, width, height: band.height }}>
      {band.controls.map((c) => (
        <ControlBox key={c.id} ctl={c} />
      ))}
    </div>
  )
}

function ControlBox({ ctl }: { ctl: PlacedControl }) {
  if (ctl.kind === 'line') {
    const vertical = ctl.w === 0 && ctl.h > 0
    const style: CSSProperties = vertical
      ? { left: ctl.x, top: ctl.y, width: 0, height: ctl.h, borderLeftWidth: 1 }
      : { left: ctl.x, top: ctl.y, width: ctl.w, height: 0, borderTopWidth: 1 }
    return <div className={`rp-line${vertical ? ' vertical' : ''}`} data-ctl={ctl.id} data-kind="line" style={style} />
  }
  const s = ctl.style
  const style: CSSProperties = {
    left: ctl.x,
    top: ctl.y,
    width: ctl.w,
    height: ctl.h,
    fontWeight: s.bold ? 700 : undefined,
    fontStyle: s.italic ? 'italic' : undefined,
    fontSize: s.fontSize,
    textAlign: s.align,
  }
  return (
    <div className={`rp-ctl rp-${ctl.kind}`} data-ctl={ctl.id} data-kind={ctl.kind} style={style}>
      {ctl.text}
    </div>
  )
}
