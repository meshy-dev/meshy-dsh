// The 3D stage shared by the Studio, the `.glb` preview and the Library preview: a viewer toolbar
// modelled on the Meshy web app's (display settings, solid / unlit / lit, wireframe, skeleton,
// lighting, texture channels), model statistics, and an animation bar for rigged or animated models.
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import {
  Button, Menu, Switch, TextShimmer, Tooltip, fileSizeText, IconRefreshOutlineRegular,
  IconChevronDownOutlineRegular, IconRightUpOutlineRegular, IconLightOutlineRegular, IconPauseOutlineRegular, IconPlayOutlineRegular,
  IconSlidersTwoOutlineRegular, IconWarningOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives'
import {
  api, askSignIn, DownloadAuth, fetchModelBytes, LinksWithheld, loadViewer, Logo, readPlan, saveSnapshot, snapshotKey,
  TooLarge, useAuthRevision, usePlan, useSite, MAX_GLB, WINDOW, type ModelSource,
} from './common.tsx'
import { planFrom, withheldCase, type Plan } from './model-access.ts'
import { modelPreviewUrl, siteUrl, type Site } from './sites.ts'
import { defaultZUp, relatedPath } from './formats.ts'
import type { T } from './locales.ts'
import type { Channel, ClipInfo, PlaybackState, RelatedReader, RenderMode, Viewer, ViewSettings } from './viewer.ts'
import { displayPath, sessionFileOf } from './workbench.ts'

/** The host's order for a task's first GLB (see `GLB_PREFERENCE` in lib/tasks.js). */
const GLB_PREFERENCE = ['model', 'animation', 'walking', 'running', 'rigged']
/** Variants whose GLB carries a clip, with the label its clip gets (undefined: the clip's own name). */
const CLIP_VARIANTS: Record<string, string | undefined> = { animation: undefined, walking: 'Walking', running: 'Running' }
const SPEEDS = [0.5, 1, 1.5, 2]

/** View choices that carry over from one model to the next while the app is open. */
const remembered: { stats: boolean; light?: number; lightAngle?: number } = { stats: true }

/** The workspace file a model source reads, when it is one. */
function sourceFile(source: ModelSource): { sessionId: string; path: string } | undefined {
  if (source.kind === 'address') return sessionFileOf(source.address)
  if (source.kind === 'file') return { sessionId: source.sessionId, path: displayPath(source.file) }
  return undefined
}

// Which way up a model stands, when it was turned away from its format's convention; per file
// (or task), kept in this browser for the newest 200.
const UP_STORE = 'meshy-dsh.zUp'
const UP_KEPT = 200
function upKeyOf(source: ModelSource): string {
  const file = sourceFile(source)
  if (file) return `file:${file.sessionId}:${file.path}`
  return source.kind === 'task' ? `task:${source.resource}:${source.taskId}:${source.variant ?? ''}` : ''
}
function readUps(): Record<string, boolean> {
  try {
    const all = JSON.parse(localStorage.getItem(UP_STORE) ?? '{}')
    return all && typeof all === 'object' ? all : {}
  } catch {
    return {}
  }
}
function rememberedZUp(key: string): boolean | undefined {
  const value = key ? readUps()[key] : undefined
  return typeof value === 'boolean' ? value : undefined
}
function rememberZUp(key: string, zUp: boolean, conventional: boolean): void {
  if (!key) return
  const all = readUps()
  delete all[key]
  if (zUp !== conventional) all[key] = zUp
  const keys = Object.keys(all)
  for (const old of keys.slice(0, Math.max(0, keys.length - UP_KEPT))) delete all[old]
  try {
    localStorage.setItem(UP_STORE, JSON.stringify(all))
  } catch {
    // Storage unavailable: the choice lasts until the stage closes.
  }
}

function compact(count: number): string {
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`
  if (count >= 10_000) return `${(count / 1_000).toFixed(1)}k`
  return count.toLocaleString()
}

function clock(seconds: number): string {
  const s = Math.max(0, seconds)
  return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`
}

/** The clips of a task's other animated GLBs, to load next to the one shown. */
function extraClips(source: ModelSource, task: { resource: string; taskId: string } | undefined, variants: readonly string[]) {
  if (!task) return []
  const shown =
    source.kind === 'task' && source.taskId === task.taskId
      ? source.variant ?? GLB_PREFERENCE.find((v) => variants.includes(v))
      : undefined
  return variants
    .filter((v) => v in CLIP_VARIANTS && v !== shown)
    .map((variant) => ({
      source: { kind: 'task', resource: task.resource, taskId: task.taskId, variant } as ModelSource,
      label: CLIP_VARIANTS[variant],
    }))
}

/** Width of an element, following resizes. */
function useWidth(ref: { current: HTMLElement | null }): number {
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref])
  return width
}

