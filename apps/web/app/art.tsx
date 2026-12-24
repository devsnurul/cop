import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const LEFT = "M12 4h12v26l22-9v34l-22-9v26H12a8 8 0 0 1-8-8V12a8 8 0 0 1 8-8Z";
const RIGHT = "M28 4h28a8 8 0 0 1 8 8v52a8 8 0 0 1-8 8H28V51.500l22 9v-45l-22 9Z";
const IN = "M0 4C30 4 30 18 60 18V40C30 40 30 26 0 26ZM0 36C30 36 30 42 60 42V50C30 50 30 44 0 44ZM0 60C30 60 30 52 60 52V58C30 58 30 66 0 66Z";
const Drawing = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 132 76" fill="currentColor" aria-hidden className="text-primary h-20">{children}</svg>
);

/** One drawing for each step, made of the pieces of the logo and the bands of the diagram at the top. */
export const STEP_ART = [
  <Drawing key="start">
    <path d={LEFT} />
    <path d={RIGHT} fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="4 4" className="opacity-60" />
  </Drawing>,
  <Drawing key="people">
    <path d={LEFT} />
    <path d={RIGHT} className="opacity-60" transform="translate(26 0)" />
    <path d={RIGHT} className="opacity-25" transform="translate(62 0)" />
  </Drawing>,
  <Drawing key="fund">
    <path d={IN} className="opacity-60" />
    <rect x="60" y="10" width="44" height="56" rx="2" />
  </Drawing>,
  <Drawing key="share">
    <rect y="10" width="44" height="56" rx="2" />
    <path d={IN} className="opacity-60" transform="matrix(-1 0 0 1 104 0)" />
  </Drawing>,
];

const Scene = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 320 160" fill="currentColor" aria-hidden className="text-primary mx-auto h-40 max-w-full">{children}</svg>
);
/** One drawing for each of the main features. */
export const FEATURE_ART = [
  // Each row is what someone agreed to pay. The solid part arrived.
  <Scene key="parts">
    {[296, 208, 152, 88].map((x, i) => (
      <g key={x}>
        <path className="opacity-90" d={x === 296 ? `M24 ${16 + i * 34}H296v26H24Z` : `M24 ${16 + i * 34}H${x}l-10 26H24Z`} />
        {x < 296 && <path fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="4 4" className="opacity-60" d={`M${x + 5} ${16 + i * 34}H296v26H${x - 5}Z`} />}
      </g>
    ))}
  </Scene>,
  // The value of a unit grows, and someone who joins comes in at the height it has now.
  <Scene key="join">
    <path className="opacity-35" d="M40 104h32v40H40Z" />
    <path className="opacity-50" d="M76 92h32v52H76Z" />
    <path className="opacity-70" d="M112 80h32v64h-32Z" />
    <path className="opacity-90" d="M148 48h40v28l14-8v44l-14-8v40h-40Z" />
    <path className="join opacity-60" d="M192 48h72v96h-72v-33l14 8V61l-14 8Z" />
    <path fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="4 4" className="opacity-60" d="M40 36h240" />
  </Scene>,
  // Two people who hold each other in place.
  <Scene key="two">
    <circle cx="124" cy="30" r="15" />
    <circle cx="204" cy="30" r="15" className="opacity-60" />
    <path d="M104 54h48v28l30-13v56l-30-13v32h-48a12 12 0 0 1-12-12V66a12 12 0 0 1 12-12Z" />
    <path className="join opacity-60" d="M158 54h66a12 12 0 0 1 12 12v66a12 12 0 0 1-12 12h-66v-23l30 13V60l-30 13Z" />
  </Scene>,
  // One profit, cut into parts that add up to it again.
  <Scene key="split">
    <path d="M24 20h60v120H24Z" />
    <path className="opacity-90" d="M88 20C160 20 160 6 232 6h64v48h-64C160 54 160 68 88 68Z" />
    <path className="opacity-70" d="M88 68C160 68 160 62 232 62h64v30h-64C160 92 160 98 88 98Z" />
    <path className="opacity-50" d="M88 98C160 98 160 100 232 100h64v24h-64C160 124 160 122 88 122Z" />
    <path className="opacity-35" d="M88 122C160 122 160 132 232 132h64v18h-64C160 150 160 140 88 140Z" />
  </Scene>,
];

