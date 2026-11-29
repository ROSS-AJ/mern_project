import { useEffect, useRef, useState } from 'react'

/*
 * The home page's three step drawings, played on a real score: the first page
 * of Beethoven's Fifth (public domain, Mutopia; the same picture the
 * background uses). A pointer moves and clicks the way a person would, with
 * uneven speed, a curved path and the odd correction, so it reads like a
 * screen recording rather than a slideshow.
 *
 * Each drawing is a pure function of time t (ms) inside a loop, run by
 * useTimeline only while it is on screen.
 */

const SCORE = `${import.meta.env.BASE_URL}score-backdrop/symphony-no-5--beethoven.webp`
const SCORE_W = 1300
const SCORE_H = 1535
const INK = '#171917'
const NAVY = '#14385f'
const FONT = 'DM Sans, sans-serif'

/** The staffs on the page, in image pixels (found from the staff lines). */
const STAVES = [
  { name: 'Flute', top: 239, bottom: 280, color: '#14385f' },
  { name: 'Oboe', top: 345, bottom: 386, color: '#3f7f9e' },
  { name: 'Clarinet', top: 451, bottom: 492, color: '#315f4e' },
  { name: 'Bassoon', top: 557, bottom: 598, color: '#8a6d3b' },
  { name: 'Horn 1', top: 663, bottom: 704, color: '#8a4f7d' },
  { name: 'Horn 2', top: 769, bottom: 810, color: '#a3557a' },
  { name: 'Timpani', top: 875, bottom: 916, color: '#db6848' },
  { name: 'Violin I', top: 1007, bottom: 1048, color: '#2f5d8a' },
  { name: 'Violin II', top: 1113, bottom: 1154, color: '#2f5d8a' },
]
const SYSTEM_LEFT = 206
const SYSTEM_RIGHT = 1240

// --- timing ------------------------------------------------------------------

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)
const prog = (t: number, from: number, to: number) => clamp01((t - from) / (to - from))
const easeOut = (u: number) => 1 - Math.pow(1 - u, 3)
const easeInOut = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2)
/** Ease out with a small overshoot, like a hand settling something in place. */
const settle = (u: number) => 1 + 2.2 * Math.pow(u - 1, 3) + 1.2 * Math.pow(u - 1, 2)
/** Fades the whole drawing out at the end of the loop and back in at the start. */
const loopFade = (t: number, duration: number) => Math.min(prog(t, 0, 350), 1 - prog(t, duration - 450, duration))

/**
 * Plays a drawing in a loop while it is on screen, returning the time in ms.
 * With reduced motion it stays on `still`, a frame that shows the result.
 */
function useTimeline(duration: number, still: number) {
  const ref = useRef<HTMLDivElement>(null)
  const [t, setT] = useState(0)
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setT(still)
      return
    }
    let frame = 0
    let start = 0
    let at = 0
    const tick = (now: number) => {
      if (!start) start = now - at
      at = (now - start) % duration
      setT(at)
      frame = requestAnimationFrame(tick)
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && !frame) {
        start = 0
        frame = requestAnimationFrame(tick)
      } else if (!entry.isIntersecting && frame) {
        cancelAnimationFrame(frame)
        frame = 0
      }
    }, { threshold: 0.25 })
    if (ref.current) observer.observe(ref.current)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [duration, still])
  return { ref, t }
}

// --- the pointer ---------------------------------------------------------------

type Stop = { t: number; x: number; y: number }

/**
 * Where the pointer is at time t. It eases between stops along a slight curve
 * (hands don't move in straight lines) and rests at each stop until the next.
 */
function pointerAt(t: number, stops: Stop[]) {
  if (t <= stops[0].t) return stops[0]
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1]
    const b = stops[i]
    if (t < b.t) {
      const travel = Math.min(b.t - a.t, 380 + Math.hypot(b.x - a.x, b.y - a.y) * 0.9)
      const u = easeInOut(prog(t, b.t - travel, b.t))
      const bend = Math.sin(Math.PI * u) * 0.12 * (i % 2 ? 1 : -1)
      return {
        x: a.x + (b.x - a.x) * u - (b.y - a.y) * bend,
        y: a.y + (b.y - a.y) * u + (b.x - a.x) * bend,
      }
    }
  }
  return stops[stops.length - 1]
}

