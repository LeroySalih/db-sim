// @vitest-environment jsdom
// commitActive waits for a save of the active document that is still running (Check straight after
// Ctrl+S must see the saved design, not the draft).
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useDocHandlers, useViewHost, ViewHostProvider } from '../../src/ui/viewHost'

type Host = ReturnType<typeof useViewHost>

function View({ log, save }: { log: string[]; save: () => Promise<boolean> }) {
  useDocHandlers('d1', {
    onSave: save,
    commit: () => {
      log.push('commit')
      return true
    },
  })
  return null
}

function Probe({ out }: { out: { host: Host | null } }) {
  out.host = useViewHost()
  return null
}

describe('viewHost commitActive', () => {
  it('waits for a running save before committing', async () => {
    const log: string[] = []
    let finish: (ok: boolean) => void = () => {}
    const save = () =>
      new Promise<boolean>((resolve) => {
        finish = (ok) => {
          log.push('saved')
          resolve(ok)
        }
      })
    const out: { host: Host | null } = { host: null }
    render(
      <ViewHostProvider activeId="d1">
        <View log={log} save={save} />
        <Probe out={out} />
      </ViewHostProvider>,
    )
    const host = out.host!
    const saving = host.handlersFor('d1').onSave!()
    const committed = host.commitActive()
    await Promise.resolve()
    await Promise.resolve()
    expect(log).toEqual([])
    finish(true)
    expect(await committed).toBe(true)
    expect(await saving).toBe(true)
    expect(log).toEqual(['saved', 'commit'])
  })

  it('a failed save still lets the commit run (the caller sees the unsaved design)', async () => {
    const log: string[] = []
    const out: { host: Host | null } = { host: null }
    render(
      <ViewHostProvider activeId="d1">
        <View log={log} save={() => Promise.reject(new Error('nope'))} />
        <Probe out={out} />
      </ViewHostProvider>,
    )
    const host = out.host!
    await expect(Promise.resolve(host.handlersFor('d1').onSave!())).rejects.toThrow('nope')
    expect(await host.commitActive()).toBe(true)
    expect(log).toEqual(['commit'])
  })
})
