// The walkthrough ("Show me") step model. Everything here is plain data (strings, numbers, booleans,
// arrays, objects) so a step list can be written as JSON, for example in a lesson file, later.
// See docs/superpowers/plans/2026-12-02-spotlight-tour-authoring.md for how to write steps.

/** How a role-based target's name is compared with the element's accessible name (case and spacing ignored). */
export type NameMatch = 'exact' | 'prefix' | 'contains'

/**
 * Where a step points. Either a stable `data-tour` attribute, or an accessible role and name (the
 * same ones a screen reader announces), never a CSS class. Only elements that are on screen count:
 * those in a hidden document tab, a collapsed section or a part of the window made inert by an open
 * box are ignored.
 */
export type TourTarget =
  | {
      /** The value of the element's `data-tour` attribute. */
      tour: string
      /** Which match to use when several are on screen (0 is the first, in page order). */
      nth?: number
      /** Look only inside this other target. */
      within?: TourTarget
    }
  | {
      /** An ARIA role, written or implied by the element: button, tab, textbox, combobox, menuitem… */
      role: string
      /** The accessible name (aria-label, label text or the element's own text). Absent: any name. */
      name?: string
      match?: NameMatch
      nth?: number
      within?: TourTarget
    }

/** A fact about the screen, used to skip a step that is already done and to detect that one has been. */
export interface TourCondition {
  target: TourTarget
  /**
   * visible / hidden: on screen or not. enabled: on screen and not disabled. selected, pressed,
   * checked, unchecked: the aria-selected / aria-pressed / checked state. `{ value }`: the control's
   * text equals this (case and surrounding spaces ignored).
   */
  is: 'visible' | 'hidden' | 'enabled' | 'selected' | 'pressed' | 'checked' | 'unchecked' | { value: string }
}

/** What moves the walkthrough on to the next step. The Next / Skip button always works as well. */
export type TourAdvance =
  /** The pupil clicks (or right-clicks, or double-clicks) the target. This is the default. */
  | { on: 'click' | 'rightClick' | 'doubleClick' }
  /** The target box holds this text (`equals`), or any text when `equals` is left out. */
  | { on: 'input'; equals?: string }
  /** A condition about the screen becomes true (a box opens, a box closes, a choice is made). */
  | { on: 'when'; condition: TourCondition }
  /** Only the Next button moves on: for a step that explains something rather than asking for an action. */
  | { on: 'next' }

export interface TourStep {
  /** Unique within the walkthrough; used for keys and tests. */
  id: string
  /** What to point at. Absent: a note with nothing highlighted. */
  target?: TourTarget
  /** The instruction: plain text, **bold** allowed. */
  text: string
  /** Text the pupil should type, shown in a box on the card. */
  typed?: string
  /** Default: click the target (a note with no target: Next). */
  advance?: TourAdvance
  /** Skip the step (when arriving from the previous one) if this is already true, e.g. a tab already selected. */
  skipIf?: TourCondition
  /** Said when the target is not on screen: how to get to it. A general message is used when absent. */
  missing?: string
}
