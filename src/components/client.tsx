"use client";

import Link from "next/link";
import { Pause, Play, Search, SkipBack, SkipForward, X } from "lucide-react";
import { createContext, useContext, useEffect, useOptimistic, useRef, useState, useTransition, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { completeLesson, completeOnboarding, setView } from "@/lib/actions";
import { splitGlossary } from "@/lib/engine/glossary";
import { compoundGrowth } from "@/lib/engine/market";
import { REGIONS, SECTORS } from "@/lib/catalog";
import { STARTER_WATCHLIST } from "@/lib/engine/routes";
import { COMMON_ZONES } from "@/lib/engine/time";
import { svgLinePath } from "@/lib/chart-path";
import { money, signedPct } from "@/lib/format";
import { isIosDevice, startSilentKeeper, stopSilentKeeper, enablePlaybackAudioSession } from "@/lib/audio-unlock";
import { useSyncExternalStore } from "react";

export function Disclosure({
  takeaway,
  meansForYou,
  children,
  label = "See details",
  defaultOpen = false,
}: {
  takeaway: ReactNode;
  meansForYou?: ReactNode;
  children: ReactNode;
  label?: string;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div>
      <div className="takeaway">{takeaway}</div>
      {meansForYou ? <div className="means">{meansForYou}</div> : null}
      <button type="button" className="btn-ghost" style={{ marginTop: 8 }} aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        {open ? "Hide details" : label}
      </button>
      {open ? <div className="detail">{children}</div> : null}
    </div>
  );
}

export function GlossaryText({ text }: { text: string }) {
  const parts = splitGlossary(text);
  return (
    <>
      {parts.map((part, index) =>
        part.type === "text" ? (
          <span key={index}>{part.text}</span>
        ) : (
          <Term key={index} definition={part.definition} lesson={part.lessonSlug} text={part.text} />
        ),
      )}
    </>
  );
}

function Term({ text, definition, lesson }: { text: string; definition: string; lesson?: string }) {
  const [open, setOpen] = useState(false);
  const id = `tip-${text.replace(/\s+/g, "-")}`;
  return (
    <span style={{ position: "relative", display: "inline" }}>
      <button type="button" className="term" aria-expanded={open} aria-describedby={open ? id : undefined} onClick={() => setOpen((value) => !value)} onBlur={() => setOpen(false)}>
        {text}
      </button>
      {open ? (
        <span role="tooltip" id={id} className="tip">
          {definition}{" "}
          {lesson ? <Link href={`/learn/${lesson}`}>Open the lesson</Link> : null}
        </span>
      ) : null}
    </span>
  );
}

/** audioUrl: a finished recording. Without one the text is read by the device voice. */
type Track = { id: string; title: string; text: string; audioUrl?: string };
type PlayerApi = {
  play: (tracks: Track[]) => void;
  toggle: () => void;
  next: () => void;
  prev: () => void;
  setRate: (rate: number) => void;
  state: { tracks: Track[]; index: number; playing: boolean; rate: number; progress: number; expanded: boolean };
};

const rates = [1, 1.25, 1.5, 1.75, 2];

const PlayerContext = createContext<PlayerApi | null>(null);

const noopSubscribe = () => () => {};

/** True on iPhone/iPad, false during server render and on every other device. */
function useIsIos(): boolean {
  return useSyncExternalStore(noopSubscribe, isIosDevice, () => false);
}

/** Small, quiet hint. Only rendered on iOS, where the Silent switch can mute the spoken brief. */
export function SilentModeHint() {
  const ios = useIsIos();
  if (!ios) return null;
  return (
    <p className="faint silent-hint" style={{ fontSize: 12.5, margin: "8px 0 0" }}>
      No sound? Turn off Silent Mode or turn up the volume.
    </p>
  );
}

export function usePlayer() {
  const value = useContext(PlayerContext);
  if (!value) throw new Error("Player is only available inside the app shell");
  return value;
}

export function PlayerProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState({ tracks: [] as Track[], index: 0, playing: false, rate: 1, progress: 0, expanded: false });
  useEffect(() => {
    if (typeof window === "undefined" || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const track = state.tracks[state.index];
    // Recorded tracks are played by the <audio> element below, not by the speech engine.
    if (track?.audioUrl) return;
    if (!state.playing || !track) {
      stopSilentKeeper();
      return;
    }
    enablePlaybackAudioSession();
    const utterance = new SpeechSynthesisUtterance(track.text);
    utterance.rate = state.rate;
    utterance.onboundary = (event) => {
      if (!track.text.length) return;
      setState((current) => ({ ...current, progress: Math.min(1, event.charIndex / track.text.length) }));
    };
    utterance.onend = () => {
      setState((current) => {
        if (current.index + 1 >= current.tracks.length) {
          stopSilentKeeper();
          return { ...current, playing: false, progress: 1 };
        }
        return { ...current, index: current.index + 1, progress: 0 };
      });
    };
    window.speechSynthesis.speak(utterance);
    const session = navigator.mediaSession;
    if (session) {
      session.metadata = new MediaMetadata({ title: "Ticq 7am Brief", artist: "Ticq", album: track.title });
      session.playbackState = "playing";
      try {
        session.setActionHandler("play", () => setState((current) => ({ ...current, playing: true })));
        session.setActionHandler("pause", () => {
          stopSilentKeeper();
          setState((current) => ({ ...current, playing: false }));
        });
        session.setActionHandler("nexttrack", () => setState((current) => ({ ...current, index: Math.min(current.tracks.length - 1, current.index + 1) })));
        session.setActionHandler("previoustrack", () => setState((current) => ({ ...current, index: Math.max(0, current.index - 1) })));
      } catch {
        /* some browsers reject handlers */
      }
    }
    return () => window.speechSynthesis.cancel();
  }, [state.playing, state.index, state.rate, state.tracks]);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const current = state.tracks[state.index];
  const recordedUrl = current?.audioUrl;
  // Plays a recorded track through a real <audio playsinline> element. Unlike speech, this keeps going with the
  // ringer on Silent and with the screen locked, and the lock screen controls come from MediaSession.
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!recordedUrl) {
      if (!audio.paused) audio.pause();
      return;
    }
    if (audio.dataset.src !== recordedUrl) {
      audio.dataset.src = recordedUrl;
      audio.src = recordedUrl;
    }
    audio.playbackRate = state.rate;
    if (state.playing) {
      if (audio.paused) audio.play().catch(() => setState((value) => ({ ...value, playing: false })));
    } else if (!audio.paused) {
      audio.pause();
    }
    const session = navigator.mediaSession;
    if (session && state.playing) {
      session.metadata = new MediaMetadata({ title: "Ticq 7am Brief", artist: "Ticq", album: current?.title ?? "Your 7am Brief" });
      session.playbackState = "playing";
      try {
        session.setActionHandler("play", () => setState((value) => ({ ...value, playing: true })));
        session.setActionHandler("pause", () => setState((value) => ({ ...value, playing: false })));
        session.setActionHandler("seekbackward", () => { audio.currentTime = Math.max(0, audio.currentTime - 15); });
        session.setActionHandler("seekforward", () => { audio.currentTime = Math.min(audio.duration || Infinity, audio.currentTime + 15); });
        session.setActionHandler("seekto", (details) => { if (typeof details.seekTime === "number") audio.currentTime = details.seekTime; });
      } catch {
        /* some browsers reject handlers */
      }
    } else if (session) {
      session.playbackState = "paused";
    }
  }, [recordedUrl, state.playing, state.rate, current?.title]);

  const audioEvents = {
    onTimeUpdate: () => {
      const audio = audioRef.current;
      if (!audio || !audio.duration || !recordedUrl) return;
      setState((value) => ({ ...value, progress: Math.min(1, audio.currentTime / audio.duration) }));
      try {
        navigator.mediaSession?.setPositionState({ duration: audio.duration, playbackRate: audio.playbackRate, position: audio.currentTime });
      } catch {
        /* position state is optional */
      }
    },
    onEnded: () => {
      setState((value) => {
        if (value.index + 1 >= value.tracks.length) return { ...value, playing: false, progress: 1 };
        return { ...value, index: value.index + 1, progress: 0 };
      });
    },
    // A pause from the lock screen or headphones arrives here, and the app's own state follows it.
    onPause: () => {
      const audio = audioRef.current;
      if (audio && !audio.ended && recordedUrl) setState((value) => (value.playing ? { ...value, playing: false } : value));
    },
    onPlay: () => {
      if (recordedUrl) setState((value) => (value.playing ? value : { ...value, playing: true }));
    },
    // If the recording cannot load, drop it and read the same text with the device voice instead.
    onError: () => {
      if (!recordedUrl) return;
      setState((value) => ({
        ...value,
        tracks: value.tracks.map((item) => (item.audioUrl === recordedUrl ? { ...item, audioUrl: undefined } : item)),
      }));
    },
  };

  const api: PlayerApi = {
    state,
    // startSilentKeeper must run inside the tap itself so iOS allows the audio session to switch.
    play: (tracks) => {
      const first = tracks[0];
      if (first?.audioUrl && audioRef.current) {
        // Recorded audio must also be started inside the tap, or iOS refuses to play it.
        stopSilentKeeper();
        const audio = audioRef.current;
        if (audio.dataset.src !== first.audioUrl) {
          audio.dataset.src = first.audioUrl;
          audio.src = first.audioUrl;
        }
        audio.currentTime = 0;
        audio.playbackRate = state.rate;
        audio.play().catch(() => setState((value) => ({ ...value, playing: false })));
      } else {
        startSilentKeeper();
      }
      setState((current) => ({ ...current, tracks, index: 0, playing: true, progress: 0 }));
    },
    toggle: () => {
      const audio = audioRef.current;
      if (recordedUrl && audio) {
        if (state.playing) audio.pause();
        else audio.play().catch(() => setState((value) => ({ ...value, playing: false })));
      } else if (!state.playing) startSilentKeeper();
      else stopSilentKeeper();
      setState((current) => ({ ...current, playing: !current.playing }));
    },
    next: () => setState((current) => ({ ...current, index: Math.min(current.tracks.length - 1, current.index + 1), progress: 0 })),
    prev: () => setState((current) => ({ ...current, index: Math.max(0, current.index - 1), progress: 0 })),
    setRate: (rate) => setState((current) => ({ ...current, rate })),
  };
  const track = state.tracks[state.index];
  const cut = track ? Math.floor(track.text.length * state.progress) : 0;
  return (
    <PlayerContext.Provider value={api}>
      {children}
      <audio ref={audioRef} playsInline preload="none" aria-hidden="true" style={{ display: "none" }} {...audioEvents} />
      {track ? (
        <div className="player" role="region" aria-label="Audio player">
          <button type="button" className="player-main" style={{ background: "transparent", color: "inherit", border: 0, textAlign: "left" }} onClick={() => setState((current) => ({ ...current, expanded: true }))}>
            <span>
              <strong>{track.title}</strong>
              <span className="faint" style={{ display: "block" }}>{state.index + 1} of {state.tracks.length} · {state.playing ? "Playing" : "Paused"}</span>
            </span>
          </button>
          <div className="progress-track" aria-hidden="true"><span style={{ width: `${Math.round(state.progress * 100)}%` }} /></div>
          <div className="row">
            <button type="button" onClick={api.prev} aria-label="Previous"><SkipBack size={18} /></button>
            <button type="button" onClick={api.toggle} aria-label={state.playing ? "Pause" : "Play"}>{state.playing ? <Pause size={18} /> : <Play size={18} />}</button>
            <button type="button" onClick={api.next} aria-label="Next"><SkipForward size={18} /></button>
            <button type="button" onClick={() => api.setRate(rates[(rates.indexOf(state.rate) + 1) % rates.length])} aria-label="Playback speed">{state.rate}x</button>
          </div>
        </div>
      ) : null}
      {track && state.expanded ? (
        <div className="player-full" role="dialog" aria-label="Full player">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <p className="kicker">Your 7am Brief</p>
            <button type="button" className="icon-btn" aria-label="Close player" onClick={() => setState((current) => ({ ...current, expanded: false }))}><X /></button>
          </div>
          <h1>{track.title}</h1>
          <p className="transcript"><mark>{track.text.slice(0, cut)}</mark>{track.text.slice(cut)}</p>
          <div className="progress-track"><span style={{ width: `${Math.round(state.progress * 100)}%` }} /></div>
          <SilentModeHint />
          <div className="row">
            <button type="button" onClick={api.prev} aria-label="Previous"><SkipBack /></button>
            <button type="button" className="btn" onClick={api.toggle} aria-label={state.playing ? "Pause" : "Play"}>{state.playing ? "Pause" : "Play"}</button>
            <button type="button" onClick={api.next} aria-label="Next"><SkipForward /></button>
            <button type="button" onClick={() => api.setRate(rates[(rates.indexOf(state.rate) + 1) % rates.length])}>{state.rate}x</button>
          </div>
        </div>
      ) : null}
    </PlayerContext.Provider>
  );
}

