import { useEffect, useRef, useState } from "react";
import { loadScene, getStatus, getMap, sendChat, sendVoice, frameUrl } from "./api";
import { STRINGS, ROOMS } from "./i18n";
import Welcome, { RobotMascot } from "./Welcome";
import Sidebar, { Icon } from "./Sidebar";
import SignPanel from "./SignPanel";
import "./App.css";

const STEP_ICON = { pending: "○", running: "◐", done: "✓", failed: "✕" };
const FURNITURE = new Set([
  "ArmChair", "Sofa", "DiningTable", "CoffeeTable", "CounterTop", "Fridge", "Television",
  "SideTable", "TVStand", "Bed", "Desk", "Shelf", "ShelvingUnit", "SinkBasin", "StoveBurner",
  "GarbageCan", "Microwave", "CoffeeMachine", "Toaster", "Dresser", "Chair", "Stool",
]);
const MOBILE = "(max-width: 900px)";

/* Browser storage helpers: never crash if storage is blocked */
function load(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : JSON.parse(v);
  } catch {
    return fallback;
  }
}
function save(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage blocked: the app still works, it just doesn't remember */
  }
}
function systemTheme() {
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}
function firstVisit() {
  try {
    return !sessionStorage.getItem("rb-welcomed");
  } catch {
    return true;
  }
}

function statusOf(s) {
  if (!s) return { key: "off", tone: "off" };
  if (s.scene_status === "loading") return { key: "loading", tone: "busy" };
  if (s.scene_status === "error") return { key: "error", tone: "bad" };
  if (s.scene_status !== "ready") return { key: "pick", tone: "off" };
  if (s.busy) return { key: "busy", tone: "busy" };
  return { key: "ready", tone: "ok" };
}

/* Floor plan: furniture, items, the robot with its field of view, and its path (units: cm) */
function FloorMap({ map, trail, target, currentRoom, t }) {
  const [hover, setHover] = useState(null);
  if (!map) return <div className="map-empty">{t.mapEmpty}</div>;

  // frame the map: the rooms (in a house), or this room's objects + the robot
  const rooms = map.rooms || [];
  const pts = [...map.objects.map((o) => [o.position[0], o.position[2]]),
               [map.robot.x, map.robot.z], ...rooms.flatMap((r) => r.polygon)];
  const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
  const pad = rooms.length ? 0.3 : 0.8;
  const minX = Math.min(...xs) - pad, maxX = Math.max(...xs) + pad;
  const minZ = Math.min(...zs) - pad, maxZ = Math.max(...zs) + pad;
  const X = (x) => (x - minX) * 100;
  const Y = (z) => (maxZ - z) * 100;
  const path = trail.filter(([x, z]) => x >= minX && x <= maxX && z >= minZ && z <= maxZ);

  // camera field of view: 90 degrees in front of the robot
  const r = (map.robot.rotation * Math.PI) / 180;
  const R = 150;
  const a1 = r - Math.PI / 4, a2 = r + Math.PI / 4;
  const fov = `M0 0 L${Math.sin(a1) * R} ${-Math.cos(a1) * R} A${R} ${R} 0 0 1 ${Math.sin(a2) * R} ${-Math.cos(a2) * R} Z`;

  return (
    <svg className="map-svg" viewBox={`0 0 ${(maxX - minX) * 100} ${(maxZ - minZ) * 100}`}>
    {rooms.map((r, i) => {
        const cx = r.polygon.reduce((s, p) => s + p[0], 0) / r.polygon.length;
        const cz = r.polygon.reduce((s, p) => s + p[1], 0) / r.polygon.length;
        return (
          <g key={`room-${i}`} className={`room ${r.type === currentRoom ? "active" : ""}`}>
            <polygon className="room-shape" points={r.polygon.map(([x, z]) => `${X(x)},${Y(z)}`).join(" ")} />
            <text className="room-label" x={X(cx)} y={Y(cz)}>{t.roomTypes[r.type] ?? r.type}</text>
          </g>
        );
      })}
      {path.length > 1 && (
        <polyline className="trail" points={path.map(([x, z]) => `${X(x)},${Y(z)}`).join(" ")} />
      )}

      {map.objects.map((o, i) => {
        const big = FURNITURE.has(o.cls);
        const isTarget = target === o.cls;
        return (
          <g key={i} tabIndex={0}
            className={`obj ${big ? "big" : "small"} ${isTarget ? "target" : ""}`}
            transform={`translate(${X(o.position[0])} ${Y(o.position[2])})`}
            onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}
            onFocus={() => setHover(i)} onBlur={() => setHover(null)}
            onClick={() => setHover(hover === i ? null : i)}>
            {isTarget && <circle r="26" className="target-ring" />}
            {big
              ? <rect x="-11" y="-11" width="22" height="22" rx="6" className="obj-shape" />
              : <circle r="7" className="obj-shape" />}
            {(hover === i || isTarget) && <text y="-22" className="obj-label">{o.cls}</text>}
          </g>
        );
      })}

      <g className="robot" transform={`translate(${X(map.robot.x)} ${Y(map.robot.z)})`}>
        <path d={fov} className="fov" />
        <circle r="16" className="radar" />
        <circle r="13" className="robot-body" />
        <line x1="0" y1="0" x2={Math.sin(r) * 20} y2={-Math.cos(r) * 20} className="robot-heading" />
      </g>
    </svg>
  );
}

