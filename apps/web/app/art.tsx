import type { ReactNode } from "react";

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

/** The next part of the page locks into the dark part above it, like the joint in the logo. */
export const Joint = () => (
  <div className="mx-auto max-w-6xl px-4 sm:px-8" aria-hidden>
    <svg viewBox="0 0 160 36" className="fill-background relative -mt-9 block h-9"><path d="M14 36 0 0h160l-14 36Z" /></svg>
  </div>
);
