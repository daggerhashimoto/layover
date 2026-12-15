import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ArrowUpRight, Check, Copy, Market, X, Caution, LoaderCircle } from './Icons'
import { short } from '../src/shared/types'
import { insignia, tail } from './tone'
import { sol } from './lib'

export function Logo() {
  return (
    <span className="logo">
      <svg width="46" height="30" viewBox="0 0 54 34" fill="currentColor" aria-hidden="true">
        <path d={tail} />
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
export function Avatar({
  symbol,
  mint,
  small = false,
}: {
  symbol: string
  mint?: string
  small?: boolean
}) {
  const { color, path } = insignia(mint || symbol)
  return (
    <span aria-hidden="true" className={'avatar ' + (small ? 'small' : '')}>
      <svg viewBox="0 0 13 13" width="100%" height="100%" fill={color}>
        <rect width="13" height="13" rx="2.7" fillOpacity="0.115" />
        <path transform="translate(3 3)" d={path} />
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
      <Caution size={17} />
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
      <Market size={17} />
      <span>Pick a trade</span>
      <kbd>/</kbd>
    </button>
  )
}
