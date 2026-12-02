// Error boundaries: an exception while showing one document leaves the rest of the app usable
// (DocErrorBoundary, one per document panel); AppErrorBoundary is the last resort around the app.
// Both messages are drafted wording (see docs/superpowers/plans/ui-wording-for-review.md).
import { Component, type ErrorInfo, type ReactNode } from 'react'

export const DOC_ERROR_MESSAGE = 'Something went wrong showing this document. Close it, and then open it again.'
export const APP_ERROR_MESSAGE = 'Something went wrong. Reload the page to start again.'

interface Props {
  children: ReactNode
}

class Boundary extends Component<Props & { message: string; className: string }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div role="alert" className={this.props.className}>
        {this.props.message}
      </div>
    )
  }
}

/** Around one document's view; give it a key per view so switching view tries again. */
export function DocErrorBoundary({ children }: Props) {
  return (
    <Boundary message={DOC_ERROR_MESSAGE} className="doc-error">
      {children}
    </Boundary>
  )
}

/** Around the whole app. */
export function AppErrorBoundary({ children }: Props) {
  return (
    <Boundary message={APP_ERROR_MESSAGE} className="app-error">
      {children}
    </Boundary>
  )
}