// ---------------------------------------------------------------------------
// Glyphs for the 3D-specific tools (the host's icon set has none); 16px, currentColor.
// ---------------------------------------------------------------------------
export const glyph = (children: ReactNode) => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
)
const GLYPHS: Record<RenderMode | 'wireframe' | 'skeleton', ReactNode> = {
  solid: glyph(<circle cx="8" cy="8" r="5.6" fill="currentColor" stroke="none" />),
  unlit: glyph(<><circle cx="8" cy="8" r="5.6" /><path d="M8 2.4a5.6 5.6 0 0 0 0 11.2z" fill="currentColor" stroke="none" /></>),
  lit: glyph(<><circle cx="8" cy="8" r="5.6" /><circle cx="6.1" cy="6.1" r="1.5" fill="currentColor" stroke="none" /></>),
  wireframe: glyph(<><circle cx="8" cy="8" r="5.6" /><ellipse cx="8" cy="8" rx="5.6" ry="2.2" /><ellipse cx="8" cy="8" rx="2.2" ry="5.6" /></>),
  skeleton: glyph(<><path d="M5.6 10.4l4.8-4.8" /><circle cx="4.3" cy="10.2" r="1.3" /><circle cx="5.8" cy="11.7" r="1.3" /><circle cx="10.2" cy="4.3" r="1.3" /><circle cx="11.7" cy="5.8" r="1.3" /></>),
}

// ---------------------------------------------------------------------------
// Small controls over dsh's primitives
// ---------------------------------------------------------------------------
/** A pointer-and-keyboard slider (dsh has none); the track follows the theme's label colour. */
function Slider({ value, min, max, step, label, valueText, onChange, className = '' }: {
  value: number
  min: number
  max: number
  step: number
  label: string
  valueText?: string
  onChange(value: number): void
  className?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const span = max - min || 1
  const pct = Math.max(0, Math.min(100, ((value - min) / span) * 100))
  const snap = (v: number) => Math.max(min, Math.min(max, Math.round((v - min) / step) * step + min))
  const fromPointer = (clientX: number) => {
    const rect = ref.current?.getBoundingClientRect()
    if (!rect || rect.width === 0) return
    onChange(snap(min + ((clientX - rect.left) / rect.width) * span))
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const big = Math.max(step, span / 10)
    const next =
      event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? value - step
        : event.key === 'ArrowRight' || event.key === 'ArrowUp' ? value + step
          : event.key === 'PageDown' ? value - big
            : event.key === 'PageUp' ? value + big
              : event.key === 'Home' ? min
                : event.key === 'End' ? max
                  : null
    if (next === null) return
    event.preventDefault()
    event.stopPropagation()
    onChange(snap(next))
  }
  return (
    <div
      ref={ref}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Number(value.toFixed(3))}
      aria-valuetext={valueText}
      className={`meshy-slider ${className}`}
      style={{ '--meshy-pct': `${pct}%` } as CSSProperties}
      onPointerDown={(event: PointerEvent<HTMLDivElement>) => {
        if (event.button !== 0) return
        event.currentTarget.setPointerCapture(event.pointerId)
        fromPointer(event.clientX)
      }}
      onPointerMove={(event: PointerEvent<HTMLDivElement>) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) fromPointer(event.clientX)
      }}
      onKeyDown={onKeyDown}
    >
      <span className="meshy-slider-track"><span className="meshy-slider-fill" /></span>
      <span className="meshy-slider-thumb" />
    </div>
  )
}