/** The arrow pointer, with a press and a ripple for each click time. */
function Pointer({ t, stops, clicks, scale, visible }: { t: number; stops: Stop[]; clicks: number[]; scale: number; visible: number }) {
  const { x, y } = pointerAt(t, stops)
  const pressed = clicks.some((c) => t >= c && t < c + 140)
  const ripple = clicks.map((c) => prog(t, c, c + 520)).find((u) => u > 0 && u < 1)
  return (
    <g opacity={visible} style={{ pointerEvents: 'none' }}>
      {ripple !== undefined && (
        <circle cx={x} cy={y} r={(6 + ripple * 22) * scale} fill="none" stroke={NAVY} strokeWidth={1.6 * scale} opacity={0.5 * (1 - ripple)} />
      )}
      <g transform={`translate(${x} ${y}) scale(${scale * (pressed ? 0.88 : 1)})`}>
        <path
          d="M0 0 L0 19 L4.6 14.8 L8 22.4 L11.4 21 L8.1 13.6 L14 13.4 Z"
          fill={INK}
          stroke="#fff"
          strokeWidth={1.4}
          strokeLinejoin="round"
          style={{ filter: 'drop-shadow(0 1px 1.5px rgba(0,0,0,.25))' }}
        />
      </g>
    </g>
  )
}

/** Part of the score image, cropped to (x, y, w, h) in image pixels and drawn at (dx, dy, dw, dh). */
function ScoreCrop({ x, y, w, h, dx, dy, dw, dh }: { x: number; y: number; w: number; h: number; dx: number; dy: number; dw: number; dh: number }) {
  return (
    <svg x={dx} y={dy} width={dw} height={dh} viewBox={`${x} ${y} ${w} ${h}`} preserveAspectRatio="none" overflow="hidden">
      <image href={SCORE} width={SCORE_W} height={SCORE_H} />
    </svg>
  )
}

const Paper = (props: { x: number; y: number; width: number; height: number; opacity?: number; rotate?: number }) => (
  <rect
    {...props}
    transform={props.rotate ? `rotate(${props.rotate} ${props.x + props.width / 2} ${props.y + props.height / 2})` : undefined}
    rx={4}
    fill="#fffefa"
    stroke="#d9d6cc"
    strokeWidth={1.5}
    style={{ filter: 'drop-shadow(0 6px 10px rgba(23,25,23,.12))' }}
  />
)

// --- 1. Label --------------------------------------------------------------------

/* The top of the page: title area to the timpani, in image pixels. */
const LABEL_VIEW = { x: -20, y: 170, w: 1500, h: 780 }
const LABEL_STAVES = STAVES.slice(0, 7)
const CHIP_X = 1262
/** The timpani staff is first guessed as a horn; the pointer fixes it. */
const WRONG = 6

/**
 * Step 1. The page arrives, a scan line finds each staff, the instrument
 * names land next to them one by one, and the pointer fixes the one guess
 * Partwise got wrong (timpani read as a third horn).
 */
