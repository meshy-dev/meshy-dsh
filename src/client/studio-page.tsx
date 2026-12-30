// Settings -> Meshy and Plugins -> Meshy (account and sign-in), and the left-sidebar Meshy page:
// the account, then examples that start a session and recent generations on the account.
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  Button, ImageLightbox, Modal, SegmentedControl, StateDot, TextShimmer, Tooltip, writeClipboard,
  IconCheckOutlineRegular, IconCopyOutlineRegular, IconNewChatOutlineRegular, IconRefreshOutlineRegular,
  IconRightUpOutlineRegular, IconWarningOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives'
import qrcode from 'qrcode-generator'
import {
  api, authRevisionNow, CreditIcon, docsUrl, fetchModelBytes, getOpenBundle, getStartSession, loadViewer, Logo, MeshyGlyph,
  notifyAuthChanged, readPlugin, setSite, signInShown, useAuthRevision, usePlan, usePlugin, useSignInAsked, useSite,
  PACKAGE, RELEASES, REPO, SITES, siteUrl, tagged,
  type PluginInfo, type Site,
} from './common.tsx'
import { linkSite, menuLinks, MENU_ITEMS } from './account-menu.ts'
import { handOffToNewSession, NoticeToast, pickImages } from './handoff.tsx'
import { readForSignIn } from './sign-in-reads.ts'
import { hideUpdate, readHiddenUpdate, updateToShow } from './update-line.ts'
import { HomeIcon } from './home-icons.tsx'
import {
  filterPresets, firstModel, introVideoUrl, listModels, mediaUrl, useCaseRequest, workMediaUrl,
  BANNER_ART, NEW_ACCOUNT_CREDITS, NEW_ACCOUNT_MODELS, PRESET_FILTERS, PRESETS, SUGGESTIONS, WORK_GROUPS, WORKS,
  type PresetFilter, type PresetId, type SuggestionId, type WorkModel as WorkModelChoice,
} from './home.ts'
import { detectLocale, type T } from './locales.ts'
import { modelAccess } from './model-access.ts'
import { createModelQueue, createModelView, type ModelQueue, type ModelState, type ModelView, type ViewState } from './model-queue.ts'
import { StageViewer, ViewerFailed, ViewerLoading, viewerError, WithheldStage } from './stage.tsx'
import type { Viewer } from './viewer.ts'
import { actionPrompt, kindOf, motionLabel, motionLength, motionWithoutModel, phaseOf, resourceLabel, titleOf, type LibraryItem } from './workbench.ts'
import { useWelcome, WelcomeDialog } from './welcome.tsx'

const LOW_CREDITS = 30

type Account = { name: string | null; email: string | null }
type Auth = {
  authenticated: boolean
  verified: boolean
  account: Account | null
  region: Site
  balance: number | null
}
type Status = { cli: { version: string } | null; error?: string; auth?: Auth }
type Flow = { verification_url: string; user_code: string; flow_id: string; expires_in?: number }
type Problem = { kind: 'cli' | 'expired' | 'generic'; message?: string }

function qr(text: string): string {
  const code = qrcode(0, 'M')
  code.addData(text)
  code.make()
  return code.createDataURL(6, 0)
}

function Identity({
  t,
  page,
  line,
  pill,
  bare,
}: {
  t: T
  page: boolean
  line: React.ReactNode
  pill: 'checking' | 'on' | 'off' | 'warn'
  /** Drop the card around it, for a head that sits inside another card. */
  bare?: boolean
}) {
  const title = page ? t('accountTitle') : 'Meshy'
  return (
    <div className={bare ? 'meshy-head' : 'meshy-card meshy-head'}>
      <div className="meshy-identity">
        {!page && <Logo />}
        <div className="meshy-copy">
          <span className="meshy-name">{title}</span>
          <span className="meshy-muted">{line}</span>
        </div>
      </div>
      <span className="meshy-pill meshy-muted">
        {pill === 'checking' ? (
          <StateDot state="ongoing" size={12} />
        ) : (
          <span className="meshy-dot" data-on={pill === 'on' || undefined} data-warn={pill === 'warn' || undefined} />
        )}
        {t(pill === 'checking' ? 'checking' : pill === 'on' ? 'signedIn' : pill === 'warn' ? 'unverified' : 'signedOut')}
      </span>
    </div>
  )
}

function Alert({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="meshy-alert" role="alert">
      <IconWarningOutlineRegular size={14} />
      <div className="meshy-copy" style={{ flex: 1 }}>{children}</div>
      {action}
    </div>
  )
}

function UpdateNotice({ t, plugin, here }: { t: T; plugin: PluginInfo; here: boolean }) {
  const openBundle = getOpenBundle()
  return (
    <div className="meshy-card meshy-update">
      <div className="meshy-copy">
        <span className="meshy-name meshy-pill">
          <span className="meshy-dot" data-on />
          {t('update.title', { version: plugin.update! })}
        </span>
        <span className="meshy-muted meshy-small">
          {t(here ? 'update.hintHere' : 'update.hint', { current: plugin.version })}
        </span>
      </div>
      <div className="meshy-actions">
        <a className="meshy-link" href={`${RELEASES}/v${plugin.update}`} target="_blank" rel="noreferrer">
          {t('update.notes')}
          <IconRightUpOutlineRegular size={12} />
        </a>
        {!here && openBundle && (
          <Button variant="outline" onClick={() => openBundle(PACKAGE)}>
            {t('update.open')}
          </Button>
        )}
      </div>
    </div>
  )
}

/**
 * A newer plugin release, told in one line above the Meshy page's bar, centred in the space already there: what is out,
 * and "Update plugin", which opens the plugin page (where it is updated: uninstall, then add it again; that is its
 * tooltip, and the plugin page says it in full). Laid over that space, so the page sits where it does with or without
 * it. Closing it hides this version's notice until a later one is out.
 */
function UpdateLine({ t, plugin }: { t: T; plugin: PluginInfo | undefined }) {
  const [hidden, setHidden] = useState(() => readHiddenUpdate(globalThis.localStorage))
  const version = updateToShow(plugin?.update, hidden)
  const openBundle = getOpenBundle()
  if (!version || !plugin) return null
  return (
    <div className="meshy-update-line">
      <span className="meshy-dot" data-on aria-hidden="true" />
      <span className="meshy-update-line-title">{t('update.title', { version })}</span>
      {openBundle && (
        <>
          <span aria-hidden="true">·</span>
          <button type="button" title={t('update.hint', { current: plugin.version })} onClick={() => openBundle(PACKAGE)}>{t('update.action')}</button>
        </>
      )}
      <button
        type="button" className="meshy-update-line-close" aria-label={t('update.hide')} title={t('update.hide')}
        onClick={() => {
          hideUpdate(globalThis.localStorage, version)
          setHidden(version)
        }}
      >
        <HomeIcon name="x" size={12} stroke={2} />
      </button>
    </div>
  )
}

/** Settings -> Meshy and Plugins -> Meshy account & sign-in panel. */
// The last status read, signed in or not, shown at once wherever the account shows again while it is read afresh.
let lastStatus: Status | undefined
// The last signed-in balance, kept across reloads so the credits pill loads at its own size.
const BALANCE_STORE = 'meshy-dsh:balance'

function savedBalance(): number | null {
  try {
    const value = localStorage.getItem(BALANCE_STORE)
    return value !== null && Number.isFinite(Number(value)) ? Number(value) : null
  } catch {
    return null
  }
}

function rememberStatus(next: Status): void {
  lastStatus = next
  try {
    const auth = next.cli ? next.auth : undefined
    if (auth?.authenticated && typeof auth.balance === 'number') localStorage.setItem(BALANCE_STORE, String(auth.balance))
    else if (auth && !auth.authenticated) localStorage.removeItem(BALANCE_STORE)
  } catch {
    // No storage: the pill's number waits for the read.
  }
}