/** An icon tool button with a tooltip. */
function Tool({ label, icon, pressed, onClick, expanded }: {
  label: string
  icon: ReactNode
  pressed?: boolean
  expanded?: boolean
  onClick(): void
}) {
  return (
    <Tooltip label={label} side="bottom" portal>
      <Button
        variant="ghost"
        size="sm"
        className="meshy-tool"
        aria-label={label}
        aria-pressed={pressed}
        aria-expanded={expanded}
        icon={icon}
        onClick={onClick}
      />
    </Tooltip>
  )
}

/** A tool that opens a small settings panel on dsh's Menu surface. */
function ToolPanel({ label, icon, align = 'start', children }: {
  label: string
  icon: ReactNode
  align?: 'start' | 'end'
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <Menu
      open={open}
      portal
      align={align}
      items={[]}
      onClose={() => setOpen(false)}
      anchor={<Tool label={label} icon={icon} expanded={open} onClick={() => setOpen((v) => !v)} />}
    >
      <div className="meshy-root meshy-pop" role="group" aria-label={label}>
        <div className="meshy-pop-head">{label}</div>
        {children}
      </div>
    </Menu>
  )
}

/** A labelled text button that opens a pick list. */
function PickMenu({ label, value, items, selectedId, onSelect, align = 'start' }: {
  label: string
  value: ReactNode
  items: { id: string; label: string; icon?: ReactNode }[]
  selectedId?: string
  onSelect(id: string): void
  align?: 'start' | 'end'
}) {
  const [open, setOpen] = useState(false)
  return (
    <Menu
      open={open}
      portal
      compact
      align={align}
      side="top"
      items={items}
      selectedId={selectedId}
      onClose={() => setOpen(false)}
      onSelect={(id: string) => {
        setOpen(false)
        onSelect(id)
      }}
      anchor={(
        <Tooltip label={label} side="top" portal>
          <button type="button" className="meshy-pick" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            {value}
            <IconChevronDownOutlineRegular size={12} />
          </button>
        </Tooltip>
      )}
    />
  )
}

// ---------------------------------------------------------------------------
// Toolbar, statistics and animation bar
// ---------------------------------------------------------------------------
function ChannelThumb({ thumb }: { thumb: string | null }) {
  return thumb ? <img src={thumb} alt="" draggable={false} /> : <span className="meshy-chan-blank" />
}

