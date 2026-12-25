// The right-sidebar Meshy Studio tab (a type-aware stage over a Models / Images gallery) and the
// 3D model preview, which opens its model in the Studio. The 3D stage itself is in
// stage.tsx.
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  Button, ImageLightbox, Menu, SegmentedTabs, StateDot, TextShimmer, Tooltip,
  IconChevronDownOutlineRegular, IconDownloadOutlineRegular, IconEditOutlineRegular,
  IconPlayOutlineRegular, IconRefreshOutlineRegular, IconRightUpOutlineRegular, IconWarningOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives'
import {
  insertPrompt, Logo, MeshyGlyph, openFileTab, openStudio, rememberStudioPane, snapshotKey,
  useHasActiveTask, usePlan, useSessionData, useSnapshot, useWorkspaceImage,
  TASKS_ID, TASKS_KIND,
  type ModelSource, type StudioTarget,
} from './common.tsx'
import { ENTRIES, handOff, handOffNotice, MOTION_VIDEO, NoticeToast, putInChat, type Entry, type Notice } from './handoff.tsx'
import { detectLocale, type T } from './locales.ts'
import { extensionOf, MODEL_EXTENSIONS, STUDIO_EXTENSIONS } from './formats.ts'
import { modelAccess } from './model-access.ts'
import { glyph, StageViewer, WithheldStage } from './stage.tsx'
import {
  actionPrompt, agoText, assetsOf, displayPath, findAsset, motionLabel, motionLead, motionWithoutModel, sessionFileOf,
  type ActionKind, type Asset, type AssetKind, type InputActions, type Motion,
} from './workbench.ts'

export { StageViewer, TASKS_ID, TASKS_KIND }

/** Remote thumbnails outlive the API's 3-day asset retention by a margin we do not count on. */
const REMOTE_FRESH_MS = 60 * 3600_000

type InputHook = <V>(select: (s: { draft: string; phase: string }) => V) => V
type TabInfo = {
  panel?: { id?: string; isFloating?: boolean }
  tab?: {
    contentId?: string
    visible?: boolean
    signal?: AbortSignal
    navigation?: { params?: { target?: StudioTarget } | null; revision?: number }
    actions?: { openResource?(address: string, options?: { preferNewPane?: boolean }): void }
  }
}

/** Whether an element is narrower than `width` (follows pane resizes). */
function useNarrow(ref: { current: HTMLElement | null }, width: number): boolean {
  const [narrow, setNarrow] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => setNarrow(entry.contentRect.width < width))
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref, width])
  return narrow
}

/** The composer bridge for one session-scoped slot: its input actions and whether the draft is empty. */
function useComposer(inputActions: unknown, useInput?: InputHook) {
  const draftEmpty = useInput ? useInput((s) => !s.draft.trim()) : undefined
  const ref = useRef(draftEmpty)
  ref.current = draftEmpty
  return (prompt: string) => insertPrompt(prompt, { inputActions: inputActions as InputActions | undefined, draftEmpty: ref.current })
}

/** Tell the Studio opener which pane holds this chat's Studio, so a second open reveals it there. */
function useStudioPane(sessionId: string | undefined, info: TabInfo | undefined) {
  const paneId = info?.panel?.id
  const signal = info?.tab?.signal
  useEffect(() => rememberStudioPane(sessionId, paneId, signal), [sessionId, paneId, signal])
}

// ---------------------------------------------------------------------------
// Studio pieces
// ---------------------------------------------------------------------------
/** A thumbnail that falls back to the Meshy glyph when it is missing or no longer served. */
function Thumb({ src, size = 18, name }: { src?: string | null; size?: number; name?: string }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [src])
  if (!src || failed) {
    return (
      <>
        <MeshyGlyph size={size} />
        {name && <span className="meshy-tile-name">{name}</span>}
      </>
    )
  }
  return <img src={src} alt="" loading="lazy" draggable={false} onError={() => setFailed(true)} />
}

/** An image asset's best source: the saved workspace file, else the API's (expiring) URL. */
function useAssetImage(sessionId: string | undefined, asset: Asset, preferLocal: boolean): string | undefined {
  const remoteFresh = Boolean(asset.thumbnail) && Date.now() - asset.at < REMOTE_FRESH_MS
  // A file several tasks saved to holds only the last one's output: trust the API's copy then.
  const local = (preferLocal && !asset.shared) || !remoteFresh
  return useWorkspaceImage(sessionId, local ? asset.file : null, remoteFresh ? asset.thumbnail : null)
}