export function LabelDrawing() {
  const DURATION = 9600
  const { ref, t } = useTimeline(DURATION, 8000)
  const fade = loopFade(t, DURATION)
  const scanY = 200 + prog(t, 700, 2300) * 740
  const fixed = t > 6350
  const pickerOpen = t > 5320 && !fixed
  const target = LABEL_STAVES[WRONG]
  const chipY = (s: { top: number; bottom: number }) => (s.top + s.bottom) / 2 - 22

  const stops: Stop[] = [
    { t: 0, x: 1460, y: 1000 },
    { t: 4500, x: 1460, y: 1000 },
    { t: 5300, x: CHIP_X + 70, y: chipY(target) + 26 },
    { t: 6000, x: CHIP_X + 30, y: chipY(target) + 160 },
    { t: 6330, x: CHIP_X + 36, y: chipY(target) + 158 },
    { t: 7400, x: 1470, y: 760 },
  ]

  return (
    <div ref={ref} className="home-figure">
      <svg
        viewBox={`${LABEL_VIEW.x} ${LABEL_VIEW.y} ${LABEL_VIEW.w} ${LABEL_VIEW.h}`}
        role="img"
        aria-label="A page of Beethoven's Fifth: each staff is found and labelled with its instrument, and a wrong guess is corrected with a click"
      >
        <g opacity={fade}>
          <Paper x={-4} y={180} width={1262} height={760} />
          <ScoreCrop x={0} y={180} w={1258} h={760} dx={-4} dy={180} dw={1258} dh={760} />

          {/* The scan line, and the box round each staff it has passed */}
          {LABEL_STAVES.map((s, i) => {
            const found = prog(scanY, s.bottom, s.bottom + 40)
            return (
              <rect
                key={i}
                x={SYSTEM_LEFT - 8} y={s.top - 14} width={SYSTEM_RIGHT - SYSTEM_LEFT + 16} height={s.bottom - s.top + 28} rx={6}
                fill={fixed || i !== WRONG ? s.color : '#e0a030'}
                fillOpacity={0.1 * prog(t, 2500 + i * 260, 2900 + i * 260)}
                stroke={NAVY} strokeOpacity={0.55 * found * (1 - prog(t, 2500 + i * 260, 2900 + i * 260) * 0.6)} strokeWidth={2.5} strokeDasharray="10 7"
              />
            )
          })}
          {t > 700 && t < 2600 && (
            <line x1={-4} x2={1258} y1={scanY} y2={scanY} stroke={NAVY} strokeWidth={3} opacity={0.35 * (1 - prog(t, 2300, 2600))} />
          )}

          {/* Name chips, landing one at a time */}
          {LABEL_STAVES.map((s, i) => {
            const u = prog(t, 2500 + i * 260, 2900 + i * 260)
            if (u <= 0) return null
            const wrong = i === WRONG && !fixed
            const label = wrong ? 'Horn 3?' : s.name
            const color = wrong ? '#c98a1c' : s.color
            const swap = i === WRONG ? prog(t, 6350, 6650) : 1
            return (
              <g key={i} transform={`translate(${CHIP_X + (1 - settle(u)) * -30} ${chipY(s)}) scale(${i === WRONG && fixed ? 0.9 + 0.1 * settle(swap) : 1})`} opacity={easeOut(u)}>
                <rect width={196} height={44} rx={22} fill={color} />
                <text x={98} y={30} textAnchor="middle" fill="#fff" fontSize={24} fontWeight={600} fontFamily={FONT}>{label}</text>
              </g>
            )
          })}

          {/* The part picker the pointer opens on the wrong guess */}
          {pickerOpen && (
            <g transform={`translate(${CHIP_X - 40} ${chipY(target) + 52})`} opacity={easeOut(prog(t, 5320, 5500))}>
              <rect width={236} height={150} rx={12} fill="#fffefa" stroke="#cfcac0" strokeWidth={2} style={{ filter: 'drop-shadow(0 6px 10px rgba(0,0,0,.15))' }} />
              {['Horn 2', 'Timpani', 'Violin I'].map((option, k) => (
                <g key={option} transform={`translate(10 ${10 + k * 44})`}>
                  {option === 'Timpani' && t > 5900 && <rect width={216} height={40} rx={8} fill="#f3efe4" />}
                  <text x={18} y={28} fill={INK} fontSize={23} fontFamily={FONT}>{option}</text>
                </g>
              ))}
            </g>
          )}

          <Pointer t={t} stops={stops} clicks={[5300, 6330]} scale={2.6} visible={prog(t, 4300, 4700) * (1 - prog(t, 7300, 7700))} />
        </g>
      </svg>
    </div>
  )
}

// --- 2. Split --------------------------------------------------------------------

/** Where the page is cut: halfway between neighbouring staffs, as the editor does. */
const SPLIT_STAVES = STAVES.slice(0, 5)
const CUTS = [
  200,
  ...SPLIT_STAVES.slice(1).map((s, i) => Math.round((SPLIT_STAVES[i].bottom + s.top) / 2)),
  Math.round(SPLIT_STAVES[SPLIT_STAVES.length - 1].bottom + 42),
]
/** Each strip's own small, uneven drift once cut free (degrees, px). */
const DRIFT = [
  { r: -1.4, x: -26, y: -34 },
  { r: 0.9, x: 18, y: -12 },
  { r: -0.5, x: -10, y: 8 },
  { r: 1.2, x: 24, y: 26 },
  { r: -0.8, x: -14, y: 46 },
]

/**
 * Step 2. A cut runs along the gap under each staff, left to right, like a
 * blade drawn by hand, and the page comes apart into strips that drift a
 * little, each tagged with its instrument. Then they slide back together.
 */