export function MeshyPanel({ t, view, place }: { t: T; view?: 'page' | 'summary'; place?: 'sidebar' }) {
  const [status, setStatus] = useState<Status | undefined>(lastStatus)
  const [checking, setChecking] = useState(false)
  const plugin = usePlugin()
  const site = useSite()
  const [flow, setFlow] = useState<Flow>()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<Problem | undefined>(lastStatus && !lastStatus.cli ? { kind: 'cli' } : undefined)
  const [copied, setCopied] = useState(false)
  const [confirmOut, setConfirmOut] = useState(false)
  const polling = useRef(0)

  useEffect(() => {
    if (status?.auth?.authenticated) setSite(status.auth.region)
  }, [status])

  // The card stays as it is while the status is read again; only its pill says so.
  const refresh: () => Promise<void> = useCallback(async () => {
    setChecking(true)
    void readPlugin()
    let next: Status
    let problem: Problem | undefined
    try {
      const read = await readForSignIn(authRevisionNow, () => api('meshy.status'))
      // Signed in or out while it was read: that was the previous account's, so read this one.
      if (!read) return refresh()
      next = read.data
      if (!next.cli) problem = { kind: 'cli' }
      rememberStatus(next)
    } catch (err) {
      next = { cli: null }
      problem = { kind: 'generic', message: String(err) }
    }
    setStatus(next)
    setProblem(problem)
    setChecking(false)
  }, [])

  useEffect(() => {
    if (view !== 'summary') void refresh()
    return () => { polling.current++ }
  }, [refresh, view])

  if (view === 'summary') return <span>{t('summary')}</span>

  const signIn = async () => {
    setBusy(true)
    setProblem(undefined)
    try {
      const { status: code, data } = await api('meshy.login', { region: site })
      if (code !== 200) throw new Error(data.error ?? String(code))
      setFlow(data)
      const run = ++polling.current
      const deadline = Date.now() + (data.expires_in ?? 600) * 1000
      while (run === polling.current) {
        if (Date.now() > deadline) {
          setFlow(undefined)
          setProblem({ kind: 'expired' })
          return
        }
        const done = await api('meshy.login.finish', { flow_id: data.flow_id })
        if (run !== polling.current) return
        if (done.status === 202) continue
        if (done.status !== 200) {
          setFlow(undefined)
          setProblem(
            /expir/i.test(done.data.error ?? '')
              ? { kind: 'expired' }
              : { kind: 'generic', message: done.data.error ?? String(done.status) },
          )
          return
        }
        setFlow(undefined)
        await refresh()
        notifyAuthChanged()
        return
      }
    } catch (err) {
      setFlow(undefined)
      setProblem({ kind: 'generic', message: String((err as Error)?.message ?? err) })
    } finally {
      setBusy(false)
    }
  }

  const cancel = () => {
    polling.current++
    setFlow(undefined)
    setBusy(false)
  }

  const signOut = async () => {
    setConfirmOut(false)
    setBusy(true)
    try {
      const { status: code, data } = await api('meshy.logout', {})
      if (code !== 200) throw new Error(data.error ?? String(code))
      await refresh()
      notifyAuthChanged()
    } catch (err) {
      setProblem({ kind: 'generic', message: String((err as Error)?.message ?? err) })
    } finally {
      setBusy(false)
    }
  }

  const copy = async () => {
    if (flow && (await writeClipboard(flow.user_code))) {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    }
  }

  const auth = status?.auth
  const signedIn = !!auth?.authenticated
  const shownSite: Site = auth?.region ?? site
  const problemText =
    problem &&
    (problem.kind === 'expired'
      ? t('error.expired')
      : problem.kind === 'cli'
        ? t('error.cli')
        : t('error.generic', { message: problem.message ?? '' }))
  // Lime marks "Get credits" only when one text-to-3d preview and refine (20 + 10) no longer fit.
  const low = auth?.balance != null && auth.balance < LOW_CREDITS
  const identity = status && (
    <Identity
      t={t}
      page={view === 'page'}
      bare={Boolean(status.cli) && signedIn}
      line={signedIn ? `${t(`site.${shownSite}`)} · ${SITES[shownSite].host}` : t(view === 'page' ? 'summary' : 'tagline')}
      pill={checking ? 'checking' : !status.cli ? 'off' : !signedIn ? 'off' : auth!.verified ? 'on' : 'warn'}
    />
  )
  const notice = plugin?.update ? (
    <UpdateNotice t={t} plugin={plugin} here={view === 'page' && place !== 'sidebar'} />
  ) : null
  const problemAlert = problem && (
    <Alert
      action={
        problem.kind === 'cli' ? (
          <Button variant="outline" size="sm" onClick={refresh}>{t('refresh')}</Button>
        ) : problem.kind === 'expired' ? (
          <Button variant="outline" size="sm" onClick={signIn}>{t('retry')}</Button>
        ) : undefined
      }
    >
      <span>{problemText}</span>
      {problem.kind === 'cli' && <span className="meshy-muted meshy-small">{t('error.cliHint')}</span>}
    </Alert>
  )
  // The update notice leads in every state, so the head under it stays put whatever the status turns out to be.
  return (
    <section className="meshy-root meshy-section" aria-label={t('nav')}>
      {notice}
      {!status ? (
        // Only the head while the first status is read: what comes under it depends on that status.
        <div className="meshy-card meshy-rows">
          <Identity
            t={t}
            page={view === 'page'}
            bare
            // The site is not known yet; a blank line keeps the title where it will stay.
            line={'\u00a0'}
            pill="checking"
          />
        </div>
      ) : (
        <>
          {!(status.cli && signedIn) && identity}

          {problemAlert}

          {status.cli && signedIn && (
            <div className="meshy-card meshy-rows">
              {identity}
              <div className="meshy-divider" />
              {!auth!.verified && <Alert><span>{t('unverified.hint')}</span></Alert>}
              {auth!.account && (
                <>
                  <div className="meshy-row">
                    <span>{t('account')}</span>
                    <span className="meshy-account">
                      <span>{auth!.account.name ?? auth!.account.email}</span>
                      {auth!.account.name && auth!.account.email && (
                        <span className="meshy-muted meshy-small">{auth!.account.email}</span>
                      )}
                    </span>
                  </div>
                  <div className="meshy-divider" />
                </>
              )}
              <div className="meshy-row">
                <span>{t('credits')}</span>
                <span className="meshy-amount">
                  {auth!.balance === null ? (
                    <span className="meshy-muted meshy-small">—</span>
                  ) : (
                    <>
                      <CreditIcon />
                      {auth!.balance.toLocaleString()}
                    </>
                  )}
                </span>
              </div>
              <div className="meshy-divider" />
              <div className="meshy-row" style={{ justifyContent: 'flex-end' }}>
                <div className="meshy-actions">
                  <Button variant="outline" disabled={busy} onClick={() => setConfirmOut(true)}>
                    {t('signOut')}
                  </Button>
                  <a
                    className={low ? 'meshy-link meshy-accent' : 'meshy-link'}
                    href={siteUrl(shownSite, '/pricing')}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {t('credits.get')}
                    <IconRightUpOutlineRegular size={12} />
                  </a>
                </div>
              </div>
            </div>
          )}

          {status.cli && !signedIn && !flow && (
            <div className="meshy-card meshy-rows">
              <div className="meshy-row">
                <span>{t('site')}</span>
                <SegmentedControl
                  id="meshy-site"
                  label={t('site')}
                  value={site}
                  disabled={busy}
                  onChange={(value: Site) => setSite(value)}
                  options={[
                    { value: 'global', label: `${t('site.global')} · meshy.ai` },
                    { value: 'cn', label: `${t('site.cn')} · meshy.cn` },
                  ]}
                />
              </div>
              <div className="meshy-divider" />
              <div className="meshy-row">
                <span className="meshy-muted">{t('signIn.hint')}</span>
                <Button variant="primary" className="meshy-accent" disabled={busy} onClick={signIn}>
                  {t('signIn')}
                </Button>
              </div>
            </div>
          )}

          {flow && (
            <div className="meshy-card meshy-signin">
              <img className="meshy-qr" src={qr(tagged(flow.verification_url))} alt="" />
              <div className="meshy-copy">
                <span className="meshy-name">{t('signIn.scan')}</span>
                <span className="meshy-muted">{t('signIn.scanHint', { host: SITES[site].host })}</span>
                <span className="meshy-code">
                  <span className="meshy-muted">{t('signIn.code')}</span>
                  <code>{flow.user_code}</code>
                  <Tooltip label={copied ? t('copied') : t('copy')} side="top">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={t('copy')}
                      icon={copied ? <IconCheckOutlineRegular size={14} /> : <IconCopyOutlineRegular size={14} />}
                      onClick={copy}
                    />
                  </Tooltip>
                </span>
                <span className="meshy-waiting">
                  <StateDot state="ongoing" size={12} />
                  <TextShimmer active>{t('signIn.waiting')}</TextShimmer>
                </span>
                <div className="meshy-actions" style={{ justifyContent: 'flex-start' }}>
                  <a className="meshy-link meshy-accent" href={tagged(flow.verification_url)} target="_blank" rel="noreferrer">
                    {t('signIn.open')}
                    <IconRightUpOutlineRegular size={12} />
                  </a>
                  <Button variant="outline" onClick={cancel}>{t('cancel')}</Button>
                </div>
              </div>
            </div>
          )}

          {status.cli && (
            <div className="meshy-foot meshy-muted meshy-small">
              <span>
                {plugin
                  ? t('versions', { plugin: plugin.version, cli: status.cli.version })
                  : t('cli', { version: status.cli.version })}
              </span>
              <Tooltip label={t('refresh')} side="top">
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={t('refresh')}
                  disabled={busy || checking}
                  icon={<IconRefreshOutlineRegular size={14} />}
                  onClick={refresh}
                />
              </Tooltip>
            </div>
          )}
        </>
      )}

      <Modal
        open={confirmOut}
        onClose={() => setConfirmOut(false)}
        title={t('signOut.title')}
        closeLabel={t('close')}
        description={t('signOut.body')}
        footer={
          <>
            <Button variant="outline" onClick={() => setConfirmOut(false)}>{t('cancel')}</Button>
            <Button variant="primary" onClick={signOut}>{t('signOut')}</Button>
          </>
        }
      />
    </section>
  )
}

// ---------------------------------------------------------------------------
// The Meshy page's header, after the DrawAI plugin's: the logo and the name, the page's tabs in
// the middle, the account at the right as the ChatGPT app's studio header and the website header
// show it: the credits, then the avatar, whose menu holds the update, refresh, sign-out and the versions.
// ---------------------------------------------------------------------------
type PageTab = 'explore' | 'examples' | 'showcase' | 'assets'
const PAGE_TABS: readonly PageTab[] = ['explore', 'examples', 'showcase', 'assets']

/** How soon coming back to the window reads the account again. */
const STATUS_REFOCUS_MS = 15_000

/**
 * The account's status for the page: the last one read at once, read again whenever the
 * sign-in changes, on `reload`, and on coming back to the window (credits bought on the website
 * show then), at most once in STATUS_REFOCUS_MS.
 */