function ImageStage({ sessionId, asset, t }: { sessionId?: string; asset: Asset; t: T }) {
  const src = useAssetImage(sessionId, asset, true)
  const [zoom, setZoom] = useState(false)
  if (!src) {
    return (
      <div className="meshy-overlay">
        <MeshyGlyph size={24} />
        <span className="meshy-small">{t('studio.imageMissing')}</span>
      </div>
    )
  }
  return (
    <>
      <button type="button" className="meshy-image" aria-label={t('studio.zoom')} onClick={() => setZoom(true)}>
        <img src={src} alt={asset.title} draggable={false} />
      </button>
      {zoom && (
        <ImageLightbox
          src={src}
          alt={asset.title}
          labels={{ dialog: asset.title, close: t('close') }}
          onClose={() => setZoom(false)}
        />
      )}
    </>
  )
}

function PendingStage({ sessionId, asset, t }: { sessionId?: string; asset: Asset; t: T }) {
  const pct = asset.progress
  // An image create shows the user's own picture behind its progress, else the API's thumbnail.
  const input = useWorkspaceImage(sessionId, asset.input)
  return (
    <div className="meshy-pending">
      {input
        ? <img className="meshy-pending-bg" src={input} alt="" aria-hidden="true" data-input="" />
        : asset.thumbnail && <img className="meshy-pending-bg" src={asset.thumbnail} alt="" aria-hidden="true" />}
      <div className="meshy-pending-card">
        <Logo />
        <TextShimmer active>
          {pct ? t('studio.generatingPct', { pct }) : t('studio.queued')}
        </TextShimmer>
        <span className="meshy-progress" data-indeterminate={pct ? undefined : ''}>
          <span style={{ width: `${pct ?? 0}%` }} />
        </span>
        <span className="meshy-xs meshy-muted">{t('studio.background')}</span>
      </div>
    </div>
  )
}

/**
 * A motion clip with no GLB to play (text to motion's FBX or BVH carries a skeleton alone): what it
 * is, and that it shows once it is put on a character, the toolbar's lead step.
 */
function MotionStage({ asset, locale, t }: { asset: { resource?: string | null; motion?: Motion | null }; locale: 'en' | 'zh'; t: T }) {
  return (
    <div className="meshy-overlay">
      <IconPlayOutlineRegular size={20} />
      <span className="meshy-name">{motionLabel(asset, locale)}</span>
      <span className="meshy-small meshy-muted">{t('motion.note')}</span>
    </div>
  )
}

function FailedStage({ asset, t }: { asset: Asset; t: T }) {
  return (
    <div className="meshy-overlay" role="alert">
      <IconWarningOutlineRegular size={20} />
      <span>{asset.phase === 'canceled' ? t('studio.canceled') : t('studio.failed')}</span>
      {asset.error && <span className="meshy-small meshy-muted">{asset.error}</span>}
    </div>
  )
}

function Tile({ sessionId, asset, current, onSelect, t }: {
  sessionId?: string
  asset: Asset
  current: boolean
  onSelect(): void
  t: T
}) {
  const image = useAssetImage(sessionId, asset, false)
  const still = useSnapshot(
    snapshotKey({ resource: asset.resource, taskId: asset.taskId }),
    snapshotKey({ sessionId, file: asset.file }),
  )
  // A running image create shows the picture it started from until the API has one.
  const input = useWorkspaceImage(sessionId, asset.phase === 'active' ? asset.input : null)
  const src = asset.kind === 'image' ? image : asset.thumbnail ?? still ?? input
  const label = [asset.title, asset.animated ? t('studio.animated') : null, t(`sidebar.status.${asset.phase}`)].filter(Boolean).join(' · ')
  return (
    <Tooltip label={asset.title} side="top" portal>
      <button type="button" className="meshy-tile" aria-current={current} aria-label={label} onClick={onSelect}>
        <Thumb src={src} name={asset.phase === 'done' ? asset.title : undefined} />
        {asset.phase === 'active' && (
          <>
            <span className="meshy-tile-state">{asset.progress ? `${asset.progress}%` : <StateDot state="ongoing" size={10} />}</span>
            <span className="meshy-progress" data-indeterminate={asset.progress ? undefined : ''}>
              <span style={{ width: `${asset.progress ?? 0}%` }} />
            </span>
          </>
        )}
        {(asset.phase === 'failed' || asset.phase === 'canceled') && (
          <span className="meshy-tile-state" data-err={asset.phase === 'failed' || undefined}>
            <IconWarningOutlineRegular size={14} />
          </span>
        )}
        {asset.animated && asset.phase === 'done' && (
          <span className="meshy-tile-badge" aria-hidden="true"><IconPlayOutlineRegular size={10} /></span>
        )}
      </button>
    </Tooltip>
  )
}

