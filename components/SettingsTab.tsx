'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { TabStrip } from '@/components/admin/TabStrip'
import { useTabParam } from '@/components/admin/useTabParam'
import { SettingsHeaderActions, SettingsHeaderStatus } from '@/components/admin/SettingsHeaderActions'
import { FREQUENCY_OPTIONS } from '@/modules/stock-import-for-shop/lib/schedule'
import type {
  StkLogEntry,
  StkMissingProduct,
  StkMissingReport,
  StkProbeResult,
  StkSettings,
} from '@/modules/stock-import-for-shop/lib/types'
import { InfoTip } from '@/components/admin/InfoTip'

// A sub-tab of shop's settings tab rather than a top-level Settings tab, hosted
// through the 'shop.settings-sub-tabs' slot (manifest `host`). Shop lends the
// space and nothing else: own fetch, own save, own permission, own module API.

const BASE = '/api/m/stock-import-for-shop/admin'
const muted: React.CSSProperties = { color: 'var(--color-text-muted)' }
const hint: React.CSSProperties = { ...muted, fontSize: '0.875rem', marginTop: '0.3rem', display: 'block' }
const heading: React.CSSProperties = { margin: '0 0 0.75rem', fontSize: '1rem', fontWeight: 600 }

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-GB') : 'never')

function n(count: number, singular: string, plural?: string): string {
  return `${count.toLocaleString('en-GB')} ${count === 1 ? singular : (plural ?? `${singular}s`)}`
}

function readableSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/**
 * Where this site's admin lives. The admin path is a per-site setting and this
 * panel is handed no props by its host, so it comes off the address bar - which
 * is always /<adminPath>/config while this tab is on screen.
 */
function adminBase(): string {
  if (typeof window === 'undefined') return ''
  const first = window.location.pathname.split('/').filter(Boolean)[0]
  return first ? `/${first}` : ''
}

const STATUS_COLOUR: Record<StkLogEntry['status'], string> = {
  COMPLETED: 'var(--color-success)',
  FAILED: 'var(--color-error)',
  CANCELLED: 'var(--color-text-muted)',
}

const STATUS_WORD: Record<StkLogEntry['status'], string> = {
  COMPLETED: 'Finished',
  FAILED: 'Failed',
  CANCELLED: 'Stopped',
}

const VIEWS = [
  { key: 'settings', label: 'Settings' },
  { key: 'missing', label: 'Products not in the file' },
  { key: 'log', label: 'Recent checks' },
] as const
type View = typeof VIEWS[number]['key']