export default function App() {
  const [lang, setLang] = useState(() => load("rb-lang", "ar"));
  const [theme, setTheme] = useState(() => load("rb-theme", systemTheme()));
  const [showMap, setShowMap] = useState(() => load("rb-map", true));
  const [sideOpen, setSideOpen] = useState(() => load("rb-side", true)); // laptop sidebar
  const [welcome, setWelcome] = useState(firstVisit);
  const [menuOpen, setMenuOpen] = useState(false); // phone drawer
  const [status, setStatus] = useState(null);
  const [map, setMap] = useState(null);
  const [trail, setTrail] = useState([]); // recent robot positions [x, z]
  const [frame, setFrame] = useState("");
  const [room, setRoom] = useState(ROOMS[0].id);
  const [text, setText] = useState("");
  const [messages, setMessages] = useState(() => load("rb-chat", [])); // {from, text, taskId?, voice?}
  const [history, setHistory] = useState(() => load("rb-history", [])); // {text, at}
  const [thinking, setThinking] = useState(false);
  const [recording, setRecording] = useState(false);
  const [signOpen, setSignOpen] = useState(false);
  const [error, setError] = useState("");
  const recorder = useRef(null);
  const chatEnd = useRef(null);
  const inputRef = useRef(null);

  const t = STRINGS[lang];
  const ready = status?.scene_status === "ready";
  const locked = !ready || status?.busy || thinking || recording;
  const st = statusOf(status);
  const current = ROOMS.find((r) => r.id === status?.scene);

  // current task: what the robot is going for, and how far it got
  const steps = status?.task?.steps || [];
  const running = steps.find((s) => s.status === "running");
  const target = status?.busy ? running?.object : null;
  const progress = status?.busy && steps.length
    ? (steps.filter((s) => s.status === "done").length + (running ? 0.5 : 0)) / steps.length
    : null;

  // Phone: open the drawer. Laptop: fold / unfold the sidebar.
  const toggleSidebar = () => {
    if (window.matchMedia(MOBILE).matches) setMenuOpen((v) => !v);
    else setSideOpen((v) => !v);
  };

  // Language: direction + page title
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    document.title = lang === "ar" ? "RoboBrain | روبوت المنزل" : "RoboBrain | Home robot";
    save("rb-lang", lang);
  }, [lang]);

  // Light / dark
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    save("rb-theme", theme);
  }, [theme]);

  useEffect(() => {
    save("rb-chat", messages.slice(-100));
  }, [messages]);

  useEffect(() => {
    save("rb-history", history);
  }, [history]);

  useEffect(() => {
    save("rb-map", showMap);
  }, [showMap]);

  useEffect(() => {
    save("rb-side", sideOpen);
  }, [sideOpen]);
  // A new room: forget the old map and the old path
  useEffect(() => {
    setMap(null);
    setTrail([]);
  }, [status?.scene]);

  // Ctrl+B (or Cmd+B) folds the sidebar, whatever the keyboard language
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyB") {
        e.preventDefault();
        if (window.matchMedia(MOBILE).matches) setMenuOpen((v) => !v);
        else setSideOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Status every second
  useEffect(() => {
    const id = setInterval(() => {
      getStatus().then(setStatus).catch(() => setStatus(null));
    }, 1000);
    return () => clearInterval(id);
  }, []);

  // Map + camera while a room is ready; remember where the robot walked
  useEffect(() => {
    if (!ready) return;
    const tick = () => {
      getMap().then((m) => {
        setMap(m);
        setTrail((tr) => {
          const p = [m.robot.x, m.robot.z];
          const last = tr[tr.length - 1];
          if (last && Math.hypot(last[0] - p[0], last[1] - p[1]) < 0.05) return tr;
          return [...tr, p].slice(-80);
        });
      }).catch(() => {});
      setFrame(frameUrl());
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [ready]);

  useEffect(() => {
    chatEnd.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, thinking]);

  const remember = (msg) =>
    setHistory((h) => [{ text: msg, at: Date.now() }, ...h.filter((x) => x.text !== msg)].slice(0, 30));

  const closeWelcome = () => {
    try {
      sessionStorage.setItem("rb-welcomed", "1");
    } catch {
      /* ignore */
    }
    setWelcome(false);
  };

  const start = () => {
    setError("");
    setMap(null);
    setTrail([]);
    setMenuOpen(false);
    loadScene(room).catch((e) => setError(e.message));
  };

  const ask = async (msg, via) => {
    if (!msg.trim() || locked) return;
    setText("");
    setError("");
    remember(msg);
    setMessages((m) => [...m, { from: "user", text: msg, via }]);
    setThinking(true);
    try {
      const task = await sendChat(msg);
      setMessages((m) => [...m, { from: "robot", text: task.reply, taskId: task.id }]);
    } catch (e) {
      setError(e.message);
    } finally {
      setThinking(false);
    }
  };

  const pickFromHistory = (msg) => {
    setText(msg);
    setMenuOpen(false);
    inputRef.current?.focus();
  };

  const toggleMic = async () => {
    if (recording) return recorder.current.stop();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks = [];
      const r = new MediaRecorder(stream);
      r.ondataavailable = (e) => chunks.push(e.data);
      r.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        setRecording(false);
        setThinking(true);
        try {
          const res = await sendVoice(new Blob(chunks, { type: "audio/webm" }));
          if (res.heard) remember(res.heard);
          setMessages((m) => [...m,
            { from: "user", text: res.heard, voice: true },
            { from: "robot", text: res.reply, taskId: res.id }]);
        } catch (e) {
          setError(e.message);
        } finally {
          setThinking(false);
        }
      };
      r.start();
      recorder.current = r;
      setRecording(true);
    } catch {
      setError(t.micDenied);
    }
  };

  return (
    <>
      {welcome && (
        <Welcome key={lang} t={t}
          onToggleLang={() => setLang(lang === "ar" ? "en" : "ar")}
          onStart={closeWelcome} />
      )}

      <div className={`shell ${sideOpen ? "" : "side-collapsed"}`}>
        <Sidebar
          t={t} lang={lang} setLang={setLang} theme={theme} setTheme={setTheme}
          showMap={showMap} setShowMap={setShowMap}
          loadedId={status?.scene} tone={st.tone}
          room={room} setRoom={setRoom} onLoadRoom={start} canLoad={!!status && !status.busy}
          history={history} onPick={pickFromHistory} onClearHistory={() => setHistory([])}
          onNewChat={() => { setMessages([]); setMenuOpen(false); }}
          open={menuOpen} onClose={() => setMenuOpen(false)}
        />
        {menuOpen && <div className="scrim" onClick={() => setMenuOpen(false)} />}

        <div className="main">
          <header className="topbar">
            <button className="icon-btn side-toggle" onClick={toggleSidebar}
              aria-label={t.menu} title={`${t.menu} (Ctrl+B)`}>
              <Icon name="panel" />
            </button>
            <div className="room-title">
              {current ? current[lang] : t.noRoom}
              {status?.room && <span className="here"> · {t.roomTypes[status.room] ?? status.room}</span>}
            </div>
            <div className={`chip chip-${st.tone}`}><span className="dot" />{t.status[st.key]}</div>
          </header>
          {progress !== null && (
            <div className="progress" aria-hidden="true">
              <span style={{ width: `${Math.max(progress * 100, 6)}%` }} />
            </div>
          )}

          <main className={`workspace ${showMap ? "" : "no-map"}`}>
            <section className="chat" aria-label={t.chat}>
              <div className="messages">
                {messages.length === 0 && !thinking && (
                  <div className="empty">
                    <RobotMascot size={90} waving={false} />
                    <h3>{t.emptyTitle}</h3>
                    <p>{t.emptyHint}</p>
                    <div className="suggestions">
                      {t.suggestions.map((s) => (
                        <button key={s} className="suggest" dir="auto" onClick={() => ask(s)} disabled={locked}>{s}</button>
                      ))}
                    </div>
                  </div>
                )}

                {messages.map((m, i) => {
                  const mSteps = m.taskId && status?.task?.id === m.taskId ? status.task.steps : null;
                  return (
                    <div key={i} className={`msg ${m.from}`}>
                      {m.from === "robot" && <span className="avatar" aria-hidden="true" />}
                      <div className="bubble" dir="auto">
                        {m.voice && <span className="voice-tag">🎤</span>}
                        {m.via === "sign" && <span className="voice-tag">✋</span>}
                        {m.text}
                        {mSteps?.length > 0 && (
                          <ol className="steps">
                            {mSteps.map((s, j) => (
                              <li key={j} className={`step ${s.status}`}>
                                <span className="step-icon">{STEP_ICON[s.status]}</span>
                                {t.actions[s.action] ?? s.action} <bdi>{s.object}</bdi>
                              </li>
                            ))}
                          </ol>
                        )}
                      </div>
                    </div>
                  );
                })}

                {thinking && (
                  <div className="msg robot thinking">
                    <span className="avatar" aria-hidden="true" />
                    <div className="bubble">{t.thinking}<span className="dots" /></div>
                  </div>
                )}
                <div ref={chatEnd} />
              </div>

              {error && <p className="error" role="alert">{error}</p>}

              <div className="composer">
                <input
                  ref={inputRef}
                  dir="auto"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && ask(text)}
                  placeholder={ready ? t.placeholderReady : t.placeholderNoRoom}
                  disabled={locked}
                />
                <button className="mic" onClick={() => setSignOpen(true)} disabled={!ready}
                  aria-label={lang === "ar" ? "أوامر بالإشارة" : "Sign commands"}>✋</button>
                <button className={`mic ${recording ? "on" : ""}`} onClick={toggleMic}
                  disabled={!ready || status?.busy || thinking}
                  aria-label={recording ? t.micStop : t.micStart}>
                  {recording ? "■" : "🎤"}
                </button>
                <button className="btn" onClick={() => ask(text)} disabled={locked || !text.trim()}>{t.send}</button>
              </div>
            </section>

            {showMap && (
              <section className="world" aria-label={t.room}>
                <div className="world-split">
                  {/* the floor plan, on its own */}
                  <div className="map-wrap">
                    <FloorMap map={map} trail={trail} target={target} currentRoom={status?.room} t={t} />
                    {map && (
                      <div className="legend">
                        <span><i className="lg big" />{t.legendFurniture}</span>
                        <span><i className="lg small" />{t.legendItems}</span>
                        <span><i className="lg bot" />{t.legendRobot}</span>
                      </div>
                    )}
                  </div>

                  {/* beside it: what the robot sees + what it found */}
                  <div className="camera-panel">
                    <figure className="camera">
                      {ready && frame
                        ? <img src={frame} alt={t.camera} />
                        : <div className="camera-empty">{t.cameraEmpty}</div>}
                      <figcaption>
                        {ready && <span className="live">{t.live}</span>}
                        {t.camera}
                      </figcaption>
                    </figure>

                    {status?.objects?.length > 0 && (
                      <div className="found">
                        <p>{t.found(status.objects.length)}</p>
                        <div className="found-list">
                          {status.objects.map((o) => <span key={o} className="tag">{o}</span>)}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </section>
            )}
          </main>
        </div>
      </div>
      {signOpen && (
        <SignPanel lang={lang} disabled={locked}
          onSend={(text) => ask(text, "sign")}
          onClose={() => setSignOpen(false)} />
      )}
    </>
  );
}