/** A Studio step: a request for the agent, opening the file, an export, or a motion from a picked video. */
type ActionId = ActionKind | 'open' | 'motionVideo' | `export:${string}`
const isActionKind = (id: string): id is ActionKind => id !== 'open' && id !== 'motionVideo' && !id.startsWith('export:')

/** The 3D print menu: the whole preparation, then each step on its own, then the slicer. */
const PRINT_MENU: readonly (ActionKind | 'separator')[] = [
  'print', 'separator', 'printCheck', 'printRepair', 'multiColor', 'splitParts', 'resize', 'separator', 'slicer',
]
/** The rig menu: the skeleton the model takes, a humanoid's with finger bones or a four-legged animal's. */
const RIG_MENU: readonly ActionKind[] = ['rigBiped', 'rigQuadruped']
type Tool = ActionKind | 'printMenu' | 'rigMenu'

/** A model that only exists as a print file: no GLB, so Meshy's mesh tools cannot take it. */
function isPrintFile(asset: Asset): boolean {
  // A task with a GLB is a model, whatever else it saved.
  if (asset.variants.length > 0 || asset.formats.includes('glb')) return false
  return asset.file ? /\.3mf$/i.test(asset.file) : asset.formats.includes('3mf')
}

/** Glyphs for the Studio's next steps that the host's icon set has none for. */
const TOOL_GLYPHS: Partial<Record<ActionKind | 'rig', ReactNode>> = {
  refine: glyph(<><path d="M13 3 7.6 8.4" /><path d="M7.6 8.4c-1.6-.4-3.4.7-3.4 2.6 0 .9-.6 1.6-1.4 1.9 2.4.9 5.6-.2 5.6-2.8z" /></>),
  retexture: glyph(<><path d="M13 3 7.6 8.4" /><path d="M7.6 8.4c-1.6-.4-3.4.7-3.4 2.6 0 .9-.6 1.6-1.4 1.9 2.4.9 5.6-.2 5.6-2.8z" /></>),
  remesh: glyph(<><path d="M2.5 13.5h11L8 2.5z" /><path d="M5.25 8h5.5M8 13.5 5.25 8M8 13.5 10.75 8" /></>),
  // An unfolded cube: the net UVs are laid out on.
  uvUnwrap: glyph(<><path d="M6 2.5h4v4h3.5v3H10v4H6v-4H2.5v-3H6z" /><path d="M6 6.5h4v3H6" /></>),
  print: glyph(<><path d="M4.5 6V2.5h7V6" /><rect x="2.5" y="6" width="11" height="5" rx="1" /><path d="M5 9.5h6v4H5z" /></>),
  // Stacked layers: what a slicer makes of a model.
  slicer: glyph(<><path d="M8 2.5 13.5 5 8 7.5 2.5 5z" /><path d="M2.5 8 8 10.5 13.5 8M2.5 11 8 13.5 13.5 11" /></>),
  // A figure: the rig menu's glyph.
  rig: glyph(<><circle cx="8" cy="3.4" r="1.4" /><path d="M8 4.8v4.7M8 9.5l-2.5 4M8 9.5l2.5 4M4.3 6.6 8 7.1l3.7-.5" /></>),
  animate: <IconPlayOutlineRegular size={16} />,
  // A motion clip going onto a character: the figure, with the clip's play mark beside it.
  applyMotion: glyph(<><circle cx="5.5" cy="3.4" r="1.4" /><path d="M5.5 4.8v4.7M5.5 9.5l-2 4M5.5 9.5l2 4M2.5 6.6l3 .5 3-.5" /><path d="M10.5 5.5v5l3.5-2.5z" /></>),
  imageTo3d: glyph(<><path d="M8 2.5l5 2.75v5.5L8 13.5l-5-2.75v-5.5z" /><path d="M3 5.25 8 8l5-2.75M8 8v5.5" /></>),
  editImage: <IconEditOutlineRegular size={16} />,
}