export function PlayButton({ tracks, label, compact = false, ghost = false }: { tracks: Track[]; label: string; compact?: boolean; ghost?: boolean }) {
  const player = usePlayer();
  if (compact) {
    return (
      <button type="button" className="icon-btn" aria-label={label} onClick={(event) => { event.stopPropagation(); player.play(tracks); }}>
        <Play size={18} />
      </button>
    );
  }
  return (
    <button type="button" className={ghost ? "btn-ghost" : "btn"} onClick={() => player.play(tracks)}>
      {label}
    </button>
  );
}

export function HeaderSearch() {
  const [open, setOpen] = useState(false);
  return (
    <div className="header-search">
      <button type="button" className="icon-link search-toggle" aria-label="Search" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <Search size={18} />
      </button>
      <form action="/search" className={open ? "search-form open" : "search-form"}>
        <input name="q" placeholder="Search headlines" aria-label="Search headlines" />
      </form>
    </div>
  );
}

export function SampleBanner({ live }: { live: boolean }) {
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;
  return (
    <div className="demo">
      <span>{live ? "Quotes and headlines are live from Finnhub. Charts and the macro snapshot stay sample." : "You are looking at sample data until a provider key is added."}</span>
      <button type="button" className="btn-ghost" onClick={() => setHidden(true)}>Dismiss</button>
    </div>
  );
}