function Toolbar({ viewer, view, change, stats, setStats, width, t }: {
  viewer: Viewer
  view: ViewSettings
  change(patch: Partial<ViewSettings>): void
  stats: boolean
  setStats(on: boolean): void
  width: number
  t: T
}) {
  const channels = viewer.channels
  const unlit = view.mode === 'unlit'
  // Channel thumbnails in a row when they fit, else one picker.
  const rowFits = width >= 240 + channels.length * 30
  const current = channels.find((c) => c.id === view.channel) ?? channels[0]
  return (
    <div className="meshy-vtools" role="toolbar" aria-label={t('viewer.tools')}>
      <ToolPanel label={t('viewer.display')} icon={<IconSlidersTwoOutlineRegular size={16} />}>
        {([
          ['grid', t('viewer.grid'), view.grid, (on: boolean) => change({ grid: on })],
          ['stats', t('viewer.stats'), stats, setStats],
          ['autoRotate', t('viewer.autoRotate'), view.autoRotate, (on: boolean) => change({ autoRotate: on })],
          ['zUp', t('viewer.zUp'), view.zUp, (on: boolean) => change({ zUp: on })],
        ] as const).map(([id, label, checked, set]) => (
          <div key={id} className="meshy-pop-row">
            <span>{label}</span>
            <Switch checked={checked} label={label} onChange={set} />
          </div>
        ))}
        <div className="meshy-pop-foot">
          <Button variant="ghost" size="sm" onClick={() => viewer.reset()}>{t('viewer.reset')}</Button>
        </div>
      </ToolPanel>
      {(viewer.hasTexture || viewer.hasColor) && (
        <>
          <span className="meshy-vtools-div" aria-hidden="true" />
          <span className="meshy-vtools-group" role="group" aria-label={t('viewer.mode')}>
            {(viewer.hasTexture ? ['solid', 'unlit', 'lit'] as const : ['solid', 'lit'] as const).map((mode) => (
              <Tool
                key={mode}
                label={t(`viewer.mode.${mode}`)}
                icon={GLYPHS[mode]}
                pressed={view.mode === mode}
                onClick={() => change(mode === 'unlit' ? { mode, channel: 'baseColor' } : { mode })}
              />
            ))}
          </span>
        </>
      )}
      <span className="meshy-vtools-div" aria-hidden="true" />
      <Tool
        label={t('viewer.wireframe')}
        icon={GLYPHS.wireframe}
        pressed={view.wireframe}
        onClick={() => change({ wireframe: !view.wireframe })}
      />
      {viewer.hasSkeleton && (
        <Tool
          label={t('viewer.skeleton')}
          icon={GLYPHS.skeleton}
          pressed={view.skeleton}
          onClick={() => change({ skeleton: !view.skeleton })}
        />
      )}
      {view.mode !== 'unlit' && (
        <ToolPanel label={t('viewer.lighting')} icon={<IconLightOutlineRegular size={16} />}>
          <div className="meshy-pop-slider">
            <span>{t('viewer.lightIntensity')}</span>
            <span className="meshy-pop-value">{Math.round(view.light * 100)}%</span>
            <Slider
              value={view.light}
              min={0}
              max={2}
              step={0.05}
              label={t('viewer.lightIntensity')}
              valueText={`${Math.round(view.light * 100)}%`}
              onChange={(light) => change({ light })}
            />
          </div>
          <div className="meshy-pop-slider">
            <span>{t('viewer.lightAngle')}</span>
            <span className="meshy-pop-value">{Math.round(view.lightAngle)}°</span>
            <Slider
              value={view.lightAngle}
              min={0}
              max={360}
              step={1}
              label={t('viewer.lightAngle')}
              valueText={`${Math.round(view.lightAngle)}°`}
              onChange={(lightAngle) => change({ lightAngle })}
            />
          </div>
          <div className="meshy-pop-foot">
            <Button variant="ghost" size="sm" onClick={() => change({ light: 1, lightAngle: 159 })}>{t('viewer.lightReset')}</Button>
          </div>
        </ToolPanel>
      )}
      {channels.length > 0 && current && (
        <span className="meshy-vtools-group meshy-vtools-end" role="group" aria-label={t('viewer.channels')}>
          {rowFits ? (
            channels.map((c) => (
              <Tooltip key={c.id} label={t(`viewer.channel.${c.id}`)} side="bottom" portal>
                <button
                  type="button"
                  className="meshy-chan"
                  aria-label={t(`viewer.channel.${c.id}`)}
                  aria-pressed={unlit && view.channel === c.id}
                  onClick={() => change({ mode: 'unlit', channel: c.id })}
                >
                  <ChannelThumb thumb={c.thumb} />
                </button>
              </Tooltip>
            ))
          ) : (
            <ChannelPicker
              channels={channels}
              value={unlit ? view.channel : undefined}
              current={current}
              onSelect={(channel) => change({ mode: 'unlit', channel })}
              t={t}
            />
          )}
        </span>
      )}
    </div>
  )
}

function ChannelPicker({ channels, value, current, onSelect, t }: {
  channels: Viewer['channels']
  value?: Channel
  current: Viewer['channels'][number]
  onSelect(channel: Channel): void
  t: T
}) {
  const [open, setOpen] = useState(false)
  return (
    <Menu
      open={open}
      portal
      compact
      align="end"
      items={channels.map((c) => ({ id: c.id, label: t(`viewer.channel.${c.id}`), icon: <span className="meshy-chan-icon"><ChannelThumb thumb={c.thumb} /></span> }))}
      selectedId={value}
      onClose={() => setOpen(false)}
      onSelect={(id: string) => {
        setOpen(false)
        onSelect(id as Channel)
      }}
      anchor={(
        <Tooltip label={t('viewer.channels')} side="bottom" portal>
          <button
            type="button"
            className="meshy-chan meshy-chan-pick"
            aria-label={`${t('viewer.channels')}: ${t(`viewer.channel.${(value ? channels.find((c) => c.id === value) : current)?.id ?? current.id}`)}`}
            aria-haspopup="menu"
            aria-expanded={open}
            aria-pressed={Boolean(value)}
            onClick={() => setOpen((v) => !v)}
          >
            <ChannelThumb thumb={(channels.find((c) => c.id === value) ?? current).thumb} />
            <IconChevronDownOutlineRegular size={12} />
          </button>
        </Tooltip>
      )}
    />
  )
}