/** One icon tool of the Studio toolbar, named by its tooltip. */
function ToolButton({ label, icon, onClick }: { label: string; icon: ReactNode; onClick(): void }) {
  return (
    <Tooltip label={label} side="top" portal>
      <Button variant="ghost" size="sm" aria-label={label} icon={icon} onClick={onClick} />
    </Tooltip>
  )
}

/**
 * A menu button over dsh's Menu: labelled, or a toolbar glyph with a caret. `accent` makes it the
 * toolbar's lime lead step, labelled unless `compact` (a narrow toolbar), opening from its start.
 */
function MenuButton({ label, icon, items, onSelect, accent = false, compact = false }: {
  label: string
  icon?: ReactNode
  items: ({ id: string; label: string; disabled?: boolean } | { type: 'separator' })[]
  onSelect(id: string): void
  accent?: boolean
  compact?: boolean
}) {
  const [open, setOpen] = useState(false)
  if (!items.length) return null
  const anchor = accent ? (
    compact ? (
      <Button size="sm" className="meshy-accent meshy-tool-menu" aria-label={label} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {icon}
        <IconChevronDownOutlineRegular size={10} />
      </Button>
    ) : (
      <Button size="sm" className="meshy-accent" icon={icon} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span>{label}</span>
        <IconChevronDownOutlineRegular size={12} />
      </Button>
    )
  ) : icon ? (
    <Button variant="ghost" size="sm" aria-label={label} aria-expanded={open} className="meshy-tool-menu" onClick={() => setOpen((v) => !v)}>
      {icon}
      <IconChevronDownOutlineRegular size={10} />
    </Button>
  ) : (
    <Button variant="outline" size="sm" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
      <span>{label}</span>
      <IconChevronDownOutlineRegular size={12} />
    </Button>
  )
  return (
    <Menu
      open={open}
      anchor={anchor}
      items={items}
      align={accent ? 'start' : 'end'}
      portal
      compact
      onClose={() => setOpen(false)}
      onSelect={(id: string) => {
        setOpen(false)
        onSelect(id)
      }}
    />
  )
}

// ---------------------------------------------------------------------------
// Right-sidebar tab
// ---------------------------------------------------------------------------
export function MeshyTabTitle(props: { sessionId?: string; useTabInfo?: () => TabInfo; t: T }) {
  useStudioPane(props.sessionId, props.useTabInfo?.())
  const active = useHasActiveTask(props.sessionId)
  return (
    <span className="meshy-root meshy-tab-title">
      <span>{props.t('sidebar.title')}</span>
      {active && <StateDot state="ongoing" size={10} />}
    </span>
  )
}