export function SplitDrawing() {
  const DURATION = 8800
  const { ref, t } = useTimeline(DURATION, 4600)
  const fade = loopFade(t, DURATION)
  const apart = settle(prog(t, 3300, 4300)) * (1 - easeInOut(prog(t, 6800, 7900)))
  const spread = 24

  return (
    <div ref={ref} className="home-figure">
      <svg viewBox="-50 70 1500 860" role="img" aria-label="The page of Beethoven's Fifth is cut between its staffs and comes apart into one strip per instrument">
        <g opacity={fade}>
          {SPLIT_STAVES.map((s, i) => {
            const top = CUTS[i]
            const bottom = CUTS[i + 1]
            const d = DRIFT[i]
            const dy = apart * (i - (SPLIT_STAVES.length - 1) / 2) * spread * 2 + apart * d.y * 0.5
            const dx = apart * d.x
            const cx = 630
            const cy = (top + bottom) / 2
            return (
              <g key={i} transform={`translate(${dx} ${dy}) rotate(${apart * d.r} ${cx} ${cy})`}>
                <rect
                  x={-4} y={top} width={1262} height={bottom - top} fill="#fffefa"
                  stroke="#d9d6cc" strokeWidth={1.5} strokeOpacity={apart}
                  style={{ filter: apart > 0.05 ? 'drop-shadow(0 4px 6px rgba(23,25,23,.12))' : undefined }}
                />
                <ScoreCrop x={0} y={top} w={1258} h={bottom - top} dx={-4} dy={top} dw={1258} dh={bottom - top} />
                <rect x={-4} y={top} width={10} height={bottom - top} fill={s.color} opacity={apart} />
              </g>
            )
          })}

          {/* The cut lines, drawn left to right with a slight wobble */}
          {CUTS.slice(1, -1).map((y, i) => {
            const start = 900 + i * 380
            const u = easeInOut(prog(t, start, start + 900))
            const gone = prog(t, 3300, 3500)
            if (u <= 0 || gone >= 1) return null
            const wobble = (x: number) => y + Math.sin(x / 90 + i) * 2.2
            const end = -4 + 1262 * u
            const xs = Array.from({ length: 27 }, (_, k) => -4 + (1262 * k) / 26).filter((x) => x < end)
            const points = [...xs, end].map((x) => `${x},${wobble(x)}`).join(' ')
            return (
              <g key={i} opacity={1 - gone}>
                <polyline points={points} fill="none" stroke={NAVY} strokeWidth={3} strokeDasharray="14 9" />
                <g transform={`translate(${-4 + 1262 * u} ${wobble(-4 + 1262 * u)})`}>
                  <circle r={9} fill={NAVY} opacity={u < 1 ? 0.9 : 0} />
                </g>
              </g>
            )
          })}

          {/* Instrument tags on each strip once apart */}
          {SPLIT_STAVES.map((s, i) => {
            const d = DRIFT[i]
            const dy = apart * (i - (SPLIT_STAVES.length - 1) / 2) * spread * 2 + apart * d.y * 0.5
            return (
              <g key={i} opacity={apart} transform={`translate(${1270 + apart * d.x} ${(s.top + s.bottom) / 2 - 20 + dy})`}>
                <rect width={150} height={40} rx={20} fill={s.color} />
                <text x={75} y={27} textAnchor="middle" fill="#fff" fontSize={22} fontWeight={600} fontFamily={FONT}>{s.name}</text>
              </g>
            )
          })}
        </g>
      </svg>
    </div>
  )
}

// --- 3. Export ---------------------------------------------------------------------

const PART_PAGE = { x: 300, y: 24, w: 420, h: 543 } // US Letter proportions
const VIOLINS = [STAVES[7], STAVES[8]]
/** The pointer: in from the side, to the download button, click, away. */
const EXPORT_STOPS: Stop[] = [
  { t: 0, x: 980, y: 700 },
  { t: 3900, x: 980, y: 700 },
  { t: 4700, x: 548, y: 628 },
  { t: 4760, x: 552, y: 626 },
  { t: 6200, x: 930, y: 520 },
]

/**
 * Step 3. A fresh letter-size page titled "Violin I" fills with the violin's
 * lines, one at a time, each sliding in and settling. The pointer clicks
 * Download, and the part files appear.
 */