const Kind = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 160 88" fill="currentColor" aria-hidden className="text-primary mx-auto h-24 max-w-full">{children}</svg>
);
/** One drawing for each kind of organization, from the same slanted pieces. */
export const KIND_ART = [
  // Money of several sizes comes together and goes out in the same parts.
  <Kind key="investment">
    <path className="opacity-70" d="M0 6C34 6 30 20 58 20V44C30 44 34 32 0 32ZM160 6C126 6 130 20 102 20V44C130 44 126 32 160 32Z" />
    <path className="opacity-35" d="M0 48C34 48 30 47 58 47V58C30 58 34 60 0 60ZM0 72C34 72 30 61 58 61V68C30 68 34 82 0 82ZM160 48C126 48 130 47 102 47V58C130 58 126 60 160 60ZM160 72C126 72 130 61 102 61V68C130 68 126 82 160 82Z" />
    <rect x="58" y="20" width="44" height="48" rx="2" />
  </Kind>,
  // A pitch whose halves hold each other, with a player on each side and the ball.
  <Kind key="sports">
    <path className="opacity-90" d="M12 6h64v24l12-6v40l-12-6v24H12a6 6 0 0 1-6-6V12a6 6 0 0 1 6-6Z" />
    <path className="opacity-35" d="M80 6h68a6 6 0 0 1 6 6v64a6 6 0 0 1-6 6H80V64l12 6V18l-12 6Z" />
    <g className="fill-card"><circle cx="28" cy="44" r="5" /><circle cx="50" cy="24" r="5" /><circle cx="50" cy="64" r="5" /></g>
    <g><circle cx="132" cy="44" r="5" /><circle cx="112" cy="24" r="5" /><circle cx="112" cy="64" r="5" /></g>
  </Kind>,
  // A month with a few days that matter.
  <Kind key="club">
    <path d="M28 4h104a6 6 0 0 1 6 6v10H22V10a6 6 0 0 1 6-6Z" />
    {[0, 1, 2].flatMap((row) => [0, 1, 2, 3, 4].map((day) => <path key={`${row}${day}`} className={["03", "11", "24"].includes(`${row}${day}`) ? "opacity-90" : "opacity-25"} d={`M${22 + day * 24} ${26 + row * 20}h20v16h-20Z`} />))}
  </Kind>,
  // People around one long table.
  <Kind key="association">
    {[32, 64, 96, 128].map((x, i) => <circle key={x} cx={x} cy="16" r="10" className={i === 1 ? "opacity-90" : "opacity-50"} />)}
    <path d="M14 34h64v12l12-6v28l-12-6v20H14a6 6 0 0 1-6-6V40a6 6 0 0 1 6-6Z" />
    <path className="opacity-60" d="M82 34h64a6 6 0 0 1 6 6v36a6 6 0 0 1-6 6H82V68l12 6V34l-12 6Z" />
  </Kind>,
];

const Glyph = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 48 40" fill="currentColor" aria-hidden className="text-primary h-10">{children}</svg>
);
/** Small signs for the other features. */
export const FEATURE_GLYPHS = [
  <Glyph key="books"><path d="M2 4h18v13l5-3v12l-5-3v13H2Z" /><path className="opacity-50" d="M24 4h22v32H24v-8l5 3V9l-5 3Z" /></Glyph>,
  <Glyph key="bank"><path d="M2 4h20l-4 8H2ZM2 16h20l-4 8H2ZM2 28h20l-4 8H2Z" /><path className="opacity-50" d="M26 4h20v8H22ZM26 16h20v8H22ZM26 28h20v8H22Z" /></Glyph>,
  <Glyph key="statements"><path className="opacity-35" d="M2 26h12v10H2Z" /><path className="opacity-60" d="M18 16h12v20H18Z" /><path d="M34 4h12v32H34Z" /></Glyph>,
  <Glyph key="documents"><path className="opacity-50" d="M18 2h20l8 8v24H18Z" /><path d="M2 8h20v8l8-4v16l-8-4v14H2Z" /></Glyph>,
];

/** The next part of the page locks into the dark part above it, like the joint in the logo. */
export const Joint = () => (
  <div className="mx-auto max-w-6xl px-4 sm:px-8" aria-hidden>
    <svg viewBox="0 0 160 36" className="fill-background relative mx-auto -mt-9 block h-9"><path d="M14 36 0 0h160l-14 36Z" /></svg>
  </div>
);

/** A phone with the logo on its home screen, among other apps. */
export const Phone = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 132 224" fill="currentColor" aria-hidden className={cn("text-primary", className)}>
    <rect x="3" y="3" width="126" height="218" rx="20" className="fill-card" stroke="currentColor" strokeWidth="4" />
    <rect x="50" y="13" width="32" height="6" rx="3" className="opacity-35" />
    {[0, 1, 2, 3].flatMap((row) => [0, 1, 2].map((col) => (row === 1 && col === 1) ? null : <rect key={`${row}${col}`} x={18 + col * 35} y={36 + row * 42} width="26" height="26" rx="7" className="opacity-15" />))}
    <g transform="translate(46 71) scale(1.25)">
      <path d="M9 3h2.5v10L20 9.500v13L11.500 19v10H9a6 6 0 0 1-6-6V9a6 6 0 0 1 6-6Z" />
      <path className="join opacity-60" d="M13.500 3H23a6 6 0 0 1 6 6v14a6 6 0 0 1-6 6h-9.500v-7.020L22 25.480V6.520L13.500 10.020Z" />
    </g>
  </svg>
);
