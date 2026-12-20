// The Meshy page's first-run welcome, after the DrawAI plugin's (dsh-drawai 0.5.5 CreatorWelcome):
// a native modal dialog with a hero, three things Meshy can do, Meshy's other tools and a
// footer. It opens by itself once per announcement (welcome-state.ts), and again from the
// page's footer.
import { useEffect, useRef, useState } from 'react'
import { IconRightUpOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import { Logo, REPO, SITES, siteUrl, type Site } from './common.tsx'
import { HomeIcon } from './home-icons.tsx'
import { mediaUrl, BANNER_ART, type PresetId } from './home.ts'
import type { T } from './locales.ts'
import { TOOL_ICONS } from './welcome-icons.ts'
import { createSeenStore, shouldOffer, WELCOME_ID } from './welcome-state.ts'

const seen = createSeenStore()

/** How soon to look again while another dialog is in the way. */
const RETRY_MS = 1200

/**
 * Whether the welcome is open: by itself once the page is on screen and nothing else is open, or on `show`.
 * Any way of closing it counts as seen.
 */
export function useWelcome(container: React.RefObject<HTMLElement | null>) {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const node = container.current
    if (!node || visible || seen.has(WELCOME_ID)) return
    let onScreen = false
    let retry: ReturnType<typeof setTimeout> | undefined
    // The page may mount behind another panel; wait until it is seen, and not over the host's own dialogs.
    const offer = () => {
      clearTimeout(retry)
      if (shouldOffer({ id: WELCOME_ID, seen, node, doc: document })) setVisible(true)
      else if (onScreen && !document.hidden && !seen.has(WELCOME_ID)) retry = setTimeout(offer, RETRY_MS)
    }
    const observer = typeof IntersectionObserver === 'function'
      ? new IntersectionObserver(([entry]) => {
        onScreen = !!entry?.isIntersecting
        if (onScreen) offer()
      })
      : null
    if (observer) observer.observe(node)
    else {
      onScreen = true
      offer()
    }
    document.addEventListener('visibilitychange', offer)
    return () => {
      clearTimeout(retry)
      observer?.disconnect()
      document.removeEventListener('visibilitychange', offer)
    }
  }, [container, visible])
  const dismiss = () => {
    seen.add(WELCOME_ID)
    setVisible(false)
  }
  return { visible, show: () => setVisible(true), dismiss }
}

/**
 * What Meshy can do, one card each, with the ChatGPT app's own pictures on Meshy's CDN. Text / image
 * to 3D starts a new session with its request in the message box (`onCreate`); the others open the
 * example in the Examples tab that shows it best.
 */
const TRIES = [
  { id: 'create', media: 'home-image-to-3d-cover-bbcf90d8860850ea' },
  // Games: the game-props example's own cover, a set of medieval game assets (the user's pick), opening that example.
  { id: 'games', preset: 'gameProps', media: 'home-batch-models-cover-188be3680695da1f' },
  { id: 'print', preset: 'catLamp', media: 'lamp_header_1-3340552d870fb8a2' },
] as const satisfies readonly { id: string; preset?: PresetId; media: string }[]

/** Meshy's main plugins for other apps, each on its own integrations page (checked to exist on both sites). */
const TOOLS = [
  { id: 'blender', path: '/integrations/blender', icon: TOOL_ICONS.blender },
  { id: 'unity', path: '/integrations/unity', icon: TOOL_ICONS.unity },
  // The official mark is white: on a dark tile, as the website's (dark) integrations page shows it.
  { id: 'unreal', path: '/integrations/unreal-engine', icon: TOOL_ICONS.unreal, dark: true },
] as const
/** Every plugin: the integrations page. */
const ALL_TOOLS = '/integrations'

/** A picture from the CDN in a box of its final size: without network the box keeps its colour and the picture stays out. */
function Media({ src, className }: { src: string; className: string }) {
  const [failed, setFailed] = useState(false)
  return <span className={className}>{!failed && <img src={src} alt="" draggable={false} onError={() => setFailed(true)} />}</span>
}

function StarMark() {
  return (
    <svg width={16} height={16} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M12 3l2.9 5.9 6.6 1-4.8 4.6 1.2 6.5L12 18l-5.9 3 1.2-6.5-4.8-4.6 6.6-1Z" fill="#f9c74f" />
    </svg>
  )
}