export function ExportDrawing() {
  const DURATION = 9200
  const { ref, t } = useTimeline(DURATION, 7200)
  const fade = loopFade(t, DURATION)
  const rows = 7
  const rowH = 62
  const lineW = PART_PAGE.w - 56
  const downloaded = t > 4780

  return (
    <div ref={ref} className="home-figure">
      <svg viewBox="0 0 1020 760" role="img" aria-label="A new letter-size page titled Violin I fills with the violin part, then the pointer clicks Download and PDF files appear for each part">
        <g opacity={fade}>
          {/* Two more parts underneath, so it reads as one of several */}
          <Paper x={PART_PAGE.x + 26} y={PART_PAGE.y + 14} width={PART_PAGE.w} height={PART_PAGE.h} rotate={2.2} />
          <Paper x={PART_PAGE.x + 12} y={PART_PAGE.y + 7} width={PART_PAGE.w} height={PART_PAGE.h} rotate={1} />
          <Paper x={PART_PAGE.x} y={PART_PAGE.y} width={PART_PAGE.w} height={PART_PAGE.h} />

          <text x={PART_PAGE.x + PART_PAGE.w / 2} y={PART_PAGE.y + 46} textAnchor="middle" fill={INK} fontSize={22} fontWeight={700} fontFamily="Georgia, serif">Violin I</text>
          <text x={PART_PAGE.x + PART_PAGE.w / 2} y={PART_PAGE.y + 70} textAnchor="middle" fill="#6d736e" fontSize={13} fontFamily="Georgia, serif">Symphony No. 5, Op. 67 · Beethoven</text>

          {Array.from({ length: rows }, (_, r) => {
            const s = VIOLINS[r % 2]
            const u = prog(t, 700 + r * 420, 1250 + r * 420)
            if (u <= 0) return null
            const top = s.top - 34
            const h = s.bottom - s.top + 70
            const dh = (lineW * h) / (SYSTEM_RIGHT - SYSTEM_LEFT + 10)
            const x = PART_PAGE.x + 28 + (1 - settle(u)) * -80
            const y = PART_PAGE.y + 92 + r * rowH + (1 - easeOut(u)) * 10
            return (
              <g key={r} opacity={easeOut(u)} transform={`rotate(${(1 - easeOut(u)) * (r % 2 ? 2 : -2)} ${x} ${y})`}>
                <ScoreCrop x={SYSTEM_LEFT - 4} y={top} w={SYSTEM_RIGHT - SYSTEM_LEFT + 10} h={h} dx={x} dy={y} dw={lineW} dh={dh} />
              </g>
            )
          })}

          {/* Download button under the page */}
          <g transform={`translate(${PART_PAGE.x + PART_PAGE.w / 2 - 92} ${PART_PAGE.y + PART_PAGE.h + 34})`}>
            <rect width={184} height={46} rx={10} fill={downloaded ? '#315f4e' : INK} />
            <text x={92} y={30} textAnchor="middle" fill="#fff" fontSize={18} fontWeight={600} fontFamily={FONT}>
              {downloaded ? 'Downloaded' : 'Download parts'}
            </text>
          </g>

          {/* The files, one per part */}
          {['Violin I.pdf', 'Flute.pdf', 'Timpani.pdf'].map((name, i) => {
            const u = prog(t, 5000 + i * 260, 5450 + i * 260)
            if (u <= 0) return null
            const x = 760 + (1 - settle(u)) * -40
            const y = 150 + i * 112
            return (
              <g key={name} opacity={easeOut(u)} transform={`translate(${x} ${y})`}>
                <rect width={220} height={88} rx={10} fill="#fffefa" stroke="#d9d6cc" strokeWidth={1.5} style={{ filter: 'drop-shadow(0 4px 8px rgba(23,25,23,.12))' }} />
                <rect x={16} y={16} width={42} height={56} rx={4} fill="#a3352a" />
                <text x={37} y={50} textAnchor="middle" fill="#fff" fontSize={13} fontWeight={700} fontFamily={FONT}>PDF</text>
                <text x={72} y={44} fill={INK} fontSize={18} fontWeight={600} fontFamily={FONT}>{name}</text>
                <text x={72} y={66} fill="#6d736e" fontSize={14} fontFamily={FONT}>{['3', '2', '2'][i]} pages</text>
              </g>
            )
          })}

          <Pointer t={t} stops={EXPORT_STOPS} clicks={[4760]} scale={1.6} visible={prog(t, 3700, 4100) * (1 - prog(t, 6000, 6400))} />
        </g>
      </svg>
    </div>
  )
}