export function MeshyStudioTab(props: {
  sessionId?: string
  useTabInfo?: () => TabInfo
  inputActions?: unknown
  useInput?: InputHook
  t: T
}) {
  const { t, sessionId } = props
  const locale = detectLocale(t)
  const info = props.useTabInfo?.()
  useStudioPane(sessionId, info)
  const compose = useComposer(props.inputActions, props.useInput)
  const data = useSessionData(sessionId)
  // Workspace files opened in the Studio explicitly (the `.glb` preview's menu, other plugins).
  const [include, setInclude] = useState<ReadonlySet<string>>(() => new Set())
  const assets = useMemo(
    () => assetsOf(data.tasks, data.models, locale, { include }),
    [data.tasks, data.models, locale, include],
  )
  const [segment, setSegment] = useState<AssetKind>()
  const [selectedKey, setSelectedKey] = useState<string>()
  const [wanted, setWanted] = useState<StudioTarget | null>(null)
  const [toast, setToast] = useState<Notice>()
  // Assets the viewer found to be rigged or animated, whatever their file is called.
  const [rigged, setRigged] = useState<ReadonlySet<string>>(() => new Set())
  const root = useRef<HTMLDivElement>(null)
  const narrow = useNarrow(root, 320)

  // Navigation params (`openTab('meshy', { params: { target } })`) select an asset once it is known.
  const navigation = info?.tab?.navigation
  useEffect(() => {
    const target = navigation?.params?.target
    if (!target || !(target.taskId || target.file)) return
    if (target.file && !target.taskId) {
      const rel = displayPath(target.file)
      setInclude((prev) => (prev.has(rel) ? prev : new Set([...prev, rel])))
    }
    setWanted(target)
  }, [navigation?.revision])
  useEffect(() => {
    if (!wanted) return
    const hit = findAsset(assets, wanted)
    if (!hit) return
    setSegment(hit.kind)
    setSelectedKey(hit.key)
    setWanted(null)
  }, [wanted, assets])

  const kind: AssetKind = segment ?? assets[0]?.kind ?? 'model'
  const list = assets.filter((a) => a.kind === kind)
  const current = list.find((a) => a.key === selectedKey) ?? list.find((a) => a.phase === 'done') ?? list[0]
  // A model without links shows here only on a plan that downloads it uncounted (model-access.ts).
  const access = modelAccess(current?.withheld, usePlan(Boolean(current?.withheld)))

  const notify = (text: string, warn = false) => setToast({ text, warn })
  const startEntry = async (entry: Entry | undefined) => {
    if (!entry) return
    if (!sessionId) {
      notify(t('entry.noChat'), true)
      return
    }
    const result = await handOff(sessionId, entry, locale, t, { onSaving: () => notify(t('entry.uploading')) })
    const notice = handOffNotice(result, t)
    if (notice) setToast(notice)
  }
  const entryItems = ENTRIES.map((e) => ({ id: e.id, label: t(`entry.${e.id}`) }))
  const runAction = async (id: ActionId) => {
    if (!current || !sessionId || access !== 'open') return
    if (id === 'open') {
      if (current.file && openFileTab(sessionId, current.file, info?.tab?.actions?.openResource)) return
      notify(t('studio.openFailed'), true)
      return
    }
    // A motion from a video: the user picks it, it is saved under meshy_input/, and the request
    // names it and the character, as the New menu's image entries do.
    if (id === 'motionVideo') {
      const target = { taskId: current.taskId, resource: current.resource, file: current.file, title: current.title }
      const result = await handOff(sessionId, MOTION_VIDEO, locale, t, { onSaving: () => notify(t('entry.uploadingVideo')), target })
      const notice = handOffNotice(result, t, MOTION_VIDEO)
      if (notice) setToast(notice)
      return
    }
    // Every next step, export included, is a request for the agent, never a call from here.
    const format = id.startsWith('export:') ? id.slice('export:'.length) : undefined
    const prompt = actionPrompt(isActionKind(id) ? id : 'export', {
      taskId: current.taskId, resource: current.resource, file: current.file, title: current.title, format,
    }, locale)
    const result = await compose(prompt)
    if (result === 'composer') notify(t('sidebar.composerAdded'))
    else if (result === 'copied') notify(t('sidebar.composerCopied'))
  }

  // The toolbar over the stage, after Meshy's workspace: a lime lead step when there is an
  // obvious next one, then groups of icon tools (texture, mesh, UVs | print, rig | export, open).
  // A print file (a multi-color 3MF, say) has no mesh to work on: it goes to the slicer. A rigged
  // character's lead is its next motion, a menu unless it is known to be a four-legged animal. A
  // motion clip has no mesh either: its lead puts it on a character.
  let lead: ActionKind | undefined
  let leadMenu: readonly ActionId[] | undefined
  let groups: Tool[][] = []
  const animated = Boolean(current && (current.animated || rigged.has(current.key)))
  const done = current?.phase === 'done' && access === 'open'
  const printFile = Boolean(done && current.kind === 'model' && !animated && isPrintFile(current))
  if (done && current.kind === 'model' && current.motion) {
    lead = 'applyMotion'
  } else if (done && current.kind === 'model' && animated) {
    const next = motionLead(current.rigType)
    if (next === 'animate') lead = next
    else leadMenu = next
  } else if (printFile) {
    groups = [['slicer']]
  } else if (done && current.kind === 'model') {
    if (current.stage === 'preview') lead = 'refine'
    groups = [[...(lead ? [] : ['retexture' as const]), 'remesh', 'uvUnwrap'], ['printMenu', 'rigMenu']]
  } else if (done && current.kind === 'image') {
    lead = 'imageTo3d'
    groups = [['editImage']]
  }
  const formats = done && current.kind === 'model' ? current.formats : []
  const exportable = done && current.kind === 'model'
  const openable = done && Boolean(current.file)
  const tail = exportable || openable
  const hasToolbar = Boolean(lead || leadMenu || groups.length || tail)

  // The API does not say which model made a 3D result, so the line under the title is its time;
  // a motion clip's type and length come first.
  const meta = current ? [current.motion ? motionLabel(current, locale) : null, agoText(current.at, Date.now(), locale)].filter(Boolean) : []

  const stageSource: ModelSource | undefined =
    current?.kind === 'model' && current.phase === 'done' && sessionId
      // A task whose only saved file is a picture (its thumbnail) shows its model, not the picture.
      ? current.file && MODEL_EXTENSIONS.includes(extensionOf(current.file))
        ? { kind: 'file', sessionId, file: current.file }
        : current.taskId && current.resource
          ? { kind: 'task', resource: current.resource, taskId: current.taskId }
          : undefined
      : undefined

  return (
    <div ref={root} className="meshy-root meshy-studio">
      <div className="meshy-studio-head">
        <SegmentedTabs
          size="sm"
          label={t('studio.kind')}
          value={kind}
          onChange={(value: string) => {
            setSegment(value as AssetKind)
            setSelectedKey(undefined)
          }}
          items={[
            { value: 'model', label: t('studio.models') },
            { value: 'image', label: t('studio.images') },
          ]}
        />
        <span className="meshy-spacer" />
        <MenuButton
          label={t('entry.new')}
          items={entryItems}
          onSelect={(id) => { void startEntry(ENTRIES.find((e) => e.id === id)) }}
        />
        <Tooltip label={t('refresh')} side="bottom" portal>
          <Button
            variant="ghost"
            size="sm"
            aria-label={t('refresh')}
            disabled={data.loading}
            icon={<IconRefreshOutlineRegular size={14} />}
            onClick={data.refresh}
          />
        </Tooltip>
      </div>

      {!current ? (
        <div className="meshy-empty">
          {data.loaded && data.failed && !assets.length ? (
            <>
              <IconWarningOutlineRegular size={20} />
              <span className="meshy-name">{t('studio.loadFailed')}</span>
              <Button variant="outline" size="sm" icon={<IconRefreshOutlineRegular size={14} />} onClick={data.refresh}>
                {t('viewer.retry')}
              </Button>
            </>
          ) : data.loaded ? (
            <>
              <MeshyGlyph size={28} />
              <span className="meshy-name">{kind === 'image' ? t('studio.emptyImages') : t('studio.emptyModels')}</span>
              <span className="meshy-small meshy-muted">{kind === 'image' ? t('studio.emptyImagesHint') : t('studio.emptyModelsHint')}</span>
              <div className="meshy-entries" role="list" aria-label={t('entry.newHint')}>
                {ENTRIES.map((e) => (
                  <div key={e.id} role="listitem">
                    <button type="button" className="meshy-entry" onClick={() => { void startEntry(e) }}>
                      <span className="meshy-entry-label">{t(`entry.${e.id}`)}</span>
                      <span className="meshy-xs meshy-muted">{t(`entry.${e.id}.detail`)}</span>
                    </button>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <TextShimmer active>{t('studio.loading')}</TextShimmer>
          )}
        </div>
      ) : (
        <>
          <div className="meshy-studio-stage">
            {current.phase === 'active' ? (
              <PendingStage sessionId={sessionId} asset={current} t={t} />
            ) : current.phase !== 'done' ? (
              <FailedStage asset={current} t={t} />
            ) : current.kind === 'image' ? (
              <ImageStage sessionId={sessionId} asset={current} t={t} />
            ) : access !== 'open' && current.taskId ? (
              <WithheldStage t={t} taskId={current.taskId} resource={current.resource ?? 'model'} region={current.region} onAvailable={data.refresh} />
            ) : motionWithoutModel(current) ? (
              <MotionStage asset={current} locale={locale} t={t} />
            ) : stageSource ? (
              <StageViewer
                source={stageSource}
                variants={current.variants}
                task={current.taskId && current.resource ? { resource: current.resource, taskId: current.taskId } : undefined}
                t={t}
                region={current.region}
                showSize={false}
                onModel={({ animated: found }) => {
                  const key = current.key
                  if (found !== rigged.has(key)) {
                    setRigged((prev) => {
                      const next = new Set(prev)
                      if (found) next.add(key)
                      else next.delete(key)
                      return next
                    })
                  }
                }}
              />
            ) : (
              <FailedStage asset={{ ...current, error: t('studio.noModel') }} t={t} />
            )}
            {hasToolbar && (
              <div className="meshy-studio-toolbar" role="toolbar" aria-label={t('studio.actions')}>
                {lead && (
                  narrow ? (
                    <Tooltip label={t(`action.${lead}`)} side="top" portal>
                      <Button size="sm" className="meshy-accent" aria-label={t(`action.${lead}`)} icon={TOOL_GLYPHS[lead]} onClick={() => { void runAction(lead!) }} />
                    </Tooltip>
                  ) : (
                    <Button size="sm" className="meshy-accent" icon={TOOL_GLYPHS[lead]} onClick={() => { void runAction(lead!) }}>
                      {t(`action.${lead}`)}
                    </Button>
                  )
                )}
                {leadMenu && (
                  <MenuButton
                    label={t('action.animate')}
                    icon={TOOL_GLYPHS.animate}
                    accent
                    compact={narrow}
                    items={leadMenu.map((step) => ({ id: step, label: t(`action.${step}`) }))}
                    onSelect={(step) => { void runAction(step as ActionId) }}
                  />
                )}
                {groups.map((group, i) => (
                  <Fragment key={group.join()}>
                    {(lead || leadMenu || i > 0) && <span className="meshy-toolbar-divider" />}
                    {group.map((id) => id === 'printMenu' ? (
                      <MenuButton
                        key={id}
                        label={t('action.printMenu')}
                        icon={TOOL_GLYPHS.print}
                        items={PRINT_MENU.map((step) => step === 'separator' ? { type: 'separator' as const } : { id: step, label: t(`action.${step}`) })}
                        onSelect={(step) => { void runAction(step as ActionId) }}
                      />
                    ) : id === 'rigMenu' ? (
                      <MenuButton
                        key={id}
                        label={t('action.rig')}
                        icon={TOOL_GLYPHS.rig}
                        items={RIG_MENU.map((step) => ({ id: step, label: t(`action.${step}`) }))}
                        onSelect={(step) => { void runAction(step as ActionId) }}
                      />
                    ) : (
                      <ToolButton key={id} label={t(`action.${id}`)} icon={TOOL_GLYPHS[id]} onClick={() => { void runAction(id) }} />
                    ))}
                  </Fragment>
                ))}
                {tail && (lead || leadMenu || groups.length > 0) && <span className="meshy-toolbar-divider" />}
                {exportable && (
                  <MenuButton
                    label={t('studio.export')}
                    icon={<IconDownloadOutlineRegular size={16} />}
                    items={[
                      // The formats the task already has download as they are; anything else is a
                      // conversion, which a motion clip does not take.
                      ...formats.map((f) => ({ id: `export:${f}`, label: f.toUpperCase() })),
                      ...(formats.length && !current?.motion ? [{ type: 'separator' as const }] : []),
                      ...(current?.motion ? [] : [{ id: 'convert', label: t('action.convert') }]),
                    ]}
                    onSelect={(id) => { void runAction(id as ActionId) }}
                  />
                )}
                {openable && (
                  <ToolButton label={t('studio.openTab')} icon={<IconRightUpOutlineRegular size={16} />} onClick={() => { void runAction('open') }} />
                )}
              </div>
            )}
          </div>

          <div className="meshy-studio-info">
            <div className="meshy-studio-title">
              <span className="meshy-ellipsis" title={current.title}>{current.title}</span>
            </div>
            <div className="meshy-meta">
              {meta.map((m) => <span key={m as string} className="meshy-ellipsis">{m}</span>)}
            </div>
          </div>
        </>
      )}

      {list.length > 0 && (
        <div className="meshy-gallery" role="list" aria-label={kind === 'image' ? t('studio.images') : t('studio.models')}>
          {list.map((asset) => (
            <div key={asset.key} role="listitem">
              <Tile
                sessionId={sessionId}
                asset={asset}
                current={asset.key === current?.key}
                onSelect={() => setSelectedKey(asset.key)}
                t={t}
              />
            </div>
          ))}
        </div>
      )}

      {toast && <NoticeToast notice={toast} anchor={root.current ?? undefined} onDone={() => setToast(undefined)} />}
    </div>
  )
}

// ---------------------------------------------------------------------------
// 3D model preview (sidebar.right.tab.document): GLB, 3MF, FBX, OBJ, STL
// ---------------------------------------------------------------------------
type RendererContent = {
  kind: string
  revision?: number
  loaded?(version: string): void
  failed?(): void
}

/**
 * A model opened as a file: the viewer and, once the model has loaded, a button that opens it in
 * the chat's Studio (where its next steps are), placed where the Studio keeps its toolbar. A GLB
 * or 3MF always has one; an FBX, OBJ or STL only when a Meshy task in this chat saved it, since
 * Meshy takes those formats through the task, not as a local upload.
 */
export function GlbBody({ content, resourceAddress, t }: { content: RendererContent; resourceAddress: string; t: T }) {
  const file = useMemo(() => sessionFileOf(resourceAddress), [resourceAddress])
  const own = Boolean(file && STUDIO_EXTENSIONS.includes(extensionOf(file.path)))
  const data = useSessionData(file?.sessionId)
  const task = useMemo(() => {
    if (!file) return undefined
    const path = displayPath(file.path)
    return data.tasks.find((r) => r.taskId && [r.localFile, ...(r.files ?? [])].some((f) => f && displayPath(f) === path))
  }, [file, data.tasks])
  const taskId = task?.taskId ?? undefined
  const access = modelAccess(task?.withheld, usePlan(Boolean(task?.withheld)))
  const load = `${resourceAddress}#${content.revision ?? 0}`
  const [loaded, setLoaded] = useState<string>()
  const [toast, setToast] = useState<Notice>()
  if (content.kind !== 'renderer') return null
  if (file && !data.loaded) return null
  if (task && taskId && access !== 'open') {
    return <WithheldStage t={t} taskId={taskId} resource={task.resource} region={task.region} onAvailable={data.refresh} />
  }
  // A text to motion clip saved as a file is a skeleton alone: the Studio's note, and its next step,
  // a request to put it on a character, in this chat's message box.
  if (file && task && motionWithoutModel(task) && extensionOf(file.path) !== 'glb') {
    const locale = detectLocale(t)
    const apply = async () => {
      const prompt = actionPrompt('applyMotion', { taskId: task.taskId, resource: task.resource, file: file.path }, locale)
      const outcome = await putInChat(file.sessionId, prompt)
      if (outcome === 'composer') setToast({ text: t('sidebar.composerAdded') })
      else if (outcome === 'copied') setToast({ text: t('sidebar.composerCopied') })
    }
    return (
      <div className="meshy-root meshy-preview">
        <MotionStage asset={task} locale={locale} t={t} />
        <div className="meshy-preview-cta">
          <Button size="sm" className="meshy-accent" icon={TOOL_GLYPHS.applyMotion} onClick={() => { void apply() }}>
            {t('action.applyMotion')}
          </Button>
        </div>
        {toast && <NoticeToast notice={toast} onDone={() => setToast(undefined)} />}
      </div>
    )
  }
  return (
    <div className="meshy-root meshy-preview">
      <StageViewer
        source={{ kind: 'address', address: resourceAddress }}
        revision={content.revision ?? 0}
        t={t}
        onLoaded={(version) => {
          setLoaded(load)
          content.loaded?.(version ?? '')
        }}
        onFailed={() => content.failed?.()}
      />
      {file && (own || taskId) && loaded === load && (
        <div className="meshy-preview-cta">
          <Tooltip label={t('preview.openStudio')} side="top" portal>
            <Button
              size="sm"
              className="meshy-accent"
              aria-label={t('preview.openStudio')}
              icon={<MeshyGlyph size={14} />}
              onClick={() => { openStudio(file.sessionId, taskId ? { taskId, file: file.path } : { file: file.path }) }}
            >
              {t('preview.edit')}
            </Button>
          </Tooltip>
        </div>
      )}
    </div>
  )
}