function Stats({ viewer, size, t }: { viewer: Viewer; size: number; t: T }) {
  return (
    <dl className="meshy-stats" aria-label={t('viewer.stats')}>
      <dt>{t('viewer.faces')}</dt>
      <dd>{compact(viewer.triangles)}</dd>
      <dt>{t('viewer.vertices')}</dt>
      <dd>{compact(viewer.vertices)}</dd>
      {size > 0 && (
        <>
          <dt>{t('viewer.size')}</dt>
          <dd>{fileSizeText(size)}</dd>
        </>
      )}
    </dl>
  )
}

const CLIP_KEYS: Record<string, string> = { Walking: 'viewer.clip.walking', Running: 'viewer.clip.running', Animation: 'viewer.clip.animation' }
const clipName = (clip: ClipInfo | undefined, t: T) => (clip ? (CLIP_KEYS[clip.label] ? t(CLIP_KEYS[clip.label]) : clip.label) : '')

function AnimationBar({ viewer, width, t }: { viewer: Viewer; width: number; t: T }) {
  const [state, setState] = useState<PlaybackState>(() => viewer.playback)
  const [clips, setClips] = useState<readonly ClipInfo[]>(() => viewer.clips)
  useEffect(() => {
    setState(viewer.playback)
    setClips(viewer.clips)
    return viewer.onPlayback((next) => {
      setState(next)
      setClips((prev) => (prev.length === viewer.clips.length ? prev : viewer.clips))
    })
  }, [viewer])
  if (!clips.length) return null
  const current = clips[state.clip] ?? clips[0]
  const wide = width >= 380
  return (
    <div className="meshy-anim" role="group" aria-label={t('viewer.animation')}>
      <Tooltip label={state.playing ? t('viewer.pause') : t('viewer.play')} side="top" portal>
        <Button
          variant="ghost"
          size="sm"
          aria-label={state.playing ? t('viewer.pause') : t('viewer.play')}
          icon={state.playing ? <IconPauseOutlineRegular size={16} /> : <IconPlayOutlineRegular size={16} />}
          onClick={() => viewer.setPlaying(!state.playing)}
        />
      </Tooltip>
      {clips.length > 1 ? (
        <PickMenu
          label={t('viewer.clip')}
          value={<span className="meshy-anim-name">{clipName(current, t)}</span>}
          items={clips.map((c, i) => ({ id: String(i), label: clipName(c, t) }))}
          selectedId={String(state.clip)}
          onSelect={(id) => viewer.playClip(Number(id))}
        />
      ) : (
        <span className="meshy-anim-name meshy-anim-solo">{clipName(current, t)}</span>
      )}
      <Slider
        className="meshy-anim-scrub"
        value={state.time}
        min={0}
        max={state.duration || 1}
        step={0.01}
        label={t('viewer.timeline')}
        valueText={`${clock(state.time)} / ${clock(state.duration)}`}
        onChange={(time) => viewer.seek(time)}
      />
      {wide && <span className="meshy-anim-time">{clock(state.time)} / {clock(state.duration)}</span>}
      <PickMenu
        label={t('viewer.speed')}
        align="end"
        value={<span className="meshy-anim-speed">{state.speed}×</span>}
        items={SPEEDS.map((s) => ({ id: String(s), label: `${s}×` }))}
        selectedId={String(state.speed)}
        onSelect={(id) => viewer.setSpeed(Number(id))}
      />
    </div>
  )
}

/**
 * A model (or `label`'s thing) on its way, over the stage: the pulsing logo, what is happening, and once the download
 * is past its first window, how far it has got (only the bytes so far when the size is unknown).
 */
