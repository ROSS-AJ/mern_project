import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { EDITOR_URL, isSignedIn } from './router'
import { PageLink } from './LegalPages'
import { ExportDrawing, LabelDrawing, SplitDrawing } from './HomeDrawings'
import { ScoreBackdrop, ScoreCredits } from './ScoreBackdrop'
import logoUrl from './assets/partwise-logo.png'

/*
 * The home page (/): the title over the moving score, then the editor's three
 * steps, each with a small looping drawing of what happens in it.
 */

/** Same numbers on every render, so the drawings don't jump. */
function seeded(seed: number) {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return s / 2147483647
  }
}

function Step({ number, title, children, drawing }: { number: number; title: string; children: ReactNode; drawing: ReactNode }) {
  return (
    <section className="home-step">
      <div className="home-step-text">
        <span className="home-step-number">{number}</span>
        <h2>{title}</h2>
        {children}
      </div>
      {drawing}
    </section>
  )
}

const Chevron = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m9 18 6-6-6-6" />
  </svg>
)

/**
 * The bottom edge of the header's paper, torn by hand: one 240 px tile that
 * repeats across the page (it starts and ends at the same height, so the
 * repeats join up). Used as a CSS mask, so only its shape matters.
 */
const TORN_EDGE = (() => {
  const rand = seeded(7)
  const points: string[] = []
  for (let x = 0; x < 240; x += 3 + rand() * 7) points.push(`${x.toFixed(1)} ${(4 + rand() * 7).toFixed(1)}`)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 12" preserveAspectRatio="none"><path d="M0 0H240V7L${points.reverse().join('L')}L0 7Z"/></svg>`
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
})()

/** How far the page scrolls while the strip rips; the page itself holds still meanwhile. */
const RIP_PX = 160

/**
 * Ties the header strip's rip to the scroll: over the first RIP_PX of scrolling
 * the tear runs across (--rip goes 0 → 1) and the strip lifts in the middle of
 * it (--lift, 0 → 1 → 0). Scrolling back up mends it. Set straight on the
 * header, so scrolling doesn't re-render the page.
 */
function useRip() {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    let frame = 0
    const update = () => {
      frame = 0
      const rip = Math.min(1, Math.max(0, window.scrollY / RIP_PX))
      ref.current?.style.setProperty('--rip', rip.toFixed(4))
      ref.current?.style.setProperty('--lift', (4 * rip * (1 - rip)).toFixed(4))
    }
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update) }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      cancelAnimationFrame(frame)
    }
  }, [])
  return ref
}

export function HomePage() {
  const signedIn = isSignedIn()
  const headerRef = useRip()
  return (
    <div className="home">
      <header ref={headerRef} className="home-header" style={{ '--pw-torn-edge': TORN_EDGE } as CSSProperties}>
        <span className="home-header-paper" aria-hidden="true"><span className="home-paper-fibres" /><span className="home-paper-face" /></span>
        <PageLink to="/">
          <span className="home-brand">
            <img className="brand-mark" src={logoUrl} alt="" />
            <span>Partwise</span>
          </span>
        </PageLink>
        <nav aria-label="Main">
          <a className="home-nav-extra" href="#how">How it works</a>
          {signedIn
            ? <PageLink to="/dashboard" className="home-header-login">Dashboard</PageLink>
            : <PageLink to="/login" className="home-header-login">Log in</PageLink>}
          <a className="home-header-cta" href={EDITOR_URL}>Open editor</a>
        </nav>
      </header>

      {/* The hero holds still under the header while the strip rips (RIP_PX of scrolling) */}
      <div className="home-intro" style={{ '--rip-px': `${RIP_PX}px` } as CSSProperties}>
      <section className="home-hero">
        <ScoreBackdrop />
        <h1>Partwise</h1>
        <p className="home-steps-line">Label <span aria-hidden="true">·</span> Split <span aria-hidden="true">·</span> Export</p>
        <a className="home-cta" href={EDITOR_URL}>Open editor <Chevron /></a>
        <p className="home-cta-note">Works in your browser, no account needed</p>
      </section>
      </div>

      <div id="how" className="home-steps">
        <Step number={1} title="Label" drawing={<LabelDrawing />}>
          <p>
            Our detection system finds every staff in the PDF you upload. Give the program the instrument names in
            the order they appear on the score, from top to bottom.
          </p>
        </Step>
        <Step number={2} title="Split" drawing={<SplitDrawing />}>
          <p>
            Each page is cut along its staffs, and every player’s lines are pulled out of the score and put in
            order. If something lands in the wrong place, click and drag a Shared text or Part text box over it to
            fix it.
          </p>
        </Step>
        <Step number={3} title="Export" drawing={<ExportDrawing />}>
          <p>
            Each part is laid out on new pages and saved in its own PDF, ready to view, print and send to your
            players.
          </p>
        </Step>
      </div>

      <footer className="home-footer">
        <span>© 2026 Partwise</span>
        <PageLink to="/terms">Terms</PageLink>
        <PageLink to="/privacy">Privacy</PageLink>
        <ScoreCredits />
      </footer>
    </div>
  )
}