function usePageStatus(): [Status | undefined, () => void] {
  const authRev = useAuthRevision()
  const [reads, setReads] = useState(0)
  const [status, setStatus] = useState<Status | undefined>(lastStatus)
  const readAt = useRef(0)
  useEffect(() => {
    const back = () => {
      if (document.visibilityState === 'visible' && Date.now() - readAt.current > STATUS_REFOCUS_MS) setReads((n) => n + 1)
    }
    window.addEventListener('focus', back)
    document.addEventListener('visibilitychange', back)
    return () => {
      window.removeEventListener('focus', back)
      document.removeEventListener('visibilitychange', back)
    }
  }, [])
  useEffect(() => {
    readAt.current = Date.now()
    let live = true
    readForSignIn(authRevisionNow, () => api('meshy.status'))
      .then((read?: { data: Status }) => {
        // Read under the previous sign-in: the read under this one follows (authRev).
        if (!read) return
        rememberStatus(read.data)
        if (live) setStatus(read.data)
      })
      .catch(() => { if (live) setStatus({ cli: null }) })
    return () => { live = false }
  }, [authRev, reads])
  return [status, useCallback(() => setReads((n) => n + 1), [])]
}

/**
 * The signed-in account behind the avatar, as the website header's avatar menu:
 * who (the avatar, the name, the email), the rows in grey outline icons (account-menu.ts), then a secondary Log out button.
 */