export function ViewerLoading({ t, preparing, progress, label }: { t: T; preparing: boolean; progress?: [number, number]; label?: string }) {
  return (
    <div className="meshy-overlay" role="status">
      <Logo />
      <TextShimmer active>{preparing ? t('viewer.preparing') : label ?? t('viewer.loading')}</TextShimmer>
      {!preparing && progress && (progress[1] > WINDOW || progress[0] > WINDOW) && (
        progress[1] > 0 ? (
          <>
            <span className="meshy-progress meshy-viewer-progress">
              <span style={{ width: `${Math.min(100, (progress[0] / progress[1]) * 100)}%` }} />
            </span>
            <span className="meshy-small meshy-muted">{fileSizeText(progress[0])} / {fileSizeText(progress[1])}</span>
          </>
        ) : (
          <span className="meshy-small meshy-muted">{fileSizeText(progress[0])}</span>
        )
      )}
    </div>
  )
}

/** A model that could not be shown, why, and a way to try again. */
export function ViewerFailed({ t, error, onRetry }: { t: T; error: string; onRetry(): void }) {
  return (
    <div className="meshy-overlay" role="alert">
      <IconWarningOutlineRegular size={20} />
      <span>{t('viewer.failed')}</span>
      <span className="meshy-muted meshy-small">{error}</span>
      <Button variant="outline" size="sm" icon={<IconRefreshOutlineRegular size={14} />} onClick={onRetry}>
        {t('viewer.retry')}
      </Button>
    </div>
  )
}

type ModelAccess = {
  t: T
  taskId: string
  resource: string
  region?: Site | null
  onAvailable(): void
  /** The plan this task's `links_withheld` answer carried: it goes before the account's. */
  plan?: Plan
}

/**
 * A task model this plan does not download here (model-access.ts): why, in the plan's words, and
 * the website, where it previews for free. The upgrade is offered only when the plan is known.
 */
function ViewerWithheld({ t, taskId, resource, region, onAvailable, plan: told }: ModelAccess) {
  const activeSite = useSite()
  const site = region ?? activeSite
  const account = usePlan()
  // This task's own answer first (the plan of the profile it was made with, or a download Meshy
  // refused for it), then the account's.
  const [checked, setChecked] = useState<Plan>()
  const plan = checked ?? told ?? account
  const revision = useAuthRevision()
  const available = useRef(onAvailable)
  available.current = onAvailable
  useEffect(() => {
    // Re-read only the selected task on return from checkout. Never request a counted download.
    setChecked(undefined)
    const abort = new AbortController()
    let pending = false
    const check = async () => {
      if (document.hidden || pending) return
      pending = true
      try {
        const query = new URLSearchParams({ task: taskId, resource, access: '1' })
        const { status, data } = await api(`meshy.model?${query}`, undefined, abort.signal)
        if (abort.signal.aborted) return
        if (status === 200) {
          setChecked(planFrom(data))
          readPlan(true)
        }
        if (data.available) available.current()
      } catch {
        // Keep the web preview available while offline.
      } finally {
        pending = false
      }
    }
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', check)
    return () => {
      abort.abort()
      window.removeEventListener('focus', check)
      document.removeEventListener('visibilitychange', check)
    }
  }, [taskId, resource, revision])
  // Nothing about the plan until it is read, so a plan that downloads the model never flashes this.
  if (!plan) return <ViewerLoading t={t} preparing={false} />
  const shown = withheldCase(plan)
  return (
    <div className="meshy-overlay meshy-access" role="status">
      <strong>{t(`viewer.withheld.${shown}`)}</strong>
      {shown !== 'unknown' && (
        <>
          <a className="meshy-accent" href={siteUrl(site, '/pricing')} target="_blank" rel="noreferrer">
            {t(shown === 'starter' ? 'viewer.upgradePro' : 'viewer.upgrade')} <IconRightUpOutlineRegular size={14} />
          </a>
          <span className="meshy-muted meshy-small">{t(`viewer.withheld.${shown}.hint`)}</span>
        </>
      )}
      <a href={modelPreviewUrl(site, taskId)} target="_blank" rel="noreferrer">
        {t('viewer.previewOnline')} <IconRightUpOutlineRegular size={14} />
      </a>
    </div>
  )
}

/** A task model the sign-in has no access to download: the way to sign in again, after which the stage tries again. */
function ViewerSignIn({ t }: { t: T }) {
  return (
    <div className="meshy-overlay meshy-access" role="status">
      <strong>{t('viewer.downloadAuth')}</strong>
      <span className="meshy-muted meshy-small">{t('viewer.downloadAuth.hint')}</span>
      <button type="button" className="meshy-accent" onClick={askSignIn}>{t('viewer.downloadAuth.action')}</button>
    </div>
  )
}