export function WelcomeDialog({ t, site, linkTo, version, signedIn, onDismiss, onSignIn, onCreate, onExample, onShowcase, onStart }: {
  t: T
  /** For the pictures, from the CDN near the user. */
  site: Site
  /** Where the website and plugin links go: the account's site once signed in (account-menu.ts linkSite). */
  linkTo: Site
  version: string | undefined
  /** Undefined while the account is read; the footer's main button signs in until it is known to be signed in. */
  signedIn: boolean | undefined
  /** Closing by any way; the actions below close it first. */
  onDismiss(): void
  /** The page's own sign-in, the account and plugin settings. */
  onSignIn(): void
  /** Text / image to 3D: a new session with `welcome.try.create.prompt` in its message box, for the user to send. */
  onCreate(): void
  onExample(preset: PresetId): void
  onShowcase(): void
  /** "Start creating": the Examples tab. */
  onStart(): void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  // A press inside that is let go over the backdrop is not a click on the backdrop.
  const pressedBackdrop = useRef(false)
  const close = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const node = dialog.current
    if (!node) return
    if (!node.open) node.showModal()
    // The first focus is the close button, so Enter does not leave for another site.
    close.current?.focus()
    return () => node.close()
  }, [])
  const then = (run: () => void) => () => {
    onDismiss()
    run()
  }
  const signedOut = signedIn === false
  return (
    <dialog
      ref={dialog}
      className="meshy-root meshy-welcome"
      aria-label={t('welcome.title')}
      onCancel={(event) => {
        event.preventDefault()
        onDismiss()
      }}
      onPointerDown={(event) => { pressedBackdrop.current = event.target === dialog.current }}
      onClick={(event) => { if (event.target === dialog.current && pressedBackdrop.current) onDismiss() }}
    >
      <div className="meshy-welcome-sheet">
        <button ref={close} type="button" className="meshy-welcome-close" onClick={onDismiss} aria-label={t('welcome.close')}>
          <HomeIcon name="x" size={16} />
        </button>
        <div className="meshy-welcome-scroll">
          <div className="meshy-welcome-hero">
            {/* Meshy's mushroom crew, the picture behind "Meet Meshy 3D"; without network the hero keeps its ground. */}
            <Media className="meshy-welcome-hero-art" src={mediaUrl(site, BANNER_ART)} />
            <div className="meshy-welcome-title">
              <Logo size={30} />
              <h2>{t('welcome.title')}</h2>
              {version && <span>v{version}</span>}
            </div>
            <p>{t('welcome.lead')}</p>
            <a className="meshy-welcome-star" href={REPO} target="_blank" rel="noreferrer">
              <StarMark />
              {t('page.star')}
              <IconRightUpOutlineRegular size={12} />
            </a>
          </div>
          <div className="meshy-welcome-body">
            <div className="meshy-welcome-row">
              <h3>{t('welcome.try')}</h3>
              <button type="button" className="meshy-welcome-more" onClick={then(onShowcase)}>
                {t('welcome.showcase')}
                <HomeIcon name="arrowRight" size={15} />
              </button>
            </div>
            <div className="meshy-welcome-tries">
              {TRIES.map((item) => (
                <button key={item.id} type="button" className="meshy-welcome-card" data-kind={item.id} onClick={then('preset' in item ? () => onExample(item.preset) : onCreate)}>
                  <Media className="meshy-welcome-card-media" src={mediaUrl(site, item.media)} />
                  <span className="meshy-welcome-card-copy">
                    <strong>
                      {t(`welcome.try.${item.id}`)}
                      <HomeIcon name="arrowRight" size={15} />
                    </strong>
                    <small>{t(`welcome.try.${item.id}.body`)}</small>
                  </span>
                </button>
              ))}
            </div>
            <div className="meshy-welcome-row">
              <h3>{t('welcome.tools')}</h3>
              <a className="meshy-welcome-more" href={siteUrl(linkTo, ALL_TOOLS)} target="_blank" rel="noreferrer">
                {t('welcome.tools.seeAll')}
                <HomeIcon name="arrowRight" size={15} />
              </a>
            </div>
            {/* One row of four: the icon and the name; what each one is shows on hover. */}
            <div className="meshy-welcome-tools">
              <a href={siteUrl(linkTo)} target="_blank" rel="noreferrer" title={SITES[linkTo].host}>
                <Logo size={28} />
                <strong>{t('page.site')}</strong>
                <IconRightUpOutlineRegular size={12} />
              </a>
              {TOOLS.map((tool) => (
                <a key={tool.id} href={siteUrl(linkTo, tool.path)} target="_blank" rel="noreferrer" title={t(`welcome.tools.${tool.id}.detail`)}>
                  <span className="meshy-welcome-tool-mark" data-dark={'dark' in tool || undefined}><img src={tool.icon} alt="" draggable={false} /></span>
                  <strong>{t(`welcome.tools.${tool.id}`)}</strong>
                  <IconRightUpOutlineRegular size={12} />
                </a>
              ))}
            </div>
          </div>
        </div>
        <div className="meshy-welcome-foot">
          <button type="button" className="meshy-welcome-later" onClick={onDismiss}>{t('welcome.later')}</button>
          {/* Both labels share the button, so it keeps one width while the account is read. */}
          <button type="button" className="meshy-welcome-primary" onClick={then(signedOut ? onSignIn : onStart)}>
            <span aria-hidden={signedOut || undefined} data-off={signedOut || undefined}>
              {t('welcome.start')}
              <HomeIcon name="arrowRight" size={15} />
            </span>
            <span aria-hidden={!signedOut || undefined} data-off={!signedOut || undefined}>{t('signIn')}</span>
          </button>
        </div>
      </div>
    </dialog>
  )
}

