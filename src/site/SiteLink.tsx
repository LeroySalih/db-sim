// A link to another page of this site: an ordinary <a href> (so it can be opened in a new tab or
// copied), which changes page without a reload on a plain left click.
import type { AnchorHTMLAttributes, MouseEvent } from 'react'
import { navigate } from './route'

export function SiteLink({ href, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  const click = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e)
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    navigate(href)
  }
  return <a href={href} onClick={click} {...rest} />
}