export function StockImportSettingsTab() {
  const [view, setView] = useTabParam<View>('view', 'settings', VIEWS.map((v) => v.key))
  const [settings, setSettings] = useState<StkSettings | null>(null)
  const [password, setPassword] = useState('')
  const [clearPassword, setClearPassword] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const [testing, setTesting] = useState(false)
  const [testError, setTestError] = useState('')
  const [probe, setProbe] = useState<StkProbeResult | null>(null)
  const [log, setLog] = useState<StkLogEntry[]>([])

  const loadLog = useCallback(async (): Promise<StkLogEntry[]> => {
    const data = await fetch(`${BASE}/log`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
    return Array.isArray(data?.entries) ? data.entries : []
  }, [])

  useEffect(() => {
    let stale = false
    ;(async () => {
      const entries = await loadLog()
      if (!stale) setLog(entries)
    })()
    fetch(`${BASE}/settings`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((d: { settings?: StkSettings }) => {
        if (d.settings) setSettings(d.settings)
      })
      .catch(() => setError('Could not load these settings. Please refresh the page.'))
    return () => {
      stale = true
    }
  }, [loadLog])

  function set<K extends keyof StkSettings>(key: K, value: StkSettings[K]) {
    setSaved(false)
    setSettings((s) => (s ? { ...s, [key]: value } : s))
  }

  async function save(event?: React.FormEvent) {
    event?.preventDefault()
    if (!settings) return
    setSaving(true)
    setError('')
    setSaved(false)
    try {
      const res = await fetch(`${BASE}/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          csvUrl: settings.csvUrl ?? '',
          skuColumn: settings.skuColumn,
          stockColumn: settings.stockColumn,
          dueDateColumn: settings.dueDateColumn,
          frequencyHours: settings.frequencyHours,
          missingBehaviour: settings.missingBehaviour,
          enableTracking: settings.enableTracking,
          authUser: settings.authUser ?? '',
          // Undefined leaves whatever is stored alone; null clears it.
          ...(clearPassword ? { authPassword: null } : password ? { authPassword: password } : {}),
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data.error || 'Could not save these settings.')
      } else {
        if (data.settings) setSettings(data.settings)
        setPassword('')
        setClearPassword(false)
        setSaved(true)
      }
    } catch {
      setError('Could not save these settings.')
    }
    setSaving(false)
  }

  async function test() {
    if (!settings) return
    setTesting(true)
    setTestError('')
    setProbe(null)
    try {
      const res = await fetch(`${BASE}/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          csvUrl: settings.csvUrl ?? '',
          skuColumn: settings.skuColumn,
          stockColumn: settings.stockColumn,
          dueDateColumn: settings.dueDateColumn,
        }),
      })
      const data = await res.json()
      if (!res.ok) setTestError(data.error || 'Could not read that file.')
      else setProbe(data.result)
    } catch {
      setTestError('Could not reach your supplier from here.')
    }
    setTesting(false)
  }

  if (!settings) return <p style={muted}>Loading…</p>

  return (
    <form onSubmit={save}>
      <p style={{ ...muted, marginBottom: '1.5rem' }}>
        Point this at your supplier&rsquo;s stock file and every product whose code appears in it keeps its stock
        count up to date on its own. Nothing else about your products is touched.
      </p>

      <TabStrip
        items={VIEWS.map((v) => ({ key: v.key, label: v.label, active: v.key === view, onClick: () => setView(v.key) }))}
      />

      {view === 'settings' && (
        <>
          <SettingsHeaderActions>
            <SettingsHeaderStatus message={saved && !error ? 'Saved' : null} error={error} />
            <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void save()}>
              {saving ? 'Saving…' : 'Save changes'}
            </button>
          </SettingsHeaderActions>

          <div className="settings-masonry">
            <div className="card">
      <div className="card-title">Stock file</div>
      <div className="field">
        <label htmlFor="stk-url">
          Address of the stock file
        </label>
        <input
          id="stk-url"
          type="url"
          className="form-input"
          placeholder="https://example.com/stock.csv"
          value={settings.csvUrl ?? ''}
          onChange={(e) => set('csvUrl', e.target.value)}
        />
        <span className="field-hint">
          A direct link to a CSV your supplier publishes. If the link opens a download in your browser, it will work
          here.
        </span>
      </div>

      <div className="field">
        <label htmlFor="stk-frequency">
          Check for new figures
        </label>
        <select
          id="stk-frequency"
          className="form-input"
          value={settings.frequencyHours}
          onChange={(e) => set('frequencyHours', Number(e.target.value))}
        >
          {FREQUENCY_OPTIONS.map((option) => (
            <option key={option.hours} value={option.hours}>
              {option.label}
            </option>
          ))}
        </select>
        <span className="field-hint">
          Last checked: {fmt(settings.lastRunAt)}. There is a <strong>Fetch Latest Stock</strong> button on your
          Products page for when you would rather not wait.
        </span>
      </div>

      <div className="settings-fields">
        <div className="field">
          <label htmlFor="stk-sku-col">
            Column with the product code
          </label>
          <input
            id="stk-sku-col"
            type="text"
            className="form-input"
            value={settings.skuColumn}
            onChange={(e) => set('skuColumn', e.target.value)}
          />
          <span className="field-hint">Matched against each product&rsquo;s SKU. Capital letters and spaces do not matter.</span>
        </div>
        <div className="field">
          <label htmlFor="stk-stock-col">
            Column with the number in stock
          </label>
          <input
            id="stk-stock-col"
            type="text"
            className="form-input"
            value={settings.stockColumn}
            onChange={(e) => set('stockColumn', e.target.value)}
          />
          <span className="field-hint">
            Often called FreeStock or Quantity. Pick the one that means &ldquo;available to sell&rdquo;.
          </span>
        </div>
        <div className="field">
          <label htmlFor="stk-due-col">
            Column with the date it is next due in (optional)
          </label>
          <input
            id="stk-due-col"
            type="text"
            className="form-input"
            value={settings.dueDateColumn}
            placeholder="e.g. DueDate"
            onChange={(e) => set('dueDateColumn', e.target.value)}
          />
          <span className="field-hint">
            A sold-out product shows &ldquo;Expected back in stock on&hellip;&rdquo; with the supplier&rsquo;s date. Only lines with none in stock are dated; a date on something in stock is ignored. Read day first (15/12/2026). Empty the box to ignore dates altogether.
          </span>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-secondary" onClick={test} disabled={testing || !settings.csvUrl}>
          {testing ? 'Having a look…' : 'Test this file'}
        </button>
        <span className="field-hint">
          Reads the file and reports what it found. Changes nothing.
        </span>
      </div>

      {testError && (
        <div className="alert alert-danger" style={{ marginBottom: '1.25rem' }}>
          {testError}
        </div>
      )}

      {probe && <ProbeReport probe={probe} settings={settings} />}

            </div>
            <div className="card">
      <h3 className="card-title">What to do with the figures</h3>

      <div className="field">
        <label htmlFor="stk-missing">
          Products your supplier&rsquo;s file does not mention
          <InfoTip>Only choose the second one if this file covers your whole catalogue. If it is one supplier&rsquo;s range, it would empty the shelves of everything else.</InfoTip>
        </label>
        <select
          id="stk-missing"
          className="form-input"
          value={settings.missingBehaviour}
          onChange={(e) => set('missingBehaviour', e.target.value === 'ZERO' ? 'ZERO' : 'IGNORE')}
        >
          <option value="IGNORE">Leave their stock alone</option>
          <option value="ZERO">Treat them as out of stock</option>
        </select>
      </div>

      <div>
        <label className="settings-check">
          <input
            type="checkbox"
            checked={settings.enableTracking}
            onChange={(e) => set('enableTracking', e.target.checked)}
          />
          Actually hold shoppers to these numbers
        </label>
        <p className="field-hint" style={{ margin: '0.25rem 0 0 1.75rem' }}>
          Switches stock tracking on for the products this updates, so the shop stops selling something once it has
          run out. Leave it off and the figures are recorded but never enforced.
        </p>
      </div>

            </div>
            <div className="card">
      <h3 className="card-title">If the file needs a login</h3>
      <p className="field-hint">
        Most supplier feeds are open. Fill these in only if yours asks for a username and password.
      </p>
      <div className="settings-fields">
        <div className="field">
          <label htmlFor="stk-user">
            Username
          </label>
          <input
            id="stk-user"
            type="text"
            className="form-input"
            autoComplete="off"
            value={settings.authUser ?? ''}
            onChange={(e) => set('authUser', e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="stk-pass">
            Password
          </label>
          <input
            id="stk-pass"
            type="password"
            className="form-input"
            autoComplete="new-password"
            placeholder={settings.hasAuthPassword ? '•••••••• (stored)' : ''}
            value={password}
            disabled={clearPassword}
            onChange={(e) => {
              setSaved(false)
              setPassword(e.target.value)
            }}
          />
          {settings.hasAuthPassword && (
            <label className="settings-check field-hint">
              <input
                type="checkbox"
                checked={clearPassword}
                onChange={(e) => {
                  setSaved(false)
                  setClearPassword(e.target.checked)
                  if (e.target.checked) setPassword('')
                }}
              />
              Forget the stored password
            </label>
          )}
        </div>
      </div>

            </div>
          </div>
        </>
      )}

      {view === 'missing' && (
      <MissingProducts configured={!!settings.csvUrl} />
      )}

      {view === 'log' && (
        <>
      <h3 style={heading}>Recent checks</h3>
      {log.length === 0 ? (
        <p style={muted}>Nothing yet. The first check will show up here.</p>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table className="table" style={{ width: '100%' }}>
            <thead>
              <tr>
                <th>When</th>
                <th>How</th>
                <th>Result</th>
                <th style={{ textAlign: 'right' }}>Updated</th>
                <th style={{ textAlign: 'right' }}>Matched</th>
                <th style={{ textAlign: 'right' }}>Not in file</th>
              </tr>
            </thead>
            <tbody>
              {log.map((entry) => (
                <tr key={entry.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{fmt(entry.createdAt)}</td>
                  <td>{entry.trigger === 'CRON' ? 'On schedule' : 'By hand'}</td>
                  <td>
                    <span style={{ color: STATUS_COLOUR[entry.status] }}>{STATUS_WORD[entry.status]}</span>
                    {entry.error && (
                      <span style={{ ...hint, marginTop: '0.15rem' }}>{entry.error}</span>
                    )}
                  </td>
                  <td style={{ textAlign: 'right' }}>{entry.updatedCount.toLocaleString('en-GB')}</td>
                  <td style={{ textAlign: 'right' }}>{entry.matched.toLocaleString('en-GB')}</td>
                  <td style={{ textAlign: 'right' }}>{entry.missing.toLocaleString('en-GB')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
        </>
      )}
    </form>
  )
}

// Which products the supplier's file does not cover, by name.
//
// The count on its own has never been much use: "412 of your products are not
// in the file" could be a range the supplier has dropped, a batch imported
// under the wrong codes, or four hundred variations of one chair, and no amount
// of staring at the number tells them apart. So: the list, grouped under the
// listing each variation belongs to, searchable, and downloadable for the email
// to the supplier that usually follows.
const PAGE = 100

const PRODUCT_STATUS_WORD: Record<StkMissingProduct['status'], string> = {
  DRAFT: 'Draft',
  ACTIVE: 'Live',
  ARCHIVED: 'Archived',
}

function MissingProducts({ configured }: { configured: boolean }) {
  const [report, setReport] = useState<StkMissingReport | null>(null)
  const [loading, setLoading] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState(PAGE)

  const matches = useMemo(() => {
    const products = report?.products ?? []
    const needle = query.trim().toLowerCase()
    if (!needle) return products
    return products.filter((p) =>
      `${p.sku} ${p.name} ${p.parentName ?? ''}`.toLowerCase().includes(needle)
    )
  }, [report, query])

  async function load() {
    setLoading(true)
    setError('')
    setReport(null)
    setQuery('')
    setShown(PAGE)
    try {
      const res = await fetch(`${BASE}/missing`, { cache: 'no-store' })
      const data = await res.json()
      if (!res.ok) setError(data.error || 'Could not read that file.')
      else setReport(data.report)
    } catch {
      setError('Could not reach your supplier from here.')
    }
    setLoading(false)
  }

  // Fetched rather than linked, so the wait has a spinner on it and an error
  // arrives as an error. A plain link would spend those seconds looking like a
  // dead button and then save the failure message as a .csv.
  async function download() {
    setDownloading(true)
    setError('')
    try {
      const res = await fetch(`${BASE}/missing?format=csv`, { cache: 'no-store' })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        setError(data.error || 'Could not build that list.')
      } else {
        const url = URL.createObjectURL(await res.blob())
        const link = document.createElement('a')
        link.href = url
        link.download = 'products-not-in-stock-file.csv'
        document.body.appendChild(link)
        link.click()
        link.remove()
        URL.revokeObjectURL(url)
      }
    } catch {
      setError('Could not build that list.')
    }
    setDownloading(false)
  }

  const base = adminBase()

  return (
    <>
      <h3 style={heading}>Products not in your supplier&rsquo;s file <InfoTip>Everything in your shop your supplier&rsquo;s file never mentions. Their stock counts are left exactly as they are, which is right when the file is one supplier&rsquo;s range and worth a look when it is meant to be the lot.</InfoTip></h3>

      <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', flexWrap: 'wrap', marginBottom: '1rem' }}>
        <button type="button" className="btn btn-secondary" onClick={load} disabled={loading || !configured}>
          {loading ? 'Reading the file…' : report ? 'Check again' : 'Show me which ones'}
        </button>
        {report && report.total > 0 && (
          <button type="button" className="btn btn-secondary" onClick={download} disabled={downloading}>
            {downloading ? 'Building the list…' : 'Download the full list'}
          </button>
        )}
        {!configured && <span style={{ ...muted, fontSize: '0.875rem' }}>Add a stock file address first, and save it.</span>}
      </div>

      {error && (
        <div className="alert alert-danger" style={{ marginBottom: '1rem' }}>
          {error}
        </div>
      )}

      {report && report.total === 0 && (
        <p style={muted}>
          Nothing missing. Every product in your shop with a code appears somewhere in that file.
        </p>
      )}

      {report && report.total > 0 && (
        <>
          <p style={{ marginBottom: '0.75rem' }}>
            {n(report.total, 'product')} in your shop{' '}
            {report.total === 1 ? 'has a code that is' : 'have codes that are'} nowhere in that file&rsquo;s{' '}
            {n(report.rowsInFile, 'row')}.
            {report.truncated && (
              <span style={{ ...muted, display: 'block', marginTop: '0.3rem', fontSize: '0.875rem' }}>
                The first {report.products.length.toLocaleString('en-GB')} are below. Download the full list for the
                rest.
              </span>
            )}
          </p>

          <input
            type="search"
            className="form-input"
            placeholder="Search these by code, name or listing"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setShown(PAGE)
            }}
            // Inside the settings form, so Enter would otherwise save the whole
            // tab while somebody is only narrowing a list.
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.preventDefault()
            }}
            style={{ width: '100%', maxWidth: '26rem', marginBottom: '0.75rem' }}
          />

          {matches.length === 0 ? (
            <p style={muted}>Nothing here matches &ldquo;{query.trim()}&rdquo;.</p>
          ) : (
            <>
              <div style={{ overflowX: 'auto' }}>
                <table className="table" style={{ width: '100%' }}>
                  <thead>
                    <tr>
                      <th>Code</th>
                      <th>Product</th>
                      <th>Part of</th>
                      <th>Status</th>
                      <th style={{ textAlign: 'right' }}>Stock now</th>
                    </tr>
                  </thead>
                  <tbody>
                    {matches.slice(0, shown).map((product) => (
                      <tr key={product.id}>
                        <td style={{ whiteSpace: 'nowrap', fontFamily: 'var(--font-mono, monospace)' }}>
                          {product.sku}
                        </td>
                        <td>
                          <a href={`${base}/m/shop/products/${product.id}`}>{product.name}</a>
                        </td>
                        <td>
                          {product.parentName ? (
                            product.parentId ? (
                              <a href={`${base}/m/shop/products/${product.parentId}`}>{product.parentName}</a>
                            ) : (
                              product.parentName
                            )
                          ) : (
                            <span style={muted}>a listing of its own</span>
                          )}
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>{PRODUCT_STATUS_WORD[product.status] ?? product.status}</td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          {product.stock === null ? (
                            <span style={muted}>not set</span>
                          ) : (
                            product.stock.toLocaleString('en-GB')
                          )}
                          {product.stock !== null && !product.tracked && (
                            <span style={{ ...muted, fontSize: '0.8125rem' }}> (not enforced)</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {matches.length > shown && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ marginTop: '0.75rem' }}
                  onClick={() => setShown((current) => current + PAGE)}
                >
                  Show more ({(matches.length - shown).toLocaleString('en-GB')} to go)
                </button>
              )}
            </>
          )}
        </>
      )}
    </>
  )
}

// What the Test button found, said plainly. The match count is the number that
// matters: a perfectly valid CSV that shares no codes with the catalogue is the
// commonest way one of these is set up wrong, and it looks like success until
// somebody notices nothing ever changes.
function ProbeReport({ probe, settings }: { probe: StkProbeResult; settings: StkSettings }) {
  const bothFound = probe.skuColumnFound && probe.stockColumnFound
  const tone = !bothFound || probe.matchedSkus === 0 ? 'var(--color-warning)' : 'var(--color-success)'

  return (
    <div
      style={{
        border: `1px solid ${tone}`,
        borderRadius: 'var(--radius-sm)',
        padding: '1rem',
        marginBottom: '1.25rem',
        background: 'var(--color-bg-subtle)',
      }}
    >
      <p style={{ margin: '0 0 0.5rem', fontWeight: 600 }}>
        Read {n(probe.totalRows, 'row')} ({readableSize(probe.bytes)}).
      </p>

      {!probe.skuColumnFound && (
        <p style={{ color: 'var(--color-error)', margin: '0 0 0.5rem' }}>
          There is no <strong>{settings.skuColumn}</strong> column in this file.
        </p>
      )}
      {!probe.stockColumnFound && (
        <p style={{ color: 'var(--color-error)', margin: '0 0 0.5rem' }}>
          There is no <strong>{settings.stockColumn}</strong> column in this file.
        </p>
      )}
      {probe.dueDateColumnFound === false && (
        <p style={{ color: 'var(--color-warning)', margin: '0 0 0.5rem' }}>
          No <strong>{settings.dueDateColumn}</strong> column in this file, so no due dates will be read. Stock counts are not affected; empty the due date box if your supplier never sends dates.
        </p>
      )}

      {bothFound && (
        <p style={{ margin: '0 0 0.5rem' }}>
          {probe.matchedSkus === 0 ? (
            <>
              None of the codes in this file match a product in your shop. Check the product code column is the right
              one.
            </>
          ) : (
            <>
              {n(probe.matchedSkus, 'code')} in this file match a product in your shop.{' '}
              {probe.missingSkus > 0 && (
                <>
                  {n(probe.missingSkus, 'product', 'products')} in your shop {probe.missingSkus === 1 ? 'is' : 'are'}{' '}
                  not mentioned in it - <strong>Products not in your supplier&rsquo;s file</strong>, further down, says
                  which.
                </>
              )}
            </>
          )}
        </p>
      )}

      {probe.badValueExamples.length > 0 && (
        <p style={{ ...muted, margin: '0 0 0.5rem', fontSize: '0.875rem' }}>
          Some stock figures could not be read and will be left alone, for example: {probe.badValueExamples.join('; ')}
        </p>
      )}

      <details>
        <summary style={{ cursor: 'pointer', ...muted, fontSize: '0.875rem' }}>Show the first few rows</summary>
        <div style={{ overflowX: 'auto', marginTop: '0.5rem' }}>
          <table className="table" style={{ fontSize: '0.8125rem' }}>
            <thead>
              <tr>
                {probe.columns.map((column, index) => (
                  <th key={`${column}-${index}`}>{column || '(no heading)'}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {probe.sampleRows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {probe.columns.map((_, cellIndex) => (
                    <td key={cellIndex} style={{ whiteSpace: 'nowrap' }}>
                      {row[cellIndex] ?? ''}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  )
}
