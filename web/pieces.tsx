import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ArrowUpRight, Check, Copy, Search, X, AlertCircle, LoaderCircle } from 'lucide-react'
import { short } from '../src/shared/types'
import { marketHue } from './tone'
import { sol } from './lib'

export function Logo() {
  return (
    <span className="logo">
      <svg
        width="46"
        height="30"
        viewBox="0 0 60 36"
        fill="none"
        stroke="currentColor"
        strokeWidth="4.2"
        aria-hidden="true"
      >
        <path d="M1 18h10C24 18 21 4 34 4a14 14 0 1 1 0 28C21 32 24 18 11 18M1 28h9c16 0 15-17 24-17a7 7 0 1 1 0 14c-9 0-8-17-24-17H1M48 18h11" />
      </svg>
      Layover
    </span>
  )
}
export function Attribution({ terminal = false }: { terminal?: boolean }) {
  return terminal ? (
    <a className="attribution" href="https://www.geckoterminal.com" target="_blank" rel="noreferrer">
      Powered by GeckoTerminal
    </a>
  ) : (
    <a className="attribution" href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
      Powered by CoinGecko API
    </a>
  )
}
export function Avatar({ symbol, small = false }: { symbol: string; small?: boolean }) {
  const h = marketHue(symbol)
  return (
    <span
      aria-hidden="true"
      className={'avatar ' + (small ? 'small' : '')}
      style={{ '--h': h } as React.CSSProperties}
    >
      <svg viewBox="0 0 64 64" width="100%" height="100%" fill="none">
        <circle cx="32" cy="32" r="31" fill={'hsl(' + h + ' 38% 22%)'} />
        <g stroke={'hsl(' + h + ' 74% 72%)'} strokeWidth="2.6" strokeLinecap="round">
          {/^(santa)$/i.test(symbol) ? (
            Array.from({ length: 6 }, (_, i) => (
              <path
                key={i}
                d="M32 32V11M26 15L32 21L38 15M26 27L32 23L38 27"
                transform={'rotate(' + 60 * i + ' 32 32)'}
              />
            ))
          ) : symbol === 'TRUMP' ? (
            <path d="M17 20H47M17 26H27V45M47 26H37V45M32 26V45" />
          ) : (
            <text
              x="32"
              y="42"
              textAnchor="middle"
              fontWeight="660"
              stroke="none"
              fill={'hsl(' + h + ' 72% 79%)'}
              fontSize="28"
            >
              {Array.from(symbol.toUpperCase())[0]}
            </text>
          )}
        </g>
      </svg>
    </span>
  )
}
export function CopyButton({
  text,
  label,
  iconOnly = false,
  className = '',
}: {
  text: string
  label: string
  iconOnly?: boolean
  className?: string
}) {
  const [status, set] = useState<'copy' | 'ok' | 'error'>('copy')
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      set('ok')
      clearTimeout(timer.current)
      timer.current = window.setTimeout(() => set('copy'), 2200)
    } catch {
      set('error')
    }
  }
  return (
    <>
      <button
        className={className}
        onClick={copy}
        title={status === 'ok' ? 'Copied' : label}
        aria-label={status === 'ok' ? 'Copied' : label}
      >
        {status === 'ok' ? <Check color="var(--mint)" size={15} /> : <Copy size={15} />}
        {!iconOnly && (status === 'ok' ? 'Copied' : label)}
      </button>
      {status === 'error' && (
        <Modal title="Copy manually" close={() => set('copy')}>
          <textarea
            aria-label={label}
            value={text}
            readOnly
            autoFocus
            onFocus={(e) => e.target.select()}
          />
        </Modal>
      )}
    </>
  )
}
export function ID({
  value,
  type = 'account',
  label,
}: {
  value: string
  type?: 'account' | 'tx' | 'token'
  label?: string
}) {
  return (
    <a className="id" title={value} href={sol(value, type)} target="_blank" rel="noreferrer">
      {label ?? short(value)}
      <ArrowUpRight size={13} />
    </a>
  )
}
export function Modal({
  title,
  close,
  children,
  wide = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = ref.current!
    node.showModal()
    return () => node.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={'modal ' + (wide ? 'wide' : '')}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
      aria-label={title}
    >
      <div className="box">
        <div className="row between modalTop">
          <h2>{title}</h2>
          <button className="icon" aria-label="Close" onClick={close}>
            <X size={19} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function Warning({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <div className="warning" role="alert">
      <AlertCircle size={17} />
      <span>{message}</span>
      {retry && (
        <button className="text" onClick={retry}>
          Retry
        </button>
      )}
    </div>
  )
}
export function Busy({ children }: { children: ReactNode }) {
  return (
    <div className="busy" role="status">
      <LoaderCircle className="spinner" size={18} />
      {children}
    </div>
  )
}
export function Switch({
  on,
  toggle,
  children,
}: {
  on: boolean
  toggle: () => void
  children: ReactNode
}) {
  return (
    <button role="switch" aria-checked={on} className="switch" onClick={toggle}>
      <span className="knob" />
      {children}
    </button>
  )
}
export function Finder({ open }: { open: () => void }) {
  return (
    <button className="finder" aria-label="Search Solana markets" onClick={open}>
      <Search size={17} />
      <span className="findCopy">Search token, mint or transaction</span>
      <kbd>/</kbd>
    </button>
  )
}