/** The same on a stage of its own, for a withheld model the plan does not download (or not yet known to). */
export function WithheldStage(props: ModelAccess) {
  return (
    <div className="meshy-root meshy-viewer">
      <div className="meshy-canvas">
        <ViewerWithheld {...props} />
      </div>
    </div>
  )
}

/** Load failures in the user's terms; the raw message only when nothing better is known. */
export function viewerError(err: unknown, t: T): string {
  if (err instanceof TooLarge) return t('viewer.tooLarge', { size: fileSizeText(err.size), limit: fileSizeText(MAX_GLB) })
  const message = String((err as Error)?.message ?? err)
  if (/draco/i.test(message)) return t('viewer.draco')
  if (/3MF is too large/i.test(message)) return t('viewer.threeMfTooLarge')
  if (/invalid zip|3MF has no/i.test(message)) return t('viewer.threeMfCorrupt')
  if (/\b(404|410)\b|not found|expired/i.test(message)) return t('viewer.gone')
  if (/HTTP 5\d\d|network|failed to fetch|timeout/i.test(message)) return t('viewer.network')
  if (/Unsupported model format/i.test(message)) return t('viewer.unsupported')
  if (/glTF|GLB|JSON|Unexpected|magic/i.test(message)) return t('viewer.corrupt')
  return message
}