export function ImpactMap({
  stories,
}: {
  stories: { id: string; headline: string; chains: { ticker: string; direction: string; primaryFactor: string | null; estimatedDollar: number; takeaway: string }[] }[];
}) {
  const [id, setId] = useState(stories[0]?.id ?? "");
  const story = stories.find((item) => item.id === id) ?? stories[0];
  if (!story) return <p className="muted">No holdings in this view, so the map is empty.</p>;
  const factors = [...new Set(story.chains.map((chain) => chain.primaryFactor).filter(Boolean))] as string[];
  const width = 760;
  const height = 360;
  return (
    <div>
      <div className="row" style={{ marginBottom: 10 }}>
        {stories.map((item) => (
          <button key={item.id} type="button" className={item.id === story.id ? "btn" : "pill"} onClick={() => setId(item.id)}>
            {item.headline.slice(0, 32)}
          </button>
        ))}
      </div>
      <svg className="map" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Impact map for ${story.headline}`}>
        <rect x="16" y="140" width="180" height="64" rx="12" fill="var(--tick)" />
        <text x="28" y="176" fill="#152006">Story</text>
        {factors.map((factor, index) => (
          <g key={factor}>
            <rect x="280" y={40 + index * 70} width="140" height="48" rx="12" fill="var(--elev)" stroke="var(--line)" />
            <text x="294" y={68 + index * 70}>{factor}</text>
            <line x1="196" y1="172" x2="280" y2={64 + index * 70} stroke="var(--gold)" />
          </g>
        ))}
        {story.chains.map((chain, index) => {
          const y = 30 + index * 52;
          const color = chain.direction === "negative" ? "var(--down)" : chain.direction === "positive" ? "var(--up)" : "var(--gold)";
          return (
            <g key={chain.ticker}>
              <rect x="520" y={y} width="210" height="42" rx="12" fill="var(--elev)" stroke={color} />
              <text x="534" y={y + 26}>{chain.ticker} {money(chain.estimatedDollar)}</text>
              <line x1="420" y1={factors.length ? 64 : 172} x2="520" y2={y + 21} stroke={color} />
            </g>
          );
        })}
      </svg>
      <ul>
        {story.chains.map((chain) => (
          <li key={chain.ticker}>
            <GlossaryText text={chain.takeaway} />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Calculator() {
  const [monthly, setMonthly] = useState(50);
  const [years, setYears] = useState(10);
  const [rate, setRate] = useState(7);
  const result = compoundGrowth({ monthly, years, annualReturn: rate / 100 });
  const max = Math.max(...result.series.map((point) => point.value), 1);
  return (
    <div className="grid split">
      <div className="panel">
        <Disclosure
          takeaway={`Putting in ${money(monthly)} a month for ${years} years at a steady ${rate}% illustration ends near ${money(result.futureValue)}.`}
          meansForYou="The gap between what you put in and the total is growth on top of growth. A real account will not follow a straight line."
        >
          <p>{result.assumptions.join(" ")}</p>
          <p>You would contribute {money(result.contributed)}. Illustrated growth is {money(result.growth)}.</p>
        </Disclosure>
        <div className="bars" aria-hidden="true" style={{ marginTop: 16 }}>
          {result.series.filter((_, index) => index % Math.ceil(result.series.length / 24) === 0).map((point) => (
            <i key={point.month} style={{ height: `${Math.max(4, (point.value / max) * 72)}px` }} />
          ))}
        </div>
      </div>
      <form className="panel grid">
        <label className="field">Monthly amount<input type="number" min={0} value={monthly} onChange={(event) => setMonthly(Number(event.target.value))} /></label>
        <label className="field">Years<input type="number" min={1} max={50} value={years} onChange={(event) => setYears(Number(event.target.value))} /></label>
        <label className="field">Illustration rate %<input type="number" min={0} max={20} step={0.5} value={rate} onChange={(event) => setRate(Number(event.target.value))} /></label>
      </form>
    </div>
  );
}

export function OnboardingForm() {
  const [step, setStep] = useState(0);
  const [timezone, setTimezone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || "America/New_York");
  const [experience, setExperience] = useState("new");
  const [regions, setRegions] = useState<string[]>(["United States"]);
  const [sectors, setSectors] = useState<string[]>(["Technology"]);
  const [practice, setPractice] = useState(false);
  const [real, setReal] = useState(false);
  const [tickers, setTickers] = useState<string[]>([...STARTER_WATCHLIST]);
  const toggle = (list: string[], value: string, set: (next: string[]) => void) => {
    set(list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);
  };
  return (
    <form
      className="panel grid"
      action={() => completeOnboarding({ timezone, experience, regions, sectors, practice, real, tickers })}
      onSubmit={(event) => {
        // Pressing Return in the time zone box submits a form that has no submit button yet.
        // Treat it as "Continue" until the last step.
        if (step < 3) {
          event.preventDefault();
          setStep((value) => Math.min(value + 1, 3));
        }
      }}
    >
      <p className="kicker">Step {step + 1} of 4</p>
      <div className="progress-track" role="progressbar" aria-valuemin={1} aria-valuemax={4} aria-valuenow={step + 1} aria-label="Onboarding progress">
        <span style={{ width: `${((step + 1) / 4) * 100}%` }} />
      </div>
      {step === 0 ? (
        <>
          <h2>Where should 7:00 mean?</h2>
          <label className="field">Time zone<input list="tz-list" value={timezone} onChange={(event) => setTimezone(event.target.value)} /></label>
          <datalist id="tz-list">{COMMON_ZONES.map((zone) => <option key={zone} value={zone} />)}</datalist>
          <p className="muted">Pick from the list or type a city like New York. We match it to a real time zone.</p>
          <p className="muted">Experience only changes which lessons and starter names we suggest. It does not hide anything.</p>
          <div className="row">
            {[
              ["new", "New to this"],
              ["learning", "Learning"],
              ["professional", "I work in markets"],
            ].map(([id, label]) => (
              <button type="button" key={id} className={experience === id ? "btn" : "pill"} onClick={() => setExperience(id)}>{label}</button>
            ))}
          </div>
        </>
      ) : null}
      {step === 1 ? (
        <>
          <h2>What do you want more of?</h2>
          <div className="row">
            {REGIONS.map((region) => (
              <button type="button" key={region} className={regions.includes(region) ? "btn" : "pill"} onClick={() => toggle(regions, region, setRegions)}>{region}</button>
            ))}
          </div>
          <div className="row">
            {SECTORS.map((sector) => (
              <button type="button" key={sector} className={sectors.includes(sector) ? "btn" : "pill"} onClick={() => toggle(sectors, sector, setSectors)}>{sector}</button>
            ))}
          </div>
        </>
      ) : null}
      {step === 2 ? (
        <>
          <h2>Which books should Ticq follow?</h2>
          <p className="muted">Practice, real holdings, both, or neither for now. With neither, your brief leads with the day&apos;s market essentials, and you can start practice any time.</p>
          <label className="row"><input type="checkbox" checked={practice} onChange={(event) => setPractice(event.target.checked)} /> Practice portfolio with $10,000 of fake money</label>
          <label className="row"><input type="checkbox" checked={real} onChange={(event) => setReal(event.target.checked)} /> Real holdings I will enter or import</label>
        </>
      ) : null}
      {step === 3 ? (
        <>
          <h2>Brands you already know</h2>
          <p className="muted">A starter watchlist. Add or skip any of them.</p>
          <div className="row">
            {STARTER_WATCHLIST.map((ticker) => (
              <button type="button" key={ticker} className={tickers.includes(ticker) ? "btn" : "pill"} onClick={() => toggle(tickers, ticker, setTickers)}>{ticker}</button>
            ))}
          </div>
        </>
      ) : null}
      <div className="row">
        {step > 0 ? <button type="button" className="btn-ghost" onClick={() => setStep((value) => value - 1)}>Back</button> : null}
        {step < 3
          // Separate keys: React must not reuse one <button> and flip its type from "button" to "submit"
          // in the middle of a tap, or that same tap submits the form and skips the last step.
          ? <button key="next" type="button" className="btn" onClick={() => setStep((value) => value + 1)}>Continue</button>
          : <button key="finish" className="btn" type="submit">Open Ticq</button>}
      </div>
    </form>
  );
}

export function ViewSwitch({ view }: { view: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [optimistic, setOptimistic] = useOptimistic(view, (_current: string, next: string) => next);
  const [pending, startTransition] = useTransition();
  return (
    <div className="row" role="group" aria-label="Portfolio view" aria-busy={pending}>
      {(["practice", "real", "combined"] as const).map((item) => (
        <button
          key={item}
          type="button"
          className={optimistic === item ? "btn" : "pill"}
          aria-pressed={optimistic === item}
          disabled={pending}
          onClick={() => {
            if (item === optimistic) return;
            startTransition(async () => {
              setOptimistic(item);
              await setView(item);
              // A ?book=practice in the address (left by a trade or import) would override the saved view.
              router.replace(pathname);
            });
          }}
        >
          {item === "practice" ? "Practice" : item === "real" ? "Real" : "Combined"}
        </button>
      ))}
    </div>
  );
}

export function LessonDone({ slug }: { slug: string }) {
  return (
    <button type="button" className="btn" onClick={() => completeLesson(slug)}>
      Mark lesson complete
    </button>
  );
}

export function LessonQuiz({
  questions,
}: {
  questions: { prompt: string; choices: string[]; answer: number; explain: string }[];
}) {
  const [picked, setPicked] = useState<number[]>(questions.map(() => -1));
  const [checked, setChecked] = useState(false);
  return (
    <div className="grid">
      {questions.map((question, index) => (
        <fieldset key={question.prompt} className="panel">
          <legend>{question.prompt}</legend>
          {question.choices.map((choice, choiceIndex) => (
            <label key={choice} className="row">
              <input
                type="radio"
                name={`lesson-${index}`}
                checked={picked[index] === choiceIndex}
                onChange={() => setPicked((current) => current.map((value, i) => (i === index ? choiceIndex : value)))}
              />
              {choice}
            </label>
          ))}
          {checked ? <p className="muted">{question.explain}</p> : null}
        </fieldset>
      ))}
      <button type="button" className="btn" onClick={() => setChecked(true)}>Check answers</button>
      {checked ? (
        <p>
          {picked.filter((value, index) => value === questions[index].answer).length} of {questions.length} match the lesson.
        </p>
      ) : null}
    </div>
  );
}

export function Spark({ values, up }: { values: number[]; up: boolean }) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const d = values
    .map((value, index) => {
      const x = (index / (values.length - 1)) * 120;
      const y = 32 - ((value - min) / span) * 28;
      return `${index === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg width="120" height="36" viewBox="0 0 120 36" aria-hidden="true">
      <path d={d} fill="none" stroke={up ? "var(--up)" : "var(--down)"} strokeWidth="2" />
    </svg>
  );
}

export function CandleChart({
  bars,
  ma,
}: {
  bars: { open: number; high: number; low: number; close: number; volume: number }[];
  ma?: (number | null)[];
}) {
  const width = 640;
  const height = 220;
  const slice = bars.slice(-80);
  const min = Math.min(...slice.map((bar) => bar.low));
  const max = Math.max(...slice.map((bar) => bar.high));
  const span = max - min || 1;
  const y = (value: number) => 20 + ((max - value) / span) * 160;
  const step = width / slice.length;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Candlestick chart" className="map">
      {slice.map((bar, index) => {
        const color = bar.close >= bar.open ? "var(--up)" : "var(--down)";
        const x = index * step + step / 2;
        return (
          <g key={index}>
            <line x1={x} x2={x} y1={y(bar.high)} y2={y(bar.low)} stroke={color} />
            <rect x={x - 2} y={Math.min(y(bar.open), y(bar.close))} width="4" height={Math.max(1, Math.abs(y(bar.close) - y(bar.open)))} fill={color} />
          </g>
        );
      })}
      {ma ? (
        <path
          d={svgLinePath(ma.slice(-80), (index) => index * step, y)}
          fill="none"
          stroke="var(--gold)"
          strokeWidth="1.5"
        />
      ) : null}
    </svg>
  );
}

export function priceLabel(change: number) {
  return <span className={change >= 0 ? "up num" : "down num"}>{signedPct(change)}</span>;
}