// ---------------------------------------------------------------------------
// Stylesheet: dsh's theme tokens for the sheet; the hero keeps Meshy's dark ground and lime in both themes.
// About 840 × 600 at full size (DrawAI's is 710 × 598).
// ---------------------------------------------------------------------------
const CSS = `
dialog.meshy-welcome{--mw-ink:var(--dsw-alias-label-primary,#18181b);--mw-muted:var(--dsw-alias-label-secondary,#63636e);--mw-edge:var(--dsw-alias-border-l2,#e4e4e7);--mw-wash:color-mix(in srgb,var(--mw-ink) 5%,transparent);position:fixed;inset:0;box-sizing:border-box;width:min(840px,calc(100vw - 48px));max-width:none;max-height:none;margin:auto;padding:0;overflow:hidden;border:0;border-radius:22px;background:var(--dsw-alias-bg-base,#fff);color:var(--mw-ink);font-family:inherit;font-size:14px;line-height:1.55;text-align:left;box-shadow:0 28px 90px rgb(0 0 0 / .28),0 0 0 1px var(--mw-edge)}
.meshy-welcome::backdrop{background:rgb(10 12 8 / .5);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}
.meshy-welcome *,.meshy-welcome *::before,.meshy-welcome *::after{box-sizing:border-box}
.meshy-welcome :is(h2,h3,p){margin:0;color:inherit}
.meshy-welcome :where(.meshy-welcome-close,.meshy-welcome-star,.meshy-welcome-more,.meshy-welcome-card,.meshy-welcome-tools a,.meshy-welcome-later,.meshy-welcome-primary){appearance:none;display:inline-flex;align-items:center;justify-content:center;gap:7px;margin:0;padding:0;border:0;background:none;color:inherit;font:inherit;text-align:left;text-decoration:none;cursor:pointer;transition:transform .16s,background-color .16s}
.meshy-welcome :is(a,button):focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,#beef54);outline-offset:2px}
.meshy-welcome svg,.meshy-welcome img{display:block;flex-shrink:0}
.meshy-welcome-sheet{display:flex;flex-direction:column;max-height:min(92dvh,900px)}
.meshy-welcome-scroll{min-height:0;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin}
.meshy-welcome-hero{position:relative;isolation:isolate;overflow:hidden;padding:22px 26px 20px;color:#f6f8f2;background:linear-gradient(108deg,#0f110e 0%,#151b0f 52%,#202c12 100%)}
.meshy-welcome-hero-art{position:absolute;top:0;right:0;bottom:0;z-index:-1;width:56%;-webkit-mask-image:linear-gradient(90deg,transparent 0,#000 45%);mask-image:linear-gradient(90deg,transparent 0,#000 45%)}
.meshy-welcome-hero-art img{width:100%;height:100%;object-fit:cover;object-position:center 40%}
.meshy-welcome-title{display:flex;align-items:center;gap:10px}
.meshy-welcome-title .meshy-logo{width:30px;height:30px;border-radius:9px}
.meshy-welcome-title h2{font-size:24px;font-weight:720;line-height:1.3;letter-spacing:-.035em}
.meshy-welcome-title span{padding:1px 7px;border-radius:7px;background:rgb(255 255 255 / .12);color:#d8f59a;font-size:12px;font-weight:600;backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}
.meshy-welcome-hero p{max-width:60%;margin:6px 0 14px;color:#c8cdc2;font-size:14px;line-height:1.5;text-shadow:0 1px 8px rgb(0 0 0 / .4)}
.meshy-welcome .meshy-welcome-star{padding:6px 12px;border-radius:9px;background:rgb(255 255 255 / .1);box-shadow:inset 0 0 0 1px rgb(255 255 255 / .14);color:#fff;font-size:13px;font-weight:600;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px)}
.meshy-welcome-star svg:last-child{opacity:.75}
.meshy-welcome-star:hover{background:rgb(255 255 255 / .17);transform:translateY(-1px)}
.meshy-welcome .meshy-welcome-close{position:absolute;top:12px;right:12px;z-index:1;width:28px;height:28px;border-radius:50%;corner-shape:round;background:rgb(15 17 14 / .55);color:#f6f8f2;backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);box-shadow:inset 0 0 0 1px rgb(255 255 255 / .16)}
.meshy-welcome-close:hover{background:rgb(15 17 14 / .75)}
.meshy-welcome-body{padding:18px 26px 20px}
.meshy-welcome-body h3{font-size:15px;font-weight:650;line-height:22px}
.meshy-welcome-row{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:4px}
.meshy-welcome .meshy-welcome-more{gap:4px;color:var(--mw-ink);font-size:13px;font-weight:550}
.meshy-welcome-more:hover{text-decoration:underline;text-underline-offset:3px}
.meshy-welcome-tries,.meshy-welcome-tools{display:grid;gap:12px;margin-top:10px}
.meshy-welcome-tries{grid-template-columns:repeat(3,minmax(0,1fr));margin-bottom:18px}
.meshy-welcome .meshy-welcome-card{--mw-hue:#86c51d;display:flex;flex-direction:column;align-items:stretch;justify-content:flex-start;gap:0;overflow:hidden;border-radius:14px;background:color-mix(in srgb,var(--mw-hue) 13%,var(--dsw-alias-bg-base,#fff))}
.meshy-welcome-card[data-kind=games]{--mw-hue:#8b6cf0}
.meshy-welcome-card[data-kind=print]{--mw-hue:#e8a332}
.meshy-welcome-card-media{position:relative;display:block;aspect-ratio:4/3;overflow:hidden;background:color-mix(in srgb,var(--mw-hue) 24%,var(--dsw-alias-bg-base,#fff))}
/* As the Examples tab shows these same pictures (.meshy-preset-cover): a 4:3 box the picture fills. */
.meshy-welcome-card-media img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;transition:transform .3s}
.meshy-welcome-card-copy{display:flex;flex-direction:column;gap:2px;padding:9px 12px 11px}
.meshy-welcome-card strong{display:flex;align-items:center;justify-content:space-between;gap:6px;color:var(--mw-ink);font-size:14px;font-weight:600;line-height:20px}
.meshy-welcome-card strong svg{color:color-mix(in srgb,var(--mw-hue) 70%,var(--mw-ink))}
.meshy-welcome-card small{color:var(--mw-muted);font-size:13px;font-weight:400;line-height:20px}
.meshy-welcome-card:hover{transform:translateY(-2px)}
.meshy-welcome-card:hover .meshy-welcome-card-media img{transform:scale(1.03)}
.meshy-welcome-tools{grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
.meshy-welcome .meshy-welcome-tools a{justify-content:flex-start;gap:10px;min-width:0;padding:9px 10px;border:1px solid var(--mw-edge);border-radius:12px}
.meshy-welcome-tools a:hover{background:var(--mw-wash)}
.meshy-welcome-tools strong{flex:1;min-width:0;overflow:hidden;font-size:13px;font-weight:600;line-height:20px;text-overflow:ellipsis;white-space:nowrap}
.meshy-welcome-tools a>svg:last-child{color:var(--mw-muted);opacity:0;transition:opacity .16s}
.meshy-welcome-tools a:is(:hover,:focus-visible)>svg:last-child{opacity:1}
.meshy-welcome-tools .meshy-logo{width:28px;height:28px;border-radius:8px}
.meshy-welcome-tool-mark{display:inline-flex;align-items:center;justify-content:center;flex:none;width:28px;height:28px;border-radius:8px;background:#fff;box-shadow:inset 0 0 0 1px rgb(0 0 0 / .08)}
.meshy-welcome-tool-mark img{width:18px;height:18px}
.meshy-welcome-tool-mark[data-dark]{background:#17181c;box-shadow:none}
.meshy-welcome-foot{display:flex;align-items:center;justify-content:flex-end;gap:8px;padding:12px 26px;border-top:1px solid var(--mw-edge)}
.meshy-welcome .meshy-welcome-later,.meshy-welcome .meshy-welcome-primary{padding:8px 15px;border-radius:10px;font-size:13px;font-weight:600;white-space:nowrap}
.meshy-welcome-later:hover{background:var(--mw-wash)}
.meshy-welcome .meshy-welcome-primary{display:inline-grid;background:var(--meshy-accent,#beef54);color:#0d0d0d}
.meshy-welcome-primary:hover{background:var(--meshy-accent-hover,#b1ed30)}
.meshy-welcome-primary>span{grid-area:1/1;display:inline-flex;align-items:center;justify-content:center;gap:6px}
.meshy-welcome-primary>span[data-off]{visibility:hidden}
@media (max-width:760px){.meshy-welcome-tools{grid-template-columns:repeat(2,minmax(0,1fr))}.meshy-welcome-hero p{max-width:62%}}
@media (max-width:690px){.meshy-welcome-title h2{font-size:21px}.meshy-welcome-title{gap:8px}.meshy-welcome-title .meshy-logo{width:26px;height:26px}.meshy-welcome-hero{padding:18px 18px 16px}.meshy-welcome-body{padding:14px 18px 16px}.meshy-welcome-hero p{max-width:60%;margin:6px 0 12px;font-size:13px}.meshy-welcome-hero-art{width:62%}.meshy-welcome-foot{padding:10px 18px}.meshy-welcome-card small{font-size:12px;line-height:18px}.meshy-welcome-tries,.meshy-welcome-tools{gap:8px}.meshy-welcome-tries{margin-bottom:16px}}
@media (max-width:545px){dialog.meshy-welcome{border-radius:18px}.meshy-welcome-tries{grid-template-columns:1fr;margin-bottom:14px}.meshy-welcome .meshy-welcome-card{flex-direction:row;align-items:center}.meshy-welcome-card-media{flex:none;width:104px;align-self:stretch;aspect-ratio:auto}.meshy-welcome-card-copy{flex:1;min-width:0}.meshy-welcome-hero p{max-width:none}.meshy-welcome-hero-art{width:100%;opacity:.35;-webkit-mask-image:none;mask-image:none}}
@media (max-width:385px){.meshy-welcome .meshy-welcome-more{font-size:12px}.meshy-welcome-title span{display:none}.meshy-welcome .meshy-welcome-star{gap:4px;padding:6px 9px;font-size:12px}}
@media (prefers-reduced-motion:reduce){.meshy-welcome :is(button,a),.meshy-welcome-card-media img{transition:none}.meshy-welcome :is(button,a):hover,.meshy-welcome-card:hover .meshy-welcome-card-media img{transform:none}}
.meshy-preset{transition:box-shadow .3s}
.meshy-preset[data-focus]{box-shadow:0 0 0 2px var(--meshy-accent,#beef54)}
button.meshy-textlink{appearance:none;margin:0;padding:0;border:0;background:none;font:inherit;cursor:pointer}
`

function ensureWelcomeStyles(): void {
  if (typeof document === 'undefined') return
  const id = 'meshy-dsh/welcome.css'
  let tag = document.querySelector<HTMLStyleElement>(`style[data-plugin-css="${id}"]`)
  if (!tag) {
    tag = document.createElement('style')
    tag.dataset.plugin = 'meshy-dsh'
    tag.dataset.pluginCss = id
    document.head.append(tag)
  }
  if (tag.textContent !== CSS) tag.textContent = CSS
}

ensureWelcomeStyles()