// ---------------------------------------------------------------------------
// StageViewer
// ---------------------------------------------------------------------------
export function StageViewer({
  source,
  revision = 0,
  variants = [],
  task,
  t,
  onLoaded,
  onFailed,
  onModel,
  region,
  showSize = true,
  className = '',
}: {
  source: ModelSource
  revision?: number
  /** GLB variants of the task the model comes from; their animation clips are offered too. */
  variants?: readonly string[]
  /** That task, when `source` is a saved file rather than the task itself. */
  task?: { resource: string; taskId: string }
  t: T
  onLoaded?: (version?: string) => void
  onFailed?: () => void
  /** What the loaded model turned out to be (a walk cycle saved under any name is still animated). */
  onModel?: (info: { animated: boolean }) => void
  region?: Site | null
  showSize?: boolean
  className?: string
}) {
  const root = useRef<HTMLDivElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const width = useWidth(root)
  const [viewer, setViewer] = useState<Viewer>()
  const [view, setView] = useState<ViewSettings>()
  const [stats, setStatsState] = useState(remembered.stats)
  const [error, setError] = useState<string>()
  const [withheld, setWithheld] = useState<{ taskId: string; plan: Plan }>()
  const [signIn, setSignIn] = useState(false)
  const [size, setSize] = useState(0)
  const [progress, setProgress] = useState<[number, number]>()
  const [preparing, setPreparing] = useState(false)
  const [retry, setRetry] = useState(0)

  const sourceKey =
    source.kind === 'address'
      ? `addr:${source.address}`
      : source.kind === 'file'
        ? `file:${source.sessionId}:${source.file}`
        : source.kind === 'work' || source.kind === 'film'
          ? `${source.kind}:${source.work}:${source.site}`
          : `task:${source.resource}:${source.taskId}:${source.variant ?? ''}`
  const clipTask = task ?? (source.kind === 'task' ? { resource: source.resource, taskId: source.taskId } : undefined)
  const clipKey = clipTask ? `${clipTask.resource}:${clipTask.taskId}:${variants.join(',')}` : ''

  useEffect(() => {
    const el = host.current
    if (!el) return
    const abort = new AbortController()
    let mounted: Viewer | undefined
    setError(undefined)
    setWithheld(undefined)
    setSignIn(false)
    setViewer(undefined)
    setView(undefined)
    setProgress(undefined)
    setPreparing(false)
    const initial: Partial<ViewSettings> = {}
    if (remembered.light !== undefined) initial.light = remembered.light
    if (remembered.lightAngle !== undefined) initial.lightAngle = remembered.lightAngle
    const zUp = rememberedZUp(upKeyOf(source))
    if (zUp !== undefined) initial.zUp = zUp
    // An OBJ's MTL and textures sit next to it in the workspace.
    const origin = sourceFile(source)
    const related: RelatedReader | undefined = origin
      ? async (ref) => {
        try {
          const file = relatedPath(origin.path, ref)
          return (await fetchModelBytes({ kind: 'file', sessionId: origin.sessionId, file }, abort.signal)).data
        } catch {
          return null
        }
      }
      : undefined
    fetchModelBytes(source, abort.signal, (read, total) => setProgress([read, total]))
      .then(async ({ data, version }) => {
        if (abort.signal.aborted) return
        setPreparing(true)
        const mod = await loadViewer()
        const v = await mod.mountViewer(el, data, initial, { related })
        if (abort.signal.aborted) {
          v.dispose()
          return
        }
        mounted = v
        setSize(data.byteLength)
        setView(v.view)
        setViewer(v)
        onLoaded?.(version)
        onModel?.({ animated: v.animated })
        // A still for tiles that have no thumbnail of their own.
        const keys = [
          source.kind === 'file' ? snapshotKey({ sessionId: source.sessionId, file: source.file }) : undefined,
          clipTask ? snapshotKey(clipTask) : undefined,
        ]
        if (keys.some(Boolean)) {
          const still = v.snapshot()
          if (still) saveSnapshot(keys, still)
        }
        // The task's other animated GLBs only lend their clips; one at a time keeps memory flat.
        for (const extra of extraClips(source, clipTask, variants)) {
          if (abort.signal.aborted) return
          try {
            const bytes = await fetchModelBytes(extra.source, abort.signal)
            if (abort.signal.aborted) return
            await v.addClips(bytes.data, extra.label)
          } catch {
            // An expired or missing variant just leaves its clip out.
          }
        }
      })
      .catch((err) => {
        if (abort.signal.aborted) return
        const taskId = err instanceof LinksWithheld ? err.taskId ?? clipTask?.taskId : undefined
        if (err instanceof LinksWithheld && taskId) setWithheld({ taskId, plan: err.plan })
        else if (err instanceof DownloadAuth) setSignIn(true)
        else setError(viewerError(err, t))
        onFailed?.()
      })
    return () => {
      abort.abort()
      mounted?.dispose()
    }
  }, [sourceKey, revision, clipKey, retry])

  // Another sign-in may download what this one could not.
  const authRev = useAuthRevision()
  useEffect(() => {
    if (withheld || signIn || error) setRetry((n) => n + 1)
  }, [authRev])

  const change = (patch: Partial<ViewSettings>) => {
    if (!viewer) return
    if (patch.zUp !== undefined) rememberZUp(upKeyOf(source), patch.zUp, defaultZUp(viewer.format))
    const next = viewer.setView(patch)
    if (patch.light !== undefined) remembered.light = next.light
    if (patch.lightAngle !== undefined) remembered.lightAngle = next.lightAngle
    setView(next)
  }
  const setStats = (on: boolean) => {
    remembered.stats = on
    setStatsState(on)
  }

  return (
    <div ref={root} className={`meshy-root meshy-viewer ${className}`}>
      <div className="meshy-vtools-slot">
        {viewer && view && (
          <Toolbar viewer={viewer} view={view} change={change} stats={stats} setStats={setStats} width={width} t={t} />
        )}
      </div>
      <div className="meshy-canvas">
        <div ref={host} className="meshy-stage" role="img" aria-label={t('viewer.title')} />
        {!viewer && !error && !withheld && !signIn && <ViewerLoading t={t} preparing={preparing} progress={progress} />}
        {withheld && (
          <ViewerWithheld
            t={t}
            taskId={withheld.taskId}
            resource={clipTask?.resource ?? 'model'}
            region={region}
            plan={withheld.plan}
            onAvailable={() => setRetry((n) => n + 1)}
          />
        )}
        {signIn && <ViewerSignIn t={t} />}
        {error && <ViewerFailed t={t} error={error} onRetry={() => setRetry((n) => n + 1)} />}
        {viewer && stats && <Stats viewer={viewer} size={showSize ? size : 0} t={t} />}
        {viewer && <AnimationBar viewer={viewer} width={width} t={t} />}
      </div>
    </div>
  )
}
