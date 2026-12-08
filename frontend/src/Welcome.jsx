import { useEffect, useState } from "react";

/* Our robot, drawn in SVG. The right arm waves, the eyes blink. */
export function RobotMascot({ size = 200, waving = true }) {
  return (
    <svg className={`mascot ${waving ? "waving" : ""}`} width={size} height={size * 1.2}
      viewBox="0 0 200 240" aria-hidden="true">
      <ellipse cx="100" cy="228" rx="52" ry="7" className="m-shadow" />
      <line x1="100" y1="40" x2="100" y2="22" className="m-line" />
      <circle cx="100" cy="16" r="8" className="m-bulb" />
      <rect x="50" y="40" width="100" height="78" rx="26" className="m-shell" />
      <rect x="62" y="56" width="76" height="46" rx="20" className="m-visor" />
      <g className="m-eyes">
        <circle cx="84" cy="77" r="7" className="m-light" />
        <circle cx="116" cy="77" r="7" className="m-light" />
      </g>
      <path d="M88 90 Q100 99 112 90" className="m-smile" />
      <rect x="90" y="117" width="20" height="12" className="m-shell" />
      <rect x="58" y="128" width="84" height="74" rx="22" className="m-shell" />
      <circle cx="100" cy="160" r="9" className="m-light" />
      <rect x="38" y="136" width="16" height="50" rx="8" className="m-shell" />
      <g className="m-arm">
        <rect x="146" y="96" width="16" height="52" rx="8" className="m-shell" />
        <circle cx="154" cy="90" r="11" className="m-shell" />
      </g>
      <rect x="70" y="202" width="60" height="16" rx="8" className="m-visor" />
    </svg>
  );
}

/* Full-screen welcome: the robot waves and types the greeting letter by letter */
export default function Welcome({ t, onToggleLang, onStart }) {
  const full = t.welcomeTitle;
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const [n, setN] = useState(reduce ? full.length : 0);
  const [leaving, setLeaving] = useState(false);
  const done = n >= full.length;

  useEffect(() => {
    if (done) return;
    const id = setTimeout(() => setN(n + 1), n === 0 ? 600 : 60);
    return () => clearTimeout(id);
  }, [n, done]);

  const go = () => {
    setLeaving(true);
    setTimeout(onStart, reduce ? 0 : 350);
  };

  return (
    <div className={`welcome ${leaving ? "leaving" : ""}`} role="dialog" aria-label={full}>
      <button className="segmented-like welcome-lang" onClick={onToggleLang}>{t.otherLang}</button>
      <div className="welcome-card">
        <RobotMascot size={190} />
        <h1 className="welcome-title" aria-label={full}>
          <span aria-hidden="true">{full.slice(0, n)}</span>
          <span className="caret" aria-hidden="true" />
        </h1>
        <p className={`welcome-sub ${done ? "show" : ""}`}>{t.welcomeSub}</p>
        <button className={`btn big ${done ? "show" : ""}`} onClick={go}>{t.start}</button>
      </div>
    </div>
  );
}