import { useEffect, useRef, useState } from "react";
import { FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision";
import { SIGNS, SIGN_TEXT } from "./signs";

const WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";
const MODEL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";
const STORE = "rb-signs";
const K = 5;              // neighbours that vote
const MAX_DIST = 0.9;     // farther than this from every sample = not a known sign
const HOLD_MS = 1200;     // hold a sign this long to send it
const COOLDOWN_MS = 3000; // then wait before the next one
const RECORD_MS = 3000;
const SAMPLE_EVERY = 100; // ms between recorded samples (~30 per recording)
const BONES = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],
               [9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];

/* 21 hand points -> 63 numbers that don't depend on where the hand is or how big it looks */
function features(lm, handedness) {
  const w = lm[0];
  let pts = lm.map((p) => [p.x - w.x, p.y - w.y, p.z - w.z]);      // wrist at the origin
  if (handedness === "Left") pts = pts.map(([x, y, z]) => [-x, y, z]); // same sign with either hand
  const s = Math.max(...pts.map(([x, y]) => Math.hypot(x, y))) || 1;  // hand size = 1
  return pts.flatMap(([x, y, z]) => [x / s, y / s, z / s]);
}

function dist(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; s += d * d; }
  return Math.sqrt(s);
}

/* k-nearest neighbours: the label most of the K closest samples agree on */
function classify(f, data, skip = -1) {
  const near = [];
  data.forEach((s, i) => { if (i !== skip) near.push({ label: s.label, d: dist(f, s.f) }); });
  if (!near.length) return null;
  near.sort((a, b) => a.d - b.d);
  const top = near.slice(0, K);
  const votes = {};
  top.forEach((n) => { votes[n.label] = (votes[n.label] || 0) + 1; });
  const label = Object.keys(votes).sort((a, b) => votes[b] - votes[a])[0];
  return { label, share: votes[label] / top.length, d: near[0].d };
}

function loadData() {
  try { return JSON.parse(localStorage.getItem(STORE)) || []; } catch { return []; }
}
function countBy(data) {
  const c = {};
  data.forEach((s) => { c[s.label] = (c[s.label] || 0) + 1; });
  return c;
}

