// The walkthrough ("Show me"): dims the window, leaves the target bright with a red ring and says on a
// small card what to press or type. It only watches the page; it never clicks, types or changes the
// pupil's database. Nothing blocks the mouse: the dimming and ring ignore clicks, and Back, Skip step
// and Close (the button, or Esc) always work.
//
// Finding the target again after every change is what keeps it right when the pupil switches ribbon
// tabs, opens another document (every open document stays mounted and the inactive ones are hidden,
// see src/ui/viewHost.tsx) or resizes the window: a light loop (one frame at a time) re-finds the
// target, moves the ring, and notices when the step has been done. When the target is not on screen
// the walkthrough pauses on a message saying how to get there and carries on by itself once it appears.
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import {
  TOUR_BACK,
  TOUR_CLOSE,
  TOUR_CLOSE_SHORT,
  TOUR_CLOSE_HINT,
  TOUR_DONE,
  TOUR_FINISHED,
  TOUR_MISSING,
  TOUR_NEXT,
  TOUR_REGION_LABEL,
  TOUR_SKIP,
  TOUR_STEP_OF,
  TOUR_TYPE_LABEL,
} from './messages'
import { padBox, placeCard, sameBox, type Box, type Size } from './placement'
import { conditionMet, controlText, resolveTarget, valueMatches } from './targets'
import type { TourAdvance, TourStep } from './types'
import { usePrefersReducedMotion } from './useReducedMotion'
import './tour.css'

export type TourCloseReason = 'finished' | 'closed'

export interface TourProps {
  steps: TourStep[]
  onClose: (reason: TourCloseReason) => void
  /** How long (ms) a target may be missing before the walkthrough says so. Default 400: a box opening takes a moment. */
  grace?: number
}

type Phase = 'finding' | 'ready' | 'missing' | 'done'

/** The ring's padding around the control. */
const RING_PAD = 4

const defaultAdvance = (s: TourStep): TourAdvance => s.advance ?? (s.target ? { on: 'click' } : { on: 'next' })

/** Plain text with **bold** spans. */
function rich(text: string): ReactNode {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') ? <strong key={i}>{part.slice(2, -2)}</strong> : <Fragment key={i}>{part}</Fragment>,
  )
}

const frame = (fn: () => void): (() => void) => {
  if (typeof requestAnimationFrame === 'function') {
    const id = requestAnimationFrame(fn)
    return () => cancelAnimationFrame(id)
  }
  const id = setTimeout(fn, 16)
  return () => clearTimeout(id)
}

const toBox = (r: DOMRect): Box => ({ top: r.top, left: r.left, width: r.width, height: r.height })