function AvatarMenu({ t, auth, linkTo, plugin, onSettings, onSignOut }: {
  t: T
  auth: Auth
  linkTo: Site
  plugin: PluginInfo | undefined
  /** The account and plugin settings, for plugin info where the host cannot open the plugin's page. */
  onSettings(): void
  onSignOut(): void
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined)
  // The menu opens on hover, and stays while the pointer crosses the gap below the avatar.
  const show = () => {
    clearTimeout(leaving.current)
    setOpen(true)
  }
  const hide = () => {
    clearTimeout(leaving.current)
    leaving.current = setTimeout(() => setOpen(false), 160)
  }
  useEffect(() => () => clearTimeout(leaving.current), [])
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false) }
    const onPointer = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPointer)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onPointer)
    }
  }, [open])
  const name = auth.account?.name ?? auth.account?.email ?? t('accountTitle')
  const email = auth.account?.name ? auth.account.email : null
  const links = menuLinks(linkTo)
  // Plugin info is DSH's own page for the plugin (Plugins -> Meshy), which holds the version, an update,
  // and this plugin's account panel with its refresh.
  const openBundle = getOpenBundle()
  const openPlugin = openBundle ? () => openBundle(PACKAGE) : onSettings
  // What the avatar's dot points to: an update, or a sign-in to check, both handled in plugin info.
  const attention = !auth.verified || Boolean(plugin?.update)
  const act = (run: () => void) => () => {
    setOpen(false)
    run()
  }
  const close = () => setOpen(false)
  return (
    <div ref={rootRef} className="meshy-avatar-menu" onPointerEnter={show} onPointerLeave={hide}>
      <button
        type="button"
        className="meshy-avatar"
        aria-label={t('accountTitle')}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {name.charAt(0).toUpperCase()}
        {attention && <span className="meshy-avatar-dot" data-warn={!auth.verified || undefined} />}
      </button>
      {open && (
        <div className="meshy-menu" role="menu" aria-label={t('accountTitle')}>
          <div className="meshy-menu-head">
            <span className="meshy-menu-avatar" aria-hidden="true">{name.charAt(0).toUpperCase()}</span>
            <span className="meshy-menu-who">
              <span className="meshy-menu-name">{name}</span>
              {email && <span className="meshy-menu-sub">{email}</span>}
            </span>
          </div>
          {!auth.verified && (
            <p className="meshy-menu-note">
              <span className="meshy-dot" data-warn />
              {t('unverified.hint')}
            </p>
          )}
          <div className="meshy-menu-group">
            {MENU_ITEMS.map((item) => {
              switch (item) {
                case 'profile':
                  return (
                    <a key={item} role="menuitem" className="meshy-menu-item" href={links.profile} target="_blank" rel="noreferrer" onClick={close}>
                      <HomeIcon name="creator" size={18} />
                      {t('menu.profile')}
                      <IconRightUpOutlineRegular size={12} />
                    </a>
                  )
                case 'plugin':
                  return (
                    <button key={item} type="button" role="menuitem" className="meshy-menu-item" onClick={act(openPlugin)}>
                      <HomeIcon name="puzzle" size={18} stroke={1.5} />
                      {t('menu.plugin')}
                      {attention && <span className="meshy-dot" data-on={auth.verified || undefined} data-warn={!auth.verified || undefined} />}
                    </button>
                  )
                case 'star':
                  // As the DrawAI plugin asks for a star in its welcome.
                  return (
                    <a key={item} role="menuitem" className="meshy-menu-item" href={REPO} target="_blank" rel="noreferrer" onClick={close}>
                      <HomeIcon name="github" size={18} stroke={1.5} />
                      {t('page.star')}
                      <IconRightUpOutlineRegular size={12} />
                    </a>
                  )
                case 'about':
                  return (
                    <a key={item} role="menuitem" className="meshy-menu-item" href={links.about} target="_blank" rel="noreferrer" onClick={close}>
                      <HomeIcon name="info" size={18} stroke={1.5} />
                      {t('menu.about')}
                      <IconRightUpOutlineRegular size={12} />
                    </a>
                  )
              }
            })}
          </div>
          {/* The website's menu ends in a secondary Log out button at its right. */}
          <div className="meshy-menu-foot">
            <button type="button" role="menuitem" className="meshy-menu-out" onClick={act(onSignOut)}>
              <HomeIcon name="logout" size={14} stroke={1.5} />
              {t('signOut')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function PageHeader({ t, tab, onTab, onAccount, onSignOut, status, linkTo, plugin }: {
  t: T
  tab: PageTab
  onTab(tab: PageTab): void
  /** The account and plugin settings, for signing in or putting the CLI right. */
  onAccount(): void
  onSignOut(): void
  status: Status | undefined
  /** The site the credits pill and the avatar menu link to (MeshyPage's linkTo). */
  linkTo: Site
  plugin: PluginInfo | undefined
}) {
  const auth = status?.auth
  const [lastBalance] = useState(savedBalance)
  let account: React.ReactNode
  if (!status) {
    // The pill as it will be, with the last balance (a 3-digit placeholder before any); the avatar waits as a placeholder.
    account = (
      <>
        <span className="meshy-bar-credits" aria-hidden="true">
          <CreditIcon />
          {lastBalance === null
            ? <span className="meshy-skeleton" style={{ width: '3ch', height: 18 }} />
            : <span className="meshy-credit-num">{lastBalance.toLocaleString()}</span>}
          <span className="meshy-credit-plus"><HomeIcon name="plus" size={16} /></span>
        </span>
        <span className="meshy-skeleton" data-round aria-hidden="true" style={{ width: 32, height: 32 }} />
      </>
    )
  } else if (status.cli && auth?.authenticated) {
    account = (
      <>
        <a className="meshy-bar-credits" href={siteUrl(linkTo, '/pricing')} target="_blank" rel="noreferrer" title={t('credits.get')}>
          <CreditIcon />
          <span className="meshy-credit-num">{auth.balance === null ? '—' : auth.balance.toLocaleString()}</span>
          <span className="meshy-credit-plus"><HomeIcon name="plus" size={16} /></span>
        </a>
        <AvatarMenu t={t} auth={auth} linkTo={linkTo} plugin={plugin} onSettings={onAccount} onSignOut={onSignOut} />
      </>
    )
  } else {
    account = (
      <>
        <button type="button" className="meshy-bar-text" onClick={onAccount}>
          <span className="meshy-dot" data-warn={!status.cli || undefined} />
          {t(status.cli ? 'signedOut' : 'error.cli')}
        </button>
        {status.cli && <button type="button" className="meshy-bar-primary" onClick={onAccount}>{t('signIn')}</button>}
      </>
    )
  }
  return (
    <header className="meshy-bar">
      <UpdateLine t={t} plugin={plugin} />
      <span className="meshy-bar-brand">
        <Logo />
        Meshy
      </span>
      <nav className="meshy-bar-tabs" aria-label={t('nav')}>
        {PAGE_TABS.map((id) => (
          // The label in bold holds each tab's width, so picking one moves none of the others.
          <button key={id} type="button" data-label={t(`tabs.${id}`)} aria-current={tab === id ? 'page' : undefined} onClick={() => onTab(id)}>
            {t(`tabs.${id}`)}
          </button>
        ))}
      </nav>
      <div className="meshy-bar-account">{account}</div>
    </header>
  )
}

// ---------------------------------------------------------------------------
// Recent generations on the account (GET /api/meshy.library); the API keeps assets 3 days
// ---------------------------------------------------------------------------
const RETENTION_DAYS = 3

function expired(item: LibraryItem, now: number, days: number): boolean {
  if (typeof item.expiresAt === 'number' && item.expiresAt > 0) return item.expiresAt <= now
  const at = item.createdAt ?? 0
  return at > 0 && now - at >= days * 86_400_000
}

/**
 * A motion clip's line on its card: its type and length (`Text to motion · 3 s`), or only its length
 * when the title already names the type (a video to motion has no prompt). Null for other tasks.
 */
function libraryMotion(item: LibraryItem, title: string, locale: 'en' | 'zh'): string | null {
  if (!item.motion) return null
  return title.startsWith(resourceLabel(item.resource, locale)) ? motionLength(item.motion, locale) : motionLabel(item, locale)
}

/** A library title; tasks with no prompt or name (image to 3D, rigging) get their time to tell them apart. */
function libraryTitle(item: LibraryItem, maxLen: number, locale: 'en' | 'zh'): string {
  const title = titleOf(item, maxLen, locale)
  const at = item.createdAt ?? item.finishedAt
  if (!at || title !== resourceLabel(item.resource, locale)) return title
  const when = new Date(at).toLocaleString(locale === 'zh' ? 'zh-CN' : 'en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  return `${title} · ${when}`
}

function LibraryThumb({ src, title }: { src?: string | null; title: string }) {
  const [failed, setFailed] = useState(false)
  if (!src || failed) return <MeshyGlyph size={28} />
  return <img src={src} alt={title} loading="lazy" draggable={false} onError={() => setFailed(true)} />
}

/** While one of them runs, the list is read again this often, for at most `RECENT_POLL_FOR_MS`. */
const RECENT_POLL_MS = 6_000
const RECENT_POLL_FOR_MS = 10 * 60_000

/** My assets' two sections and, for models, their filters, as the ChatGPT app's. */
type AssetSection = 'models' | 'images'
const ASSET_SECTIONS: readonly AssetSection[] = ['models', 'images']
const SECTION_ICONS = { models: 'cube', images: 'photo' } as const
type ModelTab = 'all' | 'untextured' | 'textured' | 'animation'
const MODEL_TABS: readonly ModelTab[] = ['all', 'untextured', 'textured', 'animation']
const MODEL_TAB_ICONS = { all: 'gridDots', untextured: 'cube', textured: 'textured', animation: 'animation' } as const
/** Six rows of the widest grid, as the ChatGPT app pages them. */
const ASSETS_PAGE_SIZE = 24

type Library = { authRev: number; items: LibraryItem[]; authenticated: boolean; days: number }
/** The last list read and the sign-in it was read under, shown at once when My assets opens while it is read afresh. */
let lastLibrary: Library | undefined

/**
 * Read the account's recent generations and keep them as `lastLibrary`; undefined, with nothing
 * kept, when the sign-in changed while they were read (they are the previous account's).
 */
async function readLibrary(forceRefresh = false): Promise<Library | undefined> {
  const qs = new URLSearchParams({ limit: '30' })
  if (forceRefresh) qs.set('refresh', '1')
  const authRev = authRevisionNow()
  const read = await readForSignIn(authRevisionNow, () => api(`meshy.library?${qs.toString()}`))
  if (!read) return undefined
  const { status, data } = read
  if (status !== 200) throw new Error(data?.error ?? String(status))
  lastLibrary = {
    authRev,
    items: Array.isArray(data?.items) ? data.items : [],
    authenticated: data?.authenticated !== false,
    days: typeof data?.retentionDays === 'number' && data.retentionDays > 0 ? data.retentionDays : RETENTION_DAYS,
  }
  return lastLibrary
}

/**
 * The model filter a task falls under, as near as the task list tells: rigging, animation and
 * motion clips (text or video to motion) are animations, a Text to 3D preview is untextured, every
 * other model is textured.
 */
function modelTabOf(item: LibraryItem): Exclude<ModelTab, 'all'> {
  if (item.resource === 'rig' || item.resource === 'animate' || item.motion) return 'animation'
  return item.type === 'text-to-3d-preview' ? 'untextured' : 'textured'
}

/**
 * My assets, as the ChatGPT app's: Models or Images, the
 * model filters, then square tiles with their title, state and date, newest first, a page at a
 * time. The list is the account's recent generations, which Meshy keeps for a few days. A finished
 * one opens its preview, and offers to start a new session with it.
 */
function MyAssets({ t, onCreate }: { t: T; onCreate(): void }) {
  const locale = detectLocale(t)
  const authRev = useAuthRevision()
  const [cached] = useState(() => (lastLibrary?.authRev === authRev ? lastLibrary : undefined))
  const [items, setItems] = useState<LibraryItem[]>(cached?.items ?? [])
  const [days, setDays] = useState(cached?.days ?? RETENTION_DAYS)
  const [authenticated, setAuthenticated] = useState<boolean>(cached?.authenticated ?? true)
  const [loading, setLoading] = useState(true)
  // Whether any answer is in; until then the list's room shows a spinner, after it the last answer stays while a new one is read.
  const [loaded, setLoaded] = useState(Boolean(cached))
  const [error, setError] = useState(false)
  const [preview, setPreview] = useState<LibraryItem | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [shownAt] = useState(() => Date.now())
  const [section, setSection] = useState<AssetSection>('models')
  const [tab, setTab] = useState<ModelTab>('all')
  const [page, setPage] = useState(1)

  const loadLibrary = useCallback(async (forceRefresh = false) => {
    setLoading(true)
    setError(false)
    try {
      const next = await readLibrary(forceRefresh)
      // Read under the previous sign-in: My assets started afresh for this one (MeshyPage keys it by authRev).
      if (!next) return
      setAuthenticated(next.authenticated)
      setItems(next.items)
      setDays(next.days)
    } catch {
      setError(true)
    } finally {
      setLoading(false)
      setLoaded(true)
    }
  }, [])

  useEffect(() => {
    void loadLibrary(false)
  }, [loadLibrary, authRev])

  const live = useMemo(() => {
    const now = Date.now()
    const seen = new Set<string>()
    return items.filter((it) => {
      if (seen.has(it.taskId)) return false
      seen.add(it.taskId)
      return kindOf(it) && !expired(it, now, days) && phaseOf({ status: it.status }) !== 'canceled'
    })
  }, [items, days])
  const assets = live.filter((it) =>
    kindOf(it) === (section === 'models' ? 'model' : 'image') && (section === 'images' || tab === 'all' || modelTabOf(it) === tab))
  const pages = Math.max(1, Math.ceil(assets.length / ASSETS_PAGE_SIZE))
  const shownPage = Math.min(page, pages)
  const shown = assets.slice((shownPage - 1) * ASSETS_PAGE_SIZE, shownPage * ASSETS_PAGE_SIZE)
  const running = live.some((it) => phaseOf({ status: it.status }) === 'active')
  // A model without links opens and goes to a new session only on a plan that downloads it uncounted (model-access.ts).
  const plan = usePlan(live.some((it) => it.withheld))
  const opens = (item: LibraryItem) => modelAccess(item.withheld, plan) === 'open'
  // A sign-in asked for from the preview (stage.tsx ViewerSignIn) opens in the page's settings, over nothing.
  const signInAsked = useSignInAsked()
  useEffect(() => {
    if (signInAsked) setPreview(null)
  }, [signInAsked])

  useEffect(() => {
    if (!running || loading || Date.now() - shownAt > RECENT_POLL_FOR_MS) return
    const timer = setTimeout(() => { void loadLibrary(true) }, RECENT_POLL_MS)
    return () => clearTimeout(timer)
  }, [running, loading, shownAt, loadLibrary])

  // A motion clip goes to a new session as a request to put it on a character.
  const useInNewSession = async (item: LibraryItem) => {
    const target = { taskId: item.taskId, resource: item.resource, title: titleOf(item, 56, locale) }
    const prompt = actionPrompt(kindOf(item) === 'image' ? 'imageTo3d' : item.motion ? 'applyMotion' : 'useInSession', target, locale)
    const startSession = getStartSession()
    if (startSession) {
      startSession(prompt)
      return
    }
    if (await writeClipboard(prompt)) {
      setCopiedId(item.taskId)
      setTimeout(() => setCopiedId((cur) => (cur === item.taskId ? null : cur)), 1600)
    }
  }

  const previewKind = preview ? kindOf(preview) : null
  const dateOf = (at: number) => new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US', { dateStyle: 'medium' }).format(at)
  const pick = (next: () => void) => {
    next()
    setPage(1)
  }

  let body: React.ReactNode
  if (!loaded) {
    body = <div className="meshy-assets-wait"><HomeIcon name="loader" size={20} className="meshy-spin" /></div>
  } else if (error) {
    body = <p className="meshy-assets-error">{t('assets.error')}</p>
  } else if (!authenticated || assets.length === 0) {
    body = (
      <div className="meshy-assets-empty">
        <span className="meshy-assets-empty-icon"><HomeIcon name={SECTION_ICONS[section]} size={24} stroke={1.5} /></span>
        <p className="meshy-assets-empty-title">{t('assets.emptyTitle')}</p>
        <p className="meshy-assets-empty-body">
          {t(!authenticated ? 'assets.signedOut' : section === 'models' ? 'assets.emptyModels' : 'assets.emptyImages')}
        </p>
        {authenticated && <PillButton primary onClick={onCreate}>{t('home.banner.start')}</PillButton>}
      </div>
    )
  } else {
    body = (
      <>
        <ul className="meshy-recent meshy-assets-grid">
          {shown.map((item) => {
            const phase = phaseOf({ status: item.status })
            const title = libraryTitle(item, 48, locale)
            const state = phase === 'done'
              ? null
              : phase === 'active' && typeof item.progress === 'number'
                ? `${t('sidebar.status.active')} ${Math.round(item.progress)}%`
                : t(`sidebar.status.${phase}`)
            const motion = libraryMotion(item, title, locale)
            const use = item.motion ? t('action.applyMotion') : t('library.use')
            return (
              <li key={`${item.resource}:${item.taskId}`} className="meshy-recent-tile">
                <button
                  type="button"
                  className="meshy-recent-open"
                  aria-label={title}
                  disabled={phase !== 'done'}
                  onClick={() => setPreview(item)}
                >
                  <LibraryThumb src={item.thumbnail} title={title} />
                </button>
                <div className="meshy-recent-info">
                  <span className="meshy-recent-text">
                    <span className="meshy-recent-title">{title}</span>
                    {(state || motion || item.createdAt) && (
                      <span className="meshy-recent-meta">{[state, motion, item.createdAt ? dateOf(item.createdAt) : null].filter(Boolean).join(' · ')}</span>
                    )}
                  </span>
                  {phase === 'done' && opens(item) && (
                    <button
                      type="button"
                      className="meshy-recent-action"
                      aria-label={copiedId === item.taskId ? t('copied') : use}
                      title={copiedId === item.taskId ? t('copied') : use}
                      onClick={() => { void useInNewSession(item) }}
                    >
                      {copiedId === item.taskId ? <IconCheckOutlineRegular size={16} /> : <IconNewChatOutlineRegular size={16} />}
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
        {pages > 1 && (
          <div className="meshy-assets-pager">
            <PillButton onClick={() => setPage(shownPage - 1)} disabled={shownPage <= 1}>{t('assets.previous')}</PillButton>
            <span>{t('assets.page', { page: shownPage, pages })}</span>
            <PillButton onClick={() => setPage(shownPage + 1)} disabled={shownPage >= pages}>{t('assets.next')}</PillButton>
          </div>
        )}
        <p className="meshy-assets-count">
          {`${t(assets.length === 1 ? 'assets.countOne' : 'assets.count', { count: assets.length })} · ${t('assets.retention', { days })}`}
        </p>
      </>
    )
  }

  return (
    <section className="meshy-assets" aria-labelledby="meshy-assets-title">
      {/* The tabs already name the page; the heading stays for screen readers. */}
      <h2 id="meshy-assets-title" className="meshy-sr-only">{t('tabs.assets')}</h2>
      {/* One row: Models or Images, then the model filters past a divider. */}
      <div className="meshy-asset-pills">
        {ASSET_SECTIONS.map((item) => (
          <button key={item} type="button" className="meshy-asset-pill" aria-pressed={item === section} onClick={() => pick(() => setSection(item))}>
            <HomeIcon name={SECTION_ICONS[item]} size={16} stroke={1.8} />
            {t(`assets.${item}`)}
          </button>
        ))}
        {section === 'models' && (
          <>
            <span className="meshy-asset-pills-sep" aria-hidden="true" />
            {MODEL_TABS.map((item) => (
              <button key={item} type="button" className="meshy-asset-pill" aria-pressed={item === tab} onClick={() => pick(() => setTab(item))}>
                <HomeIcon name={MODEL_TAB_ICONS[item]} size={16} stroke={1.8} />
                {t(`assets.${item}`)}
              </button>
            ))}
          </>
        )}
      </div>
      {body}

      {preview && previewKind === 'image' && preview.thumbnail && (
        <ImageLightbox
          src={preview.thumbnail}
          alt={libraryTitle(preview, 80, locale)}
          labels={{ dialog: libraryTitle(preview, 80, locale), close: t('close') }}
          onClose={() => setPreview(null)}
        />
      )}
      <Modal
        open={preview !== null && previewKind === 'model'}
        onClose={() => setPreview(null)}
        title={preview ? libraryTitle(preview, 80, locale) : t('library.modalTitle')}
        closeLabel={t('close')}
        className="meshy-root meshy-modal"
        footer={
          preview && opens(preview) ? (
            <>
              <Button variant="outline" onClick={() => setPreview(null)}>{t('close')}</Button>
              <Button
                className="meshy-accent"
                onClick={() => {
                  const target = preview
                  setPreview(null)
                  void useInNewSession(target)
                }}
              >
                {preview.motion ? t('action.applyMotion') : t('library.use')}
              </Button>
            </>
          ) : undefined
        }
      >
        {preview && previewKind === 'model' && (
          <div className="meshy-modal-viewer">
            {!opens(preview) ? (
              <WithheldStage t={t} taskId={preview.taskId} resource={preview.resource} onAvailable={() => {
                setPreview({ ...preview, withheld: false })
                void loadLibrary(true)
              }} />
            ) : motionWithoutModel(preview) ? (
              // A text to motion clip (FBX or BVH) is a skeleton alone: nothing to show until it is on a character.
              <div className="meshy-overlay">
                <span className="meshy-name">{motionLabel(preview, locale)}</span>
                <span className="meshy-small meshy-muted">{t('motion.note')}</span>
              </div>
            ) : (
              <StageViewer source={{ kind: 'task', resource: preview.resource, taskId: preview.taskId }} variants={preview.variants} t={t} />
            )}
          </div>
        )}
      </Modal>
    </section>
  )
}

// ---------------------------------------------------------------------------
// The Meshy page: the account as before, then the ChatGPT app's home without its prompt box.
// Every example opens a new session with its request in the composer; nothing here generates,
// and the agent asks before it spends credits unless the user set that chat to Full access.
// ---------------------------------------------------------------------------
type HomeNotice = { text: string; warn?: boolean }
/** What an example does: its request, and how many photos it asks for first (none for words alone). */
type UseCase = { request(files: readonly string[]): string; photos?: number }

function HomeSuggestions({ t, site, onUse }: { t: T; site: Site; onUse(id: SuggestionId): void }) {
  return (
    <ul className="meshy-suggest">
      {SUGGESTIONS.map(({ id, cover }) => (
        <li key={id}>
          <button type="button" className="meshy-suggest-item" onClick={() => onUse(id)}>
            <span className="meshy-suggest-cover">
              <img src={mediaUrl(site, cover)} alt="" draggable={false} />
            </span>
            <span>{t(`home.suggest.${id}`)}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}

/**
 * The ChatGPT app's video layer: the page dimmed around what it shows, with a close button on it.
 * Escape, the close button or a click on the dimmed page closes it.
 */
function MediaLayer({ t, label, onClose, children }: { t: T; label: string; onClose(): void; children: React.ReactNode }) {
  const closeRef = useRef<HTMLButtonElement>(null)
  // A drag that turns a model and lets go over the backdrop is not a click on it.
  const pressedBackdrop = useRef(false)
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null
    closeRef.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      back?.focus?.()
    }
  }, [onClose])
  return (
    <div
      className="meshy-video-layer"
      role="dialog"
      aria-modal="true"
      aria-label={label}
      onPointerDown={(event) => {
        pressedBackdrop.current = event.target === event.currentTarget
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && pressedBackdrop.current) onClose()
      }}
    >
      <div className="meshy-video">
        {children}
        <button ref={closeRef} type="button" className="meshy-video-close" aria-label={t('close')} onClick={onClose}>
          <HomeIcon name="x" size={20} />
        </button>
      </div>
    </div>
  )
}

/** The intro video in the media layer, muted and playing on its own. */
function VideoPanel({ t, src, label, onClose }: { t: T; src: string; label: string; onClose(): void }) {
  return (
    <MediaLayer t={t} label={label} onClose={onClose}>
      <video src={src} autoPlay muted playsInline controls />
    </MediaLayer>
  )
}

/** A section's heading, and the line under it where it has one. */
function HomeHeading({ id, title, subtitle }: { id: string; title: string; subtitle?: string }) {
  return (
    <div className="meshy-home-heading">
      <h2 id={id} className="meshy-h2">{title}</h2>
      {subtitle && <p>{subtitle}</p>}
    </div>
  )
}

const STEP_ICONS = { 1: 'message2', 2: 'wand', 3: 'download' } as const

/** Three numbered cards: what to ask, what the agent does, where the model goes. */
function HomeSteps({ t }: { t: T }) {
  return (
    <section className="meshy-block" aria-labelledby="meshy-how">
      <HomeHeading id="meshy-how" title={t('home.how')} />
      <ol className="meshy-steps">
        {([1, 2, 3] as const).map((n) => (
          <li key={n} className="meshy-step">
            <span className="meshy-step-n">{n}</span>
            <span className="meshy-step-copy">
              <span className="meshy-step-title">
                <HomeIcon name={STEP_ICONS[n]} stroke={1.8} />
                {t(`home.how.${n}.title`)}
              </span>
              <span className="meshy-step-body">{t(`home.how.${n}.body`)}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}

/** The ChatGPT app's pill button: lime for the one thing to do, outlined for the rest. */
function PillButton({ primary, icon, disabled, onClick, children }: {
  primary?: boolean
  icon?: React.ReactNode
  disabled?: boolean
  onClick(): void
  children: React.ReactNode
}) {
  return (
    <button type="button" className="meshy-pill-btn" data-primary={primary || undefined} disabled={disabled} onClick={onClick}>
      {icon}
      {children}
    </button>
  )
}

function HomeBanner({ t, site, onStart, onExamples }: { t: T; site: Site; onStart(): void; onExamples(): void }) {
  return (
    <section className="meshy-start">
      <img src={mediaUrl(site, BANNER_ART)} alt="" loading="lazy" draggable={false} />
      <div className="meshy-start-copy">
        <span className="meshy-start-eyebrow">{t('home.banner.eyebrow')}</span>
        <h2>{t('home.banner.title')}</h2>
        <p>{t('home.banner.body')}</p>
        <div className="meshy-start-actions">
          <PillButton primary icon={<HomeIcon name="arrowRight" />} onClick={onStart}>{t('home.banner.start')}</PillButton>
          <PillButton onClick={onExamples}>{t('home.banner.examples')}</PillButton>
        </div>
      </div>
    </section>
  )
}

/**
 * The example gallery: a category rail (sticky beside the cards on a wide page, a chip row on a
 * narrow one) and one card per example, whose button starts it.
 */
function HomePresets({ t, site, onUse, sectionRef, focus }: {
  t: T
  site: Site
  onUse(preset: (typeof PRESETS)[number]): void
  sectionRef: React.RefObject<HTMLElement | null>
  /** An example the welcome sent here: shown under a filter that has it, scrolled to and outlined for a moment. */
  focus?: PresetId
}) {
  const [filter, setFilter] = useState<PresetFilter>(() => {
    const preset = PRESETS.find((p) => p.id === focus)
    return !preset || ('featured' in preset && preset.featured) ? 'all' : preset.category
  })
  useEffect(() => {
    const card = focus && sectionRef.current?.querySelector<HTMLElement>(`[data-preset="${focus}"]`)
    if (!card) return
    card.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' })
    card.dataset.focus = ''
    const done = setTimeout(() => { delete card.dataset.focus }, 2400)
    return () => clearTimeout(done)
  }, [focus, sectionRef])
  return (
    <section ref={sectionRef} className="meshy-block meshy-presets" aria-labelledby="meshy-presets">
      <HomeHeading id="meshy-presets" title={t('home.presets')} />
      <div className="meshy-presets-body">
        <ul className="meshy-rail" aria-label={t('home.presets.filter')}>
          {PRESET_FILTERS.map((item) => (
            <li key={item}>
              <button type="button" className="meshy-rail-item" aria-pressed={item === filter} onClick={() => setFilter(item)}>
                {t(`home.cat.${item}`)}
              </button>
            </li>
          ))}
        </ul>
        <ul className="meshy-preset-list">
          {filterPresets(PRESETS, filter).map((preset) => {
            const title = t(`home.preset.${preset.id}.title`)
            return (
              <li key={preset.id} className="meshy-preset" data-preset={preset.id}>
                <span className="meshy-preset-cover" data-fit={'fit' in preset ? preset.fit : undefined}>
                  <img src={mediaUrl(site, preset.cover)} alt={title} loading="lazy" draggable={false} />
                </span>
                <span className="meshy-preset-text">
                  <h3>{title}</h3>
                  <p>{t(`home.preset.${preset.id}.body`)}</p>
                  <span><span className="meshy-tag">{t(`home.cat.${preset.category}`)}</span></span>
                  <span className="meshy-preset-cta">
                    <PillButton primary icon={<HomeIcon name="sparkles" />} onClick={() => onUse(preset)}>
                      {t('home.presets.tryThis')}
                    </PillButton>
                  </span>
                </span>
              </li>
            )
          })}
        </ul>
      </div>
    </section>
  )
}

const TIP_ICONS = { skills: 'messageCircle', formats: 'box', credits: 'gift' } as const
const TIP_VALUES = { credits: NEW_ACCOUNT_CREDITS, models: NEW_ACCOUNT_MODELS }

/** Three short tips, each a line or two. */
function HomeTips({ t }: { t: T }) {
  return (
    <section className="meshy-block" aria-labelledby="meshy-tips">
      <HomeHeading id="meshy-tips" title={t('home.tips')} />
      <ul className="meshy-tips">
        {(['skills', 'formats', 'credits'] as const).map((id) => (
          <li key={id} className="meshy-tip">
            <HomeIcon name={TIP_ICONS[id]} size={20} stroke={1.8} />
            <span className="meshy-step-copy">
              <span className="meshy-tip-title">{t(`home.tips.${id}.title`, TIP_VALUES)}</span>
              <span className="meshy-step-body">{t(`home.tips.${id}.body`, TIP_VALUES)}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

type ShowcaseWork = (typeof WORKS)[number]

/**
 * The Showcase tab: the best work made with Meshy, as DrawAI shows its own: a picture and its name,
 * the turntable on hover, and a click opens it large. Nothing here asks for one like it. The works with a
 * model come first, the detailed ones and then the low-poly ones, then those shown by their film only (WORK_GROUPS).
 */
function HomeShowcase({ t, site }: { t: T; site: Site }) {
  const [open, setOpen] = useState<ShowcaseWork>()
  // One close for the layer's life: a new one on each render would move the focus back to its close button.
  const close = useCallback(() => setOpen(undefined), [])
  return (
    <>
      {/* The tabs already name the page; the heading stays for screen readers. */}
      <h2 id="meshy-showcase-title" className="meshy-sr-only">{t('tabs.showcase')}</h2>
      {/* Up to three parts, each a section of the page with its usual heading and spacing. */}
      {WORK_GROUPS.filter((group) => group.works.length > 0).map((group) => (
        <section key={group.id} className="meshy-block" aria-labelledby={`meshy-works-${group.id}`}>
          <HomeHeading id={`meshy-works-${group.id}`} title={t(`home.work.group.${group.id}`)} />
          <ul className="meshy-works">
            {group.works.map((work) => (
              <WorkCard key={work.id} t={t} site={site} work={work} onOpen={() => setOpen(work)} />
            ))}
          </ul>
        </section>
      ))}
      {open && <WorkPreview t={t} site={site} work={open} onClose={close} />}
    </>
  )
}

const reducedMotion = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** A work's still, in a box of its final size whether or not the picture is published or loaded yet. */
function WorkStill({ site, work, alt }: { site: Site; work: ShowcaseWork; alt: string }) {
  const image = workMediaUrl(site, work.image)
  return image ? <img src={image} alt={alt} loading="lazy" draggable={false} /> : <MeshyGlyph size={28} />
}

/** DrawAI's play and pause marks (its creatorIcon, filled, as on its cards). */
const PLAY_MARKS = { play: 'M7 4v16l12-8z', pause: 'M7 5h3v14H7zM14 5h3v14h-3z' } as const

function PlayMark({ name }: { name: keyof typeof PLAY_MARKS }) {
  return (
    <svg width={11} height={11} viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={PLAY_MARKS[name]} />
    </svg>
  )
}

/** Seconds as DrawAI's player shows them: m:ss. */
const clock = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds || 0))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** Each turntable's length, read once from its own metadata (a few KB: the files start with it). */
const videoLengths = new Map<string, number>()

function useVideoLength(src: string | null): number | undefined {
  const [length, setLength] = useState(() => (src ? videoLengths.get(src) : undefined))
  useEffect(() => {
    if (!src) return
    const known = videoLengths.get(src)
    if (known !== undefined) {
      setLength(known)
      return
    }
    const probe = document.createElement('video')
    probe.preload = 'metadata'
    probe.muted = true
    const stop = () => {
      probe.removeAttribute('src')
      probe.load()
    }
    const read = () => {
      if (Number.isFinite(probe.duration) && probe.duration > 0) {
        videoLengths.set(src, probe.duration)
        setLength(probe.duration)
      }
      stop()
    }
    probe.addEventListener('loadedmetadata', read, { once: true })
    probe.src = src
    return () => {
      probe.removeEventListener('loadedmetadata', read)
      stop()
    }
  }, [src])
  return length
}

/**
 * One work: only its still, and the turntable over it while the pointer is on it. A work with a model shows no
 * player control (it is not a video to watch, its preview turns the model); a film's card keeps DrawAI's.
 */
function WorkCard({ t, site, work, onOpen }: { t: T; site: Site; work: ShowcaseWork; onOpen(): void }) {
  const title = t(`home.work.${work.id}.title`)
  const video = workMediaUrl(site, work.video)
  const hasModel = work.models.length > 0
  const control = !!video && !hasModel
  const length = useVideoLength(control ? video : null)
  const [playing, setPlaying] = useState(false)
  const videoRef = useRef<HTMLVideoElement>(null)
  const fillRef = useRef<HTMLSpanElement>(null)
  /** How far it has played, m:ss; the page renders again only when the second changes. */
  const [elapsed, setElapsed] = useState('0:00')
  // While it plays, the bar follows every frame.
  useEffect(() => {
    if (!playing || !control) return
    let frame = 0
    const tick = () => {
      const v = videoRef.current
      if (v && v.duration > 0) {
        if (fillRef.current) fillRef.current.style.transform = `scaleX(${Math.min(1, v.currentTime / v.duration)})`
        setElapsed(clock(v.currentTime))
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(frame)
      if (fillRef.current) fillRef.current.style.transform = ''
      setElapsed('0:00')
    }
  }, [playing, control])
  return (
    <li>
      <button
        type="button"
        className="meshy-work-open"
        aria-label={hasModel ? t('home.work.withModel', { title }) : video ? t('home.work.withTurntable', { title }) : title}
        onClick={() => {
          setPlaying(false)
          onOpen()
        }}
        onPointerEnter={video ? (e) => { if (e.pointerType === 'mouse' && !reducedMotion()) setPlaying(true) } : undefined}
        onPointerLeave={video ? () => setPlaying(false) : undefined}
      >
        <span className="meshy-work-cover">
          <WorkStill site={site} work={work} alt={title} />
          {playing && video && (
            // No picture-in-picture or casting buttons over a preview (Edge puts one on any video it hovers).
            <video ref={videoRef} src={video} muted loop autoPlay playsInline disablePictureInPicture disableRemotePlayback aria-hidden="true" onError={() => setPlaying(false)} />
          )}
          {/*
            One control in the corner. At rest, DrawAI's card mark: play and the turntable's length (held hidden
            until the length is read). On hover play turns to pause, the bar opens between them and pushes the
            length to the right end, where it becomes "0:00 / 0:06"; leaving folds it back. The card's name says
            it has a turntable. A model's card has none.
          */}
          {control && (
            <span className="meshy-work-play" data-on={playing ? '' : undefined} aria-hidden="true">
              <span className="meshy-work-pill">
                <span className="meshy-work-mark"><PlayMark name="play" /><PlayMark name="pause" /></span>
                <span className="meshy-work-track"><span ref={fillRef} /></span>
                <span className="meshy-work-time" style={length === undefined ? { visibility: 'hidden' } : undefined}>
                  <span className="meshy-work-elapsed"><span>{elapsed}{'\u00a0/\u00a0'}</span></span>
                  {clock(length ?? 0)}
                </span>
              </span>
            </span>
          )}
        </span>
        {/*
          As DrawAI's cards, the name only for now. How it was made (WORKS tags, home.work.tag.* copy) is kept for later:
          to show it again, put <span>{work.tags.map((tag) => t(`home.work.tag.${tag}`)).join(' · ')}</span> after the name.
        */}
        <span className="meshy-work-caption">
          <strong>{title}</strong>
        </span>
      </button>
    </li>
  )
}

/**
 * A work opened large: its model to turn, else its turntable looping, else its still, with what it is and how it was
 * made. A work with several models opens on its first, with a row along the bottom to switch; all their files come
 * down while it is open, one model drawn at a time (WorkModel), and the row shows where each file stands.
 */
function WorkPreview({ t, site, work, onClose }: { t: T; site: Site; work: ShowcaseWork; onClose(): void }) {
  const title = t(`home.work.${work.id}.title`)
  const models: readonly WorkModelChoice[] = work.models
  const [shown, setShown] = useState(() => firstModel(work))
  const [states, setStates] = useState<Readonly<Record<string, ModelState>>>({})
  const onState = useCallback((id: string, state: ModelState) => setStates((all) => ({ ...all, [id]: state })), [])
  return (
    <MediaLayer t={t} label={title} onClose={onClose}>
      <div className="meshy-work-preview">
        <div className="meshy-work-preview-media">
          {shown ? <WorkModel t={t} site={site} work={work} shown={shown} states={states} onState={onState} title={title} />
            : work.film ? <WorkFilm t={t} site={site} work={work} title={title} />
            : <WorkBackdrop site={site} work={work} title={title} />}
          {shown && models.length > 1 && (
            <ModelPicker t={t} site={site} work={work.id} models={models} states={states} picked={shown} onPick={setShown} />
          )}
        </div>
        <div className="meshy-work-preview-text">
          <h3>{title}</h3>
          <p>{t(`home.work.${work.id}.body`, { models: listModels(work, t) })}</p>
          {/* The tags are off for now; to show them again, put back a .meshy-work-tags row of work.tags as .meshy-tag chips here. */}
        </div>
      </div>
    </MediaLayer>
  )
}

/** A small clock: a model waiting its turn to come down. */
function WaitMark() {
  return (
    <svg width={10} height={10} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  )
}

/**
 * The row to switch between a work's models, along the bottom of its preview: each model's still only (its name is
 * its accessible name and tooltip), the shown one ringed. Where each one's file stands shows on its still: in colour
 * once it is down; grey with a bar filling while it comes down; grey with a clock while it waits; grey with "!" if it
 * failed (and said to screen readers). It stays above the loading overlay (later in the media box), so a model can
 * be switched while one loads.
 */
function ModelPicker({ t, site, work, models, states, picked, onPick }: {
  t: T; site: Site; work: string; models: readonly WorkModelChoice[]; states: Readonly<Record<string, ModelState>>
  picked: string; onPick(id: string): void
}) {
  const uid = useId()
  return (
    <div className="meshy-model-picker" role="group" aria-label={t(`home.work.${work}.models`)}>
      {models.map((m) => {
        const thumb = m.thumb ? workMediaUrl(site, m.thumb) : null
        // Its name, the word the description uses, is for screen readers and the tooltip only; capitalised there ("Joy").
        const word = t(`home.work.${work}.model.${m.id}`)
        const name = word.charAt(0).toLocaleUpperCase() + word.slice(1)
        const state = states[m.id] ?? { status: 'queued' }
        const share = state.status === 'loading' && state.progress && state.progress[1] > 0 ? Math.min(1, state.progress[0] / state.progress[1]) : 0
        const note = state.status === 'loading' ? t('home.work.modelLoading', { percent: Math.round(share * 100) }) : t(`home.work.model.${state.status}`)
        return (
          <button
            key={m.id} type="button" aria-pressed={m.id === picked} aria-label={name} title={name} aria-describedby={`${uid}-${m.id}`}
            data-status={state.status} onClick={() => onPick(m.id)}
          >
            {thumb && <img src={thumb} alt="" draggable={false} />}
            {state.status === 'loading' && <span className="meshy-model-bar" aria-hidden="true"><span style={{ transform: `scaleX(${share})` }} /></span>}
            {state.status === 'queued' && <span className="meshy-model-mark" aria-hidden="true"><WaitMark /></span>}
            {state.status === 'failed' && <span className="meshy-model-mark" aria-hidden="true">!</span>}
            <span id={`${uid}-${m.id}`} className="meshy-sr-only">{note}</span>
          </button>
        )
      })}
    </div>
  )
}

/**
 * A work's turntable as a background: muted, looping, no controls, and out of the pointer's way, so a click or
 * right-click does nothing to it and Edge puts no picture-in-picture button on it; nor can it cast. Its still
 * shows until the first frame.
 */
function WorkBackdrop({ site, work, title, gone, onGone, videoRef }: {
  site: Site; work: ShowcaseWork; title: string; gone?: boolean; onGone?(): void; videoRef?: React.Ref<HTMLVideoElement>
}) {
  const video = workMediaUrl(site, work.video)
  return (
    <div className="meshy-work-backdrop" data-gone={gone ? '' : undefined} onTransitionEnd={gone ? onGone : undefined}>
      <WorkStill site={site} work={work} alt={title} />
      {video && (
        <video ref={videoRef} src={video} autoPlay muted loop playsInline disablePictureInPicture disableRemotePlayback tabIndex={-1} aria-hidden="true" />
      )}
    </div>
  )
}

/**
 * A work without a model, large: its turntable in high quality, framed as the light one, in the browser's own
 * player, as DrawAI shows its films (sound on, full screen, a timeline to drag; no sound button when the film has
 * no sound). The light turntable, likely cached from the card, plays underneath while the film comes down whole,
 * with the 3D preview's own loading overlay over it; then the film takes over from the same moment (scaled, as a
 * light one may run faster), the overlay fades out and the film fades in. Should that fail, the film streams.
 */
function WorkFilm({ t, site, work, title }: { t: T; site: Site; work: ShowcaseWork; title: string }) {
  const light = useRef<HTMLVideoElement>(null)
  const player = useRef<HTMLVideoElement>(null)
  /** The film, whole, at a local address; or its CDN address when that could not be had. */
  const [src, setSrc] = useState<string>()
  const [progress, setProgress] = useState<[number, number]>()
  const [ready, setReady] = useState(false)
  /** The film has faded in over the light turntable, which can go. */
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const abort = new AbortController()
    let local: string | undefined
    fetchModelBytes({ kind: 'film', work: work.id, site }, abort.signal, (read, total) => setProgress([read, total]))
      .then(({ data }) => {
        if (abort.signal.aborted) return
        local = URL.createObjectURL(new Blob([data as BlobPart], { type: 'video/mp4' }))
        setSrc(local)
      })
      .catch(() => {
        if (!abort.signal.aborted) setSrc(workMediaUrl(site, work.film) ?? undefined)
      })
    return () => {
      abort.abort()
      if (local) URL.revokeObjectURL(local)
    }
  }, [work.id, site])
  useEffect(() => {
    const v = player.current
    if (!v || !src) return
    let started = false
    const start = () => {
      if (started) return
      started = true
      const under = light.current
      const at = under && under.duration > 0 && v.duration > 0 ? (under.currentTime / under.duration) * v.duration : 0
      const show = () => {
        v.play().catch(() => {
          // Sound needs the page to have been used; without it, start muted (the player can turn it on).
          v.muted = true
          return v.play()
        }).catch(() => {})
        setReady(true)
        if (reducedMotion()) setShown(true)
      }
      if (at > 0.05) {
        v.addEventListener('seeked', show, { once: true })
        v.currentTime = at
      } else show()
    }
    v.addEventListener('canplay', start)
    if (v.readyState >= 3) start()
    return () => v.removeEventListener('canplay', start)
  }, [src])
  return (
    <>
      {!shown && <WorkBackdrop site={site} work={work} title={title} videoRef={light} />}
      {!shown && (
        <div className="meshy-work-fade" data-gone={ready ? '' : undefined}>
          <ViewerLoading t={t} preparing={false} progress={progress} label={t('home.work.loadingFilm')} />
        </div>
      )}
      {src && (
        <video
          ref={player} className="meshy-work-film" data-ready={ready ? '' : undefined} src={src} preload="auto"
          controls playsInline disablePictureInPicture disableRemotePlayback aria-label={title}
          onTransitionEnd={ready ? () => setShown(true) : undefined}
        />
      )}
    </>
  )
}

/** The largest a Showcase model's texture is drawn at, on a side: its 8K and 4K maps are brought down to this (texture-cap.ts). */
const WORK_TEXTURE_LIMIT = 2048

/**
 * A work's model, turning slowly and by dragging. Its files come down one at a time while the preview is open
 * (model-queue.ts): the shown one first, then the rest in order, kept as bytes; one picked before its turn jumps the
 * queue. Only one model is prepared and drawn at a time: a switch lets the drawn one go (GPU data, textures, geometry)
 * before the next is prepared from its bytes, with textures brought down to WORK_TEXTURE_LIMIT. Until the shown one is
 * drawn its turntable plays behind the 3D preview's own loading and failure overlays (stage.tsx), dimmed so they read;
 * then the turntable fades out over the model. Closing the preview cancels the download under way and lets every
 * file and the drawn model go.
 */
function WorkModel({ t, site, work, shown, states, onState, title }: {
  t: T; site: Site; work: ShowcaseWork; shown: string; states: Readonly<Record<string, ModelState>>
  onState(id: string, state: ModelState): void; title: string
}) {
  const host = useRef<HTMLDivElement>(null)
  const queue = useRef<ModelQueue | undefined>(undefined)
  const view = useRef<ModelView | undefined>(undefined)
  const [drawn, setDrawn] = useState<ViewState>({})
  const [again, setAgain] = useState(0)
  const shownRef = useRef(shown)
  shownRef.current = shown
  useEffect(() => {
    // The files down so far, by model, for this preview only (a late answer from an earlier one cannot touch them); a
    // work with one model lets its file go once it is drawn.
    const kept = new Map<string, Uint8Array>()
    const single = work.models.length === 1
    const models = createModelView<Viewer>({
      async mount(id, signal) {
        const data = kept.get(id)
        const el = host.current
        if (!data || !el) throw new Error('model not available')
        const mod = await loadViewer()
        signal.throwIfAborted()
        const viewer = await mod.mountViewer(el, data, { autoRotate: true }, { textureLimit: WORK_TEXTURE_LIMIT, signal })
        if (single) kept.delete(id)
        return viewer
      },
      onChange: setDrawn,
    })
    const loads = createModelQueue({
      ids: work.models.map((m) => m.id),
      first: shownRef.current,
      async load(id, signal, report) {
        const { data } = await fetchModelBytes({ kind: 'work', work: work.id, model: id, site }, signal, report.progress)
        signal.throwIfAborted()
        kept.set(id, data)
      },
      onChange: onState,
    })
    view.current = models
    queue.current = loads
    return () => {
      loads.close()
      models.close()
      kept.clear()
      queue.current = undefined
      view.current = undefined
    }
  }, [work.id, site, onState])
  const state = states[shown]
  const down = state?.status === 'ready'
  useEffect(() => {
    queue.current?.want(shown)
  }, [shown])
  // The shown one is drawn once its file is down; until then nothing is held but files.
  useEffect(() => {
    view.current?.show(down ? shown : undefined)
  }, [shown, down, again])
  const ready = drawn.drawn === shown
  const failure = state?.status === 'failed' ? state.error : drawn.failed?.id === shown ? drawn.failed.error : undefined
  /** The backdrop has faded out over the shown model and can go. */
  const [faded, setFaded] = useState(false)
  // A switch brings the turntable back behind the loading overlay until the next is drawn; without motion there is no fade.
  useEffect(() => {
    if (!ready) setFaded(false)
    else if (reducedMotion()) setFaded(true)
  }, [shown, ready])
  return (
    <>
      <div ref={host} className="meshy-work-model" role="img" aria-label={title} />
      {!faded && <WorkBackdrop site={site} work={work} title={title} gone={ready} onGone={() => setFaded(true)} />}
      {!ready && failure === undefined && (
        <ViewerLoading t={t} preparing={down} progress={state?.status === 'loading' ? state.progress : undefined} />
      )}
      {failure !== undefined && (
        <ViewerFailed
          t={t} error={viewerError(failure, t)}
          onRetry={() => (state?.status === 'failed' ? queue.current?.retry(shown) : setAgain((n) => n + 1))}
        />
      )}
    </>
  )
}

/** Left-sidebar Meshy page. */
export function MeshyPage({ t }: { t: T }) {
  const site = useSite()
  const locale = detectLocale(t)
  const [notice, setNotice] = useState<HomeNotice & { seq: number }>()
  const [video, setVideo] = useState(false)
  const [tab, setTab] = useState<PageTab>('explore')
  const pageRef = useRef<HTMLDivElement>(null)
  const [settings, setSettings] = useState(false)
  const [status] = usePageStatus()
  // A stage asked for a sign-in (a model the sign-in has no access to download): the settings hold it.
  const signInAsked = useSignInAsked()
  useEffect(() => {
    if (!signInAsked) return
    setSettings(true)
    signInShown()
  }, [signInAsked])
  // Where the page's links go, its one source (account-menu.ts linkSite): the account's site once
  // signed in. The pictures stay on `site`, the CDN guessed near the user.
  const linkTo = linkSite(status?.auth, site)
  const [confirmOut, setConfirmOut] = useState(false)
  const plugin = usePlugin()
  const authRev = useAuthRevision()
  // My assets reads its list ahead, so the tab opens on it rather than on a spinner.
  useEffect(() => {
    readLibrary().catch(() => {})
  }, [authRev])
  const closeVideo = useCallback(() => setVideo(false), [])
  const presetsRef = useRef<HTMLElement>(null)
  // The example a welcome card opens; its count remounts the gallery when the same one is asked for again.
  const [focus, setFocus] = useState<{ id: PresetId; seq: number }>()
  const focusSeq = useRef(0)
  const openTab = (next: PageTab, example?: PresetId) => {
    setTab(next)
    setFocus(example && { id: example, seq: ++focusSeq.current })
    pageRef.current?.scrollTo({ top: 0 })
  }
  const welcome = useWelcome(pageRef)
  // As the header tells it: signed in only with the CLI found and the sign-in accepted.
  const signedIn = status ? !!(status.cli && status.auth?.authenticated) : undefined

  const tell = (next: HomeNotice) => setNotice((prev) => ({ ...next, seq: (prev?.seq ?? 0) + 1 }))
  const signOut = async () => {
    setConfirmOut(false)
    try {
      const { status: code, data } = await api('meshy.logout', {})
      if (code !== 200) throw new Error(data.error ?? String(code))
    } catch (err) {
      tell({ text: t('error.generic', { message: String((err as Error)?.message ?? err) }), warn: true })
    }
    notifyAuthChanged()
  }

  /** Ask for the example's photos, if any, then open a new session with its request filled in. */
  const run = async ({ request, photos = 0 }: UseCase) => {
    let images: File[] = []
    if (photos > 0) {
      images = await pickImages(photos > 1)
      if (images.length === 0) return
      if (images.length > photos) return tell({ text: t('entry.tooMany', { count: photos }), warn: true })
    }
    const start = getStartSession()
    if (!start) {
      if (images.length > 0) return tell({ text: t('entry.noChat'), warn: true })
      if (await writeClipboard(request([]))) tell({ text: t('copied') })
      return
    }
    const result = await handOffToNewSession(start, images, request, t)
    if (result.status === 'failed') tell({ text: t('home.failed', { message: result.message }), warn: true })
  }
  const describe = (prompt: string) => run({ request: () => useCaseRequest('text', prompt, [], locale) })

  const startPreset = (preset: (typeof PRESETS)[number]) => {
    const prompt = t(`home.preset.${preset.id}.prompt`)
    void run({ request: (files) => useCaseRequest(preset.action, prompt, files, locale), photos: preset.action === 'photo' ? 1 : 0 })
  }
  const startSuggestion = (id: SuggestionId) => {
    switch (id) {
      case 'whatCanIMake': return setVideo(true)
      case 'lowPoly': return void describe(t('home.preset.gameLowPoly.prompt'))
      case 'rigAnimate': return void describe(t('home.preset.gameCharacter.prompt'))
      case 'photoTo3d': return void run({ request: (files) => useCaseRequest('photo', '', files, locale), photos: 4 })
      case 'textTo3d': return void describe(t('home.suggest.textTo3d.prompt'))
    }
  }

  return (
    <div ref={pageRef} className="meshy-root meshy-page">
      <div className="meshy-page-inner">
        <PageHeader
          t={t}
          tab={tab}
          onTab={openTab}
          onAccount={() => setSettings(true)}
          onSignOut={() => setConfirmOut(true)}
          status={status}
          linkTo={linkTo}
          plugin={plugin}
        />

        {tab === 'explore' && (
          <>
            <section className="meshy-home-hero" aria-labelledby="meshy-home-heading">
              <h2 id="meshy-home-heading">{t('home.heading')}</h2>
              <HomeSuggestions t={t} site={site} onUse={startSuggestion} />
            </section>
            <HomeBanner
              t={t}
              site={site}
              onStart={() => { void run({ request: () => useCaseRequest('text', '', [], locale) }) }}
              onExamples={() => openTab('examples')}
            />
            <HomeSteps t={t} />
            <HomeTips t={t} />
          </>
        )}
        {tab === 'examples' && <HomePresets key={focus?.seq} t={t} site={site} onUse={startPreset} sectionRef={presetsRef} focus={focus?.id} />}
        {tab === 'showcase' && <HomeShowcase t={t} site={site} />}
        {/* A sign-in or sign-out starts My assets afresh: the previous account's list is not shown while the new one is read. */}
        {tab === 'assets' && <MyAssets key={authRev} t={t} onCreate={() => openTab('explore')} />}

        <footer className="meshy-links meshy-small">
          <a className="meshy-textlink" href={docsUrl(linkTo)} target="_blank" rel="noreferrer">
            {t('page.docs')}
            <IconRightUpOutlineRegular size={12} />
          </a>
          <a className="meshy-textlink" href={siteUrl(linkTo)} target="_blank" rel="noreferrer">
            {t('page.site')}
            <IconRightUpOutlineRegular size={12} />
          </a>
          {/* The welcome again without the avatar menu, which only a signed-in account has. */}
          <button type="button" className="meshy-textlink" onClick={welcome.show}>{t('menu.welcome')}</button>
        </footer>
      </div>
      <Modal
        open={settings}
        onClose={() => setSettings(false)}
        title={t('page.settings')}
        closeLabel={t('close')}
        className="meshy-root meshy-settings-modal"
      >
        {settings && <MeshyPanel t={t} />}
      </Modal>
      <Modal
        open={confirmOut}
        onClose={() => setConfirmOut(false)}
        title={t('signOut.title')}
        closeLabel={t('close')}
        description={t('signOut.body')}
        footer={
          <>
            <Button variant="outline" onClick={() => setConfirmOut(false)}>{t('cancel')}</Button>
            <Button variant="primary" onClick={() => { void signOut() }}>{t('signOut')}</Button>
          </>
        }
      />
      {welcome.visible && (
        <WelcomeDialog
          t={t}
          site={site}
          linkTo={linkTo}
          version={plugin?.version}
          signedIn={signedIn}
          onDismiss={welcome.dismiss}
          onSignIn={() => setSettings(true)}
          onCreate={() => { void run({ request: () => t('welcome.try.create.prompt') }) }}
          onExample={(id) => openTab('examples', id)}
          onShowcase={() => openTab('showcase')}
          onStart={() => openTab('examples')}
        />
      )}
      {video && <VideoPanel t={t} src={introVideoUrl(site)} label={t('home.suggest.whatCanIMake')} onClose={closeVideo} />}
      {notice && <NoticeToast key={notice.seq} notice={notice} onDone={() => setNotice(undefined)} />}
    </div>
  )
}
