import { useState } from "react";
import { ROOMS } from "./i18n";

/* Small line icons, drawn for this app */
const PATHS = {
  plus: "M12 5v14M5 12h14",
  panel: "M4 5h16v14H4zM9 5v14",
  close: "M6 6l12 12M18 6 6 18",
  home: "M4 11.5 12 5l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5h-5v5H5a1 1 0 0 1-1-1z",
  sofa: "M5 11V8a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v3M3 13a2 2 0 0 1 4 0v2h10v-2a2 2 0 0 1 4 0v4H3zM5 17v2M19 17v2",
  pot: "M4 10h16M6 10v7a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-7M9 6V4M12 6V3M15 6V4",
  chat: "M20 12a8 8 0 0 1-11.6 7.1L4 20l1-4.2A8 8 0 1 1 20 12z",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2",
  trash: "M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12",
  map: "M9 4 3 6.5V20l6-2.5 6 2.5 6-2.5V4l-6 2.5zM9 4v13.5M15 6.5V20",
  globe: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9s1-6.5 3.5-9z",
  sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  moon: "M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z",
};

export function Icon({ name, size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

/* Which group a request belongs to: today, yesterday or earlier */
function dayGroup(at) {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (at >= startOfToday) return "today";
  if (at >= startOfToday - 86400000) return "yesterday";
  return "earlier";
}

function when(at, lang, group) {
  const locale = lang === "ar" ? "ar-SY" : "en-GB";
  return group === "earlier"
    ? new Date(at).toLocaleDateString(locale, { day: "numeric", month: "short" })
    : new Date(at).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
}

export default function Sidebar({
  t, lang, setLang, theme, setTheme, showMap, setShowMap,
  room, setRoom, onLoadRoom, canLoad, loadedId, tone,
  history, onPick, onClearHistory, onNewChat, open, onClose,
}) {
  const groups = ["today", "yesterday", "earlier"]
    .map((g) => [g, history.filter((h) => dayGroup(h.at) === g)])
    .filter(([, items]) => items.length > 0);
  const alreadyLoaded = loadedId === room && tone !== "bad";

  return (
    <aside className={`sidebar ${open ? "open" : ""}`} aria-label={t.menu}>
      <div className="side-head">
        <span className="logo" aria-hidden="true"><span /></span>
        <div className="brand-text">
          <span className="brand-name">RoboBrain</span>
          <span className="brand-tag">{t.tagline}</span>
        </div>
        <button className="icon-btn only-mobile" onClick={onClose} aria-label={t.close}>
          <Icon name="close" />
        </button>
      </div>

      <button className="new-chat" onClick={onNewChat}>
        <Icon name="plus" /> {t.newChat}
      </button>

      <section className="side-card">
        <div className="card-head">
          <Icon name="home" />
          <span>{t.room}</span>
        </div>

        <div className="room-list" role="radiogroup" aria-label={t.room}>
          {ROOMS.map((r) => (
            <button key={r.id} role="radio" aria-checked={room === r.id}
              className="room-opt" onClick={() => setRoom(r.id)}>
              <span className="room-icon"><Icon name={r.icon} size={17} /></span>
              <span className="room-name">{r[lang]}</span>
              {loadedId === r.id && <span className={`room-dot ${tone}`} />}
            </button>
          ))}
        </div>

        <button className="btn load-btn" onClick={onLoadRoom} disabled={!canLoad || alreadyLoaded}>
          {alreadyLoaded ? t.loaded : t.loadRoom}
        </button>
      </section>

      <section className="side-section grow">
        <div className="section-head">
          <h2>{t.history}</h2>
          {history.length > 0 && (
            <button className="icon-btn small" onClick={onClearHistory}
              aria-label={t.clearHistory} title={t.clearHistory}>
              <Icon name="trash" size={16} />
            </button>
          )}
        </div>

        {history.length === 0 ? (
          <div className="history-empty">
            <Icon name="clock" size={22} />
            <p>{t.noHistory}</p>
          </div>
        ) : (
          <div className="history">
            {groups.map(([g, items]) => (
              <div key={g} className="history-group">
                <h3>{t[g]}</h3>
                <ul>
                  {items.map((h) => (
                    <li key={h.at}>
                      <button className="history-item" onClick={() => onPick(h.text)} title={h.text}>
                        <Icon name="chat" size={16} />
                        <span className="h-text" dir="auto">{h.text}</span>
                        <time>{when(h.at, lang, g)}</time>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="side-card settings">
        <h2>{t.settings}</h2>

        <div className="setting">
          <span className="setting-label"><Icon name="map" />{t.showMap}</span>
          <button className="switch" role="switch" aria-checked={showMap} aria-label={t.showMap}
            onClick={() => setShowMap(!showMap)}>
            <span className="knob" />
          </button>
        </div>

        <div className="setting">
          <span className="setting-label"><Icon name="globe" />{t.language}</span>
          <div className="segmented" role="group" aria-label={t.language}>
            <button aria-pressed={lang === "ar"} onClick={() => setLang("ar")}>عربي</button>
            <button aria-pressed={lang === "en"} onClick={() => setLang("en")}>EN</button>
          </div>
        </div>

        <div className="setting">
          <span className="setting-label"><Icon name={theme === "dark" ? "moon" : "sun"} />{t.theme}</span>
          <div className="segmented" role="group" aria-label={t.theme}>
            <button aria-pressed={theme === "light"} onClick={() => setTheme("light")}
              aria-label={t.light} title={t.light}><Icon name="sun" size={15} /></button>
            <button aria-pressed={theme === "dark"} onClick={() => setTheme("dark")}
              aria-label={t.dark} title={t.dark}><Icon name="moon" size={15} /></button>
          </div>
        </div>
      </section>
    </aside>
  );
}