export default function SignPanel({ lang, disabled, onSend, onClose }) {
  const T = SIGN_TEXT[lang];
  const name = (id) => SIGNS.find((s) => s.id === id)?.[lang] ?? id;

  const video = useRef(null);
  const canvas = useRef(null);
  const landmarker = useRef(null);
  const raf = useRef(0);
  const data = useRef(loadData());
  const [counts, setCounts] = useState(() => countBy(data.current));
  const [mode, setMode] = useState(data.current.length ? "use" : "teach");
  const [picked, setPicked] = useState(SIGNS[0].id);
  const [recording, setRecording] = useState(false);
  const [seen, setSeen] = useState(null);       // what the camera sees now
  const [status, setStatus] = useState(T.loading);
  const [report, setReport] = useState(null);
  const [flash, setFlash] = useState("");

  // the camera loop reads these, so keep them in refs
  const modeRef = useRef(mode);
  const pickedRef = useRef(picked);
  const disabledRef = useRef(disabled);
  const sendRef = useRef(onSend);
  const rec = useRef({ until: 0, last: 0 });
  const hold = useRef({ label: null, since: 0, cool: 0, ui: 0 });
  useEffect(() => { modeRef.current = mode; }, [mode]);
  useEffect(() => { pickedRef.current = picked; }, [picked]);
  useEffect(() => { disabledRef.current = disabled; }, [disabled]);
  useEffect(() => { sendRef.current = onSend; }, [onSend]);

  const save = () => {
    try { localStorage.setItem(STORE, JSON.stringify(data.current)); } catch { /* storage full or blocked */ }
    setCounts(countBy(data.current));
  };

  // ---------- camera + hand tracking ----------
  useEffect(() => {
    let stream;
    let alive = true;

    const draw = (ctx, lm, w, h) => {
      ctx.lineWidth = 4;
      ctx.strokeStyle = "rgba(229,163,30,0.9)";
      BONES.forEach(([a, b]) => {
        ctx.beginPath();
        ctx.moveTo(lm[a].x * w, lm[a].y * h);
        ctx.lineTo(lm[b].x * w, lm[b].y * h);
        ctx.stroke();
      });
      ctx.fillStyle = "#ffffff";
      lm.forEach((p) => { ctx.beginPath(); ctx.arc(p.x * w, p.y * h, 4, 0, 2 * Math.PI); ctx.fill(); });
    };

    const recordSample = (f, now) => {
      const r = rec.current;
      if (now > r.until || now - r.last < SAMPLE_EVERY) return;
      r.last = now;
      data.current.push({ label: pickedRef.current, f });
    };

    const recognize = (f, now) => {
      const h = hold.current;
      const r = data.current.length ? classify(f, data.current) : null;
      const label = r && r.d <= MAX_DIST && r.share >= 0.8 ? r.label : null;
      if (label !== h.label) { h.label = label; h.since = now; }
      const progress = label ? Math.max(0, Math.min(1, (now - h.since) / HOLD_MS)) : 0;
      if (label && progress >= 1 && now > h.cool) {
        if (disabledRef.current) {
          setFlash(T.busy);
        } else {
          sendRef.current(SIGNS.find((s) => s.id === label).request);
          setFlash(`${T.sent} ${name(label)}`);
        }
        h.cool = now + COOLDOWN_MS;
        h.since = now + COOLDOWN_MS;   // the same sign must be held again
      }
      if (now - h.ui > 100) { h.ui = now; setSeen(label ? { label, progress } : { label: null }); }
    };

    const loop = () => {
      const v = video.current;
      const c = canvas.current;
      if (v && c && landmarker.current && v.readyState >= 2) {
        const now = performance.now();
        const res = landmarker.current.detectForVideo(v, now);
        c.width = v.videoWidth;
        c.height = v.videoHeight;
        const ctx = c.getContext("2d");
        ctx.clearRect(0, 0, c.width, c.height);
        const lm = res.landmarks?.[0];
        if (lm) {
          draw(ctx, lm, c.width, c.height);
          const f = features(lm, res.handedness?.[0]?.[0]?.categoryName);
          if (modeRef.current === "teach") recordSample(f, now);
          else recognize(f, now);
        } else if (modeRef.current === "use" && now - hold.current.ui > 100) {
          hold.current.label = null;
          hold.current.ui = now;
          setSeen(null);
        }
      }
      raf.current = requestAnimationFrame(loop);
    };

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } });
        if (!alive) return;
        video.current.srcObject = stream;
        await video.current.play();
        const vision = await FilesetResolver.forVisionTasks(WASM);
        const options = (delegate) => ({
          baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: "VIDEO", numHands: 1,
        });
        try {
          landmarker.current = await HandLandmarker.createFromOptions(vision, options("GPU"));
        } catch {
          landmarker.current = await HandLandmarker.createFromOptions(vision, options("CPU"));
        }
        if (!alive) return;
        setStatus("");
        loop();
      } catch {
        setStatus(T.cameraError);
      }
    })();

    return () => {
      alive = false;
      cancelAnimationFrame(raf.current);
      stream?.getTracks().forEach((t) => t.stop());
      landmarker.current?.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!flash) return;
    const id = setTimeout(() => setFlash(""), 2500);
    return () => clearTimeout(id);
  }, [flash]);

  // ---------- teaching ----------
  const startRecording = () => {
    rec.current = { until: performance.now() + RECORD_MS, last: 0 };
    setRecording(true);
    setTimeout(() => { setRecording(false); save(); }, RECORD_MS + 50);
  };

  const clearSign = () => {
    data.current = data.current.filter((s) => s.label !== picked);
    save();
  };

  // leave-one-out: classify every sample using all the others
  const testAccuracy = () => {
    const d = data.current;
    const per = {};
    let ok = 0;
    d.forEach((s, i) => {
      const r = classify(s.f, d, i);
      per[s.label] = per[s.label] || { ok: 0, n: 0 };
      per[s.label].n++;
      if (r?.label === s.label) { per[s.label].ok++; ok++; }
    });
    setReport({ total: d.length ? Math.round((100 * ok) / d.length) : 0, per });
  };

  const exportData = () => {
    const blob = new Blob([JSON.stringify(data.current)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "robobrain_signs.json";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importData = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const arr = JSON.parse(await file.text());
      if (Array.isArray(arr) && arr.every((s) => s.label && Array.isArray(s.f) && s.f.length === 63)) {
        data.current = arr;
        save();
      }
    } catch { /* not our file */ }
    e.target.value = "";
  };

  return (
    <div className="sign-overlay" role="dialog" aria-label={T.title}>
      <div className="sign-card">
        <header className="sign-head">
          <h2>{T.title}</h2>
          <div className="segmented" role="group" aria-label={T.title}>
            <button aria-pressed={mode === "use"} onClick={() => setMode("use")}>{T.use}</button>
            <button aria-pressed={mode === "teach"} onClick={() => setMode("teach")}>{T.teach}</button>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label={T.close}>✕</button>
        </header>

        <div className="sign-body">
          <div className="sign-cam">
            <video ref={video} muted playsInline />
            <canvas ref={canvas} />
            {status && <div className="sign-status">{status}</div>}
            {recording && <div className="sign-rec">● {T.recording}</div>}
            {flash && <div className="sign-flash">{flash}</div>}
          </div>

          <div className="sign-side">
            {mode === "use" ? (
              <>
                {data.current.length === 0 ? (
                  <p className="sign-hint">{T.noData}</p>
                ) : (
                  <div className="sign-now">
                    {seen?.label ? (
                      <>
                        <strong>{name(seen.label)}</strong>
                        <div className="sign-bar"><span style={{ width: `${seen.progress * 100}%` }} /></div>
                        <small>{T.hold}</small>
                      </>
                    ) : (
                      <small>{T.showHand}</small>
                    )}
                  </div>
                )}
                <ul className="sign-list">
                  {SIGNS.map((s) => (
                    <li key={s.id} className={seen?.label === s.id ? "on" : ""}>
                      <span>{s[lang]}</span>
                      <small dir="auto">{s.request}</small>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <>
                <p className="sign-hint">{T.teachHint}</p>
                <div className="sign-chips">
                  {SIGNS.map((s) => (
                    <button key={s.id} className="sign-chip" aria-pressed={picked === s.id}
                      onClick={() => setPicked(s.id)} disabled={recording}>
                      {s[lang]} <small>{T.samples(counts[s.id] || 0)}</small>
                    </button>
                  ))}
                </div>
                <div className="sign-actions">
                  <button className="btn" onClick={startRecording} disabled={recording || !!status}>
                    {recording ? T.recording : T.record}
                  </button>
                  <button className="text-btn" onClick={clearSign} disabled={recording}>{T.clear}</button>
                </div>
                <div className="sign-actions">
                  <button className="btn ghost" onClick={testAccuracy} disabled={recording}>{T.test}</button>
                  <button className="btn ghost" onClick={exportData}>{T.export}</button>
                  <label className="btn ghost">
                    {T.import}
                    <input type="file" accept="application/json" onChange={importData} hidden />
                  </label>
                </div>
                {report && (
                  <div className="sign-report">
                    <strong>{T.accuracy(report.total)}</strong>
                    <ul>
                      {SIGNS.filter((s) => report.per[s.id]).map((s) => (
                        <li key={s.id}>
                          <span>{s[lang]}</span>
                          <span>{report.per[s.id].ok}/{report.per[s.id].n}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}