export function Tour({ steps, onClose, grace = 400 }: TourProps) {
  const [index, setIndex] = useState(0)
  const [phase, setPhase] = useState<Phase>('finding')
  const [rect, setRect] = useState<Box | null>(null)
  const [card, setCard] = useState<Size>({ width: 320, height: 140 })
  const [viewport, setViewport] = useState<Size>(() => ({ width: window.innerWidth, height: window.innerHeight }))
  const reduced = usePrefersReducedMotion()
  const cardRef = useRef<HTMLElement>(null)

  // Mutable bookkeeping the loop and the event handlers share.
  const indexRef = useRef(0)
  const stepsRef = useRef(steps)
  const onCloseRef = useRef(onClose)
  useLayoutEffect(() => {
    stepsRef.current = steps
    onCloseRef.current = onClose
  })
  const entry = useRef({ forward: true, armed: true, scrolled: false, missingSince: 0 })

  const go = useCallback((to: number, forward: boolean) => {
    if (to < 0) return
    entry.current = { forward, armed: forward, scrolled: false, missingSince: 0 }
    if (to >= stepsRef.current.length) {
      indexRef.current = stepsRef.current.length
      setPhase('done')
      setRect(null)
      return
    }
    indexRef.current = to
    setIndex(to)
    setPhase('finding')
    setRect(null)
  }, [])

  // Advance only from the step the pupil was looking at (a click and the next frame can both notice).
  const advanceFrom = useCallback((from: number) => {
    if (indexRef.current === from) go(from + 1, true)
  }, [go])

  // ---- the loop: find the target, follow it, notice the step being done ----
  useEffect(() => {
    let cancel = () => {}
    const tick = () => {
      const i = indexRef.current
      const step = stepsRef.current[i]
      if (step) {
        const e = entry.current
        if (e.forward && step.skipIf && conditionMet(step.skipIf)) {
          advanceFrom(i)
        } else {
          const el = step.target ? resolveTarget(step.target) : null
          if (!step.target) {
            setPhase((p) => (p === 'ready' ? p : 'ready'))
            setRect((r) => (r === null ? r : null))
          } else if (el) {
            e.missingSince = 0
            if (!e.scrolled) {
              e.scrolled = true
              el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
            }
            const box = toBox(el.getBoundingClientRect())
            setRect((r) => (sameBox(r, box) ? r : box))
            setPhase((p) => (p === 'ready' ? p : 'ready'))
          } else {
            const now = Date.now()
            if (e.missingSince === 0) e.missingSince = now
            if (now - e.missingSince >= grace) {
              setPhase((p) => (p === 'missing' ? p : 'missing'))
              setRect((r) => (r === null ? r : null))
            }
          }
          // A step done by state (typing, a box opening) is noticed here. Arriving by Back, it must first be undone.
          const adv = defaultAdvance(step)
          let met = false
          if (adv.on === 'input') met = el !== null && valueMatches(controlText(el), adv.equals)
          else if (adv.on === 'when') met = conditionMet(adv.condition)
          if (adv.on === 'input' || adv.on === 'when') {
            if (!met) e.armed = true
            else if (e.armed) advanceFrom(i)
          }
        }
      }
      cancel = frame(tick)
    }
    cancel = frame(tick)
    return () => cancel()
  }, [advanceFrom, grace])

  // ---- clicks on the target ----
  useEffect(() => {
    const WANTED = { click: 'click', rightClick: 'contextmenu', doubleClick: 'dblclick' } as const
    const onEvent = (ev: Event) => {
      const i = indexRef.current
      const step = stepsRef.current[i]
      if (!step?.target) return
      const adv = defaultAdvance(step)
      if (adv.on !== 'click' && adv.on !== 'rightClick' && adv.on !== 'doubleClick') return
      if (ev.type !== WANTED[adv.on]) return
      const el = resolveTarget(step.target)
      if (el && ev.target instanceof Node && el.contains(ev.target)) advanceFrom(i)
    }
    const types = ['click', 'contextmenu', 'dblclick']
    types.forEach((t) => document.addEventListener(t, onEvent, true))
    return () => types.forEach((t) => document.removeEventListener(t, onEvent, true))
  }, [advanceFrom])

  // ---- Esc closes (unless a box in the app used the key first) and a resize re-places the card ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) onCloseRef.current('closed')
    }
    const onResize = () => setViewport({ width: window.innerWidth, height: window.innerHeight })
    window.addEventListener('keydown', onKey)
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', onResize)
    }
  }, [])

  // ---- focus: into the card when it opens, back to where it came from when it closes ----
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    cardRef.current?.focus()
    return () => {
      if (opener && opener.isConnected) opener.focus()
    }
  }, [])

  // The card's size decides where it can go.
  useLayoutEffect(() => {
    const c = cardRef.current
    if (!c) return
    const w = c.offsetWidth
    const h = c.offsetHeight
    if (w > 0 && h > 0) setCard((s) => (s.width === w && s.height === h ? s : { width: w, height: h }))
  }, [index, phase])

  const step = steps[Math.min(index, steps.length - 1)]
  if (!step) return null
  const done = phase === 'done'
  const adv = defaultAdvance(step)
  const lastIsManual = index === steps.length - 1 && adv.on === 'next'
  const forwardLabel = adv.on === 'next' ? (lastIsManual ? TOUR_DONE : TOUR_NEXT) : TOUR_SKIP
  const place = placeCard(done || phase !== 'ready' ? null : rect, card, viewport)
  const ring = rect && phase === 'ready' ? padBox(rect, RING_PAD) : null
  const px = (n: number) => `${Math.round(n)}px`

  return createPortal(
    <>
      <div className={`tour-layer${reduced ? '' : ' tour-animate'}`} data-reduced-motion={reduced ? 'true' : 'false'} aria-hidden="true">
        {ring && (
          <>
            <div className="tour-hole" data-testid="tour-hole" style={{ top: px(ring.top), left: px(ring.left), width: px(ring.width), height: px(ring.height) }} />
            <div className="tour-ring" data-testid="tour-ring" style={{ top: px(ring.top), left: px(ring.left), width: px(ring.width), height: px(ring.height) }} />
          </>
        )}
      </div>
      <section
        ref={cardRef}
        className="tour-card"
        role="region"
        aria-label={TOUR_REGION_LABEL}
        tabIndex={-1}
        data-side={place.side}
        data-phase={phase}
        style={{ top: px(place.top), left: px(place.left) }}
      >
        <p className="tour-progress">{done ? TOUR_STEP_OF(steps.length, steps.length) : TOUR_STEP_OF(index + 1, steps.length)}</p>
        <div aria-live="polite" aria-atomic="true">
          {done ? (
            <p className="tour-text">{TOUR_FINISHED}</p>
          ) : (
            <>
              <p className="tour-text">{rich(step.text)}</p>
              {step.typed !== undefined && (
                <p className="tour-typed-line">
                  {TOUR_TYPE_LABEL}
                  <kbd className="tour-typed">{step.typed}</kbd>
                </p>
              )}
              {phase === 'missing' && <p className="tour-text tour-missing">{rich(step.missing ?? TOUR_MISSING)}</p>}
            </>
          )}
        </div>
        <div className="tour-actions">
          <button type="button" className="tour-btn" onClick={() => go(done ? steps.length - 1 : index - 1, false)} disabled={!done && index === 0}>
            {TOUR_BACK}
          </button>
          <span className="tour-spacer" />
          {done ? (
            <button type="button" className="tour-btn tour-btn-primary" onClick={() => onClose('finished')}>
              {TOUR_DONE}
            </button>
          ) : (
            <>
              <button
                type="button"
                className={`tour-btn${adv.on === 'next' ? ' tour-btn-primary' : ''}`}
                onClick={() => go(index + 1, true)}
              >
                {forwardLabel}
              </button>
              <button type="button" className="tour-btn" aria-label={TOUR_CLOSE} onClick={() => onClose('closed')}>
                {TOUR_CLOSE_SHORT}
              </button>
            </>
          )}
        </div>
        <p className="tour-esc">{TOUR_CLOSE_HINT}</p>
      </section>
    </>,
    document.body,
  )
}
