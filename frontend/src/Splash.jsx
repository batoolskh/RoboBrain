import { useEffect, useState } from "react";
import "./Splash.css";
import lines from "./assets/splash/lines.webp";
import robot from "./assets/splash/robot.webp";
import mini from "./assets/splash/mini.webp";
import spark from "./assets/splash/spark.webp";
import word from "./assets/splash/word.webp";
import tag from "./assets/splash/tag.webp";

// شاشة افتتاحية باللوغو الأصلي نفسه، مقسوم لطبقات:
// البيت والدائرة بينرسموا، الروبوت بيطلع وبتضوي عيونه وبيرمش،
// البيت الصغير بيطلع عإيده، وبعدين الاسم مع لمعة.
const KEY = "rb-splash-seen";
const DURATION = 4800;

export default function Splash({ onDone }) {
  const [show] = useState(() => !sessionStorage.getItem(KEY));
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    if (!show) { onDone?.(); return; }
    sessionStorage.setItem(KEY, "1");
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const d = reduce ? 1000 : DURATION;
    const t1 = setTimeout(() => setLeaving(true), d);
    const t2 = setTimeout(() => onDone?.(), d + 700);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, []);

  if (!show) return null;

  const skip = () => {
    setLeaving(true);
    setTimeout(() => onDone?.(), 600);
  };

  return (
    <div className={"rb-splash" + (leaving ? " leaving" : "")} onClick={skip}>
      <svg className="rb-logo" viewBox="0 0 1024 1024" role="img" aria-label="RoboBrain">
        <defs>
          {/* قناع رسم البيت والدائرة */}
          <mask id="rbDrawMask" maskUnits="userSpaceOnUse" x="0" y="0" width="1024" height="1024">
            <path className="rb-draw rb-draw-house" pathLength="1"
              d="M211 640 L211 300 Q211 284 228 274 L500 93 Q515 83 530 93 L745 240 Q770 256 752 275 L716 300 L714 400" />
            <path className="rb-draw rb-draw-ring" pathLength="1"
              d="M120 340 A431 431 0 1 0 904 340" />
          </mask>
          {/* قناع اللمعة على الاسم */}
          <mask id="rbWordMask" maskUnits="userSpaceOnUse" x="0" y="0" width="1024" height="1024" style={{ maskType: "alpha" }}>
            <image href={word} x="158" y="634" width="714" height="122" />
          </mask>
          <linearGradient id="rbShine" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#fff" stopOpacity="0" />
            <stop offset="0.5" stopColor="#fff" stopOpacity="0.9" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          <filter id="rbSoft"><feGaussianBlur stdDeviation="3" /></filter>
        </defs>

        {/* 1) البيت والدائرة */}
        <image href={lines} x="0" y="0" width="1024" height="1024" mask="url(#rbDrawMask)" />

        {/* 2) الروبوت */}
        <g className="rb-robot">
          <g className="rb-wave">
            <image href={robot} x="250" y="195" width="605" height="450" />
            {/* جفون العيون: مسكّرة بالأول، وبعدين بتضوي العيون وبيرمش */}
            <g className="rb-lids" fill="#13243a" filter="url(#rbSoft)">
              <rect x="394" y="303" width="92" height="68" rx="24" />
              <rect x="508" y="303" width="92" height="68" rx="24" />
            </g>
          </g>
        </g>

        {/* البيت الصغير واللمعات */}
        <image className="rb-mini" href={mini} x="705" y="355" width="160" height="145" />
        <image className="rb-spark" href={spark} x="768" y="290" width="127" height="110" />

        {/* 3) الاسم والشعار */}
        <g className="rb-word">
          <image href={word} x="158" y="634" width="714" height="122" />
          <g mask="url(#rbWordMask)">
            <rect className="rb-shine" x="-120" y="620" width="160" height="150" fill="url(#rbShine)" />
          </g>
        </g>
        <image className="rb-tag" href={tag} x="200" y="758" width="624" height="80" />
      </svg>
      <div className="rb-skip">اضغط للمتابعة · Click to continue</div>
    </div>
  );
}
