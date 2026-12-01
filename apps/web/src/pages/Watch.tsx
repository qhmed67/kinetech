import { useEffect, useRef, useState, type ReactNode } from "react";
import { IconHeart, IconHeartFilled } from "@tabler/icons-react";
import { getCourse, getVideos, useContent, type VideoView } from "../store";
import { ProtectedVideoPlayer, type PlayDenied } from "../components/ProtectedVideoPlayer";
import { ExamTake } from "../components/ExamTake";
import { CourseOutline, type LessonState } from "../components/CourseOutline";
import { LessonRail } from "../components/LessonRail";
import type { ExamKind } from "../lib/db/examsDb";
import type { KtUser } from "../auth";
import { useLang } from "../components/lang";
import { isSupabaseConfigured } from "../lib/db/env";
import {
  MAX_VIEWS,
  getViews,
  isDone,
  isUnlocked,
  recordDone,
  replaceProgress,
  unlockNextOnStart,
} from "../watch";

const WA = "https://wa.me/201042031062";

/** Upper bound on resolving a lesson's DB row id. Past this the page shows a
 *  retryable error instead of an empty skeleton that never resolves. */
const RESOLVE_TIMEOUT_MS = 12_000;

/** Real exams/assignments attached to the lesson (structured content). */
function LessonExams({ slug, idx }: { slug: string; idx: number }) {
  const { t } = useLang();
  const x = t.exam;
  const [videoId, setVideoId] = useState<string | null>(null);
  const [has, setHas] = useState<{ exam: boolean; assignment: boolean }>({ exam: false, assignment: false });
  const [openKind, setOpenKind] = useState<ExamKind | null>(null);
  const [deepReview, setDeepReview] = useState(false);
  // Attempt already submitted → the button flips to Review (opens the modal
  // straight in review mode). Refreshed when the modal closes (new submit).
  const [submitted, setSubmitted] = useState<{ exam: boolean; assignment: boolean }>({ exam: false, assignment: false });

  // Deep link: dashboard Review buttons land here and open the exam modal
  // directly (in review mode for graded attempts) — no extra clicks.
  const consumeDeepLink = () => {
    try {
      const raw = window.sessionStorage.getItem("kt-open-exam");
      if (!raw) return null;
      const want = JSON.parse(raw) as { slug?: string; idx?: number; kind?: ExamKind };
      if (want && want.slug === slug && want.idx === idx && (want.kind === "exam" || want.kind === "assignment")) {
        window.sessionStorage.removeItem("kt-open-exam");
        return want.kind;
      }
    } catch {
      /* ignore malformed flag */
    }
    return null;
  };

  useEffect(() => {
    let alive = true;
    setVideoId(null);
    setHas({ exam: false, assignment: false });
    setOpenKind(null);
    setDeepReview(false);
    setSubmitted({ exam: false, assignment: false });
    if (!isSupabaseConfigured()) return;
    void import("../lib/db/examsDb").then(async (m) => {
      try {
        const id = await m.videoIdBySlug(slug, idx);
        if (!alive || !id) return;
        const [exam, assign, resExam, resAssign] = await Promise.all([
          m.getExam(id, "exam").catch(() => null),
          m.getExam(id, "assignment").catch(() => null),
          m.getMyResult(id, "exam").catch(() => null),
          m.getMyResult(id, "assignment").catch(() => null),
        ]);
        if (!alive) return;
        setVideoId(id);
        setHas({ exam: exam !== null, assignment: assign !== null });
        setSubmitted({ exam: resExam?.result !== null, assignment: resAssign?.result !== null });
        const deep = consumeDeepLink();
        if (deep && (deep === "exam" ? exam : assign)) {
          setOpenKind(deep);
          setDeepReview(true);
        }
      } catch {
        /* no structured exams — links section covers the rest */
      }
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, idx]);

  const open = (kind: ExamKind, review: boolean) => {
    if (!videoId) return;
    setOpenKind(kind);
    setDeepReview(review);
  };

  const closeModal = () => {
    // Re-check server state: a fresh submit flips Take → Review instantly.
    setOpenKind(null);
    setDeepReview(false);
    if (!videoId || !isSupabaseConfigured()) return;
    void import("../lib/db/examsDb")
      .then(async (m) => {
        const [resExam, resAssign] = await Promise.all([
          m.getMyResult(videoId, "exam").catch(() => null),
          m.getMyResult(videoId, "assignment").catch(() => null),
        ]);
        setSubmitted({ exam: resExam?.result != null, assignment: resAssign?.result != null });
      })
      .catch(() => {
        /* keep previous labels */
      });
  };

  if (!has.exam && !has.assignment) return null;
  return (
    <div className="mt-6">
      <div className="mt-3 flex flex-wrap gap-3">
        {has.exam && (
          submitted.exam ? (
            <button type="button" onClick={() => void open("exam", true)} className="btn btn-secondary" style={{ minHeight: 44 }}>
              {x.reviewBtn}
            </button>
          ) : (
            <button type="button" onClick={() => void open("exam", false)} className="btn btn-primary" style={{ minHeight: 44 }}>
              {x.takeExam}
            </button>
          )
        )}
        {has.assignment && (
          submitted.assignment ? (
            <button type="button" onClick={() => void open("assignment", true)} className="btn btn-secondary" style={{ minHeight: 44 }}>
              {x.reviewBtn}
            </button>
          ) : (
            <button type="button" onClick={() => void open("assignment", false)} className="btn btn-secondary" style={{ minHeight: 44 }}>
              {x.takeAssign}
            </button>
          )
        )}
      </div>
      {openKind && videoId && (
        <ExamTake videoId={videoId} kind={openKind} startInReview={deepReview} onClose={closeModal} />
      )}
    </div>
  );
}

export function Watch({  slug,
  video,
  user,
  ready,
}: {
  slug: string;
  video: number;
  user: KtUser | null;
  ready?: boolean;
}) {
  const { lang, t } = useLang();
  const w = t.watch;
  useContent();
  const course = getCourse(lang, slug);
  const videos: VideoView[] = getVideos(slug);
  const [plays, setPlays] = useState(0);
  const [, setDoneTick] = useState(0);
  const counted = useRef(false);
  // Real media duration (not the nominal minutes label) drives completion.
  const [realDur, setRealDur] = useState(0);
  // Minutes self-heal: first real duration per lesson corrects videos.mins
  // locally + server-side, so the stored value is measured, never typed.
  const minsSavedRef = useRef(false);
  // Playback grant: resolved video row id (player fetches its URL itself),
  // plus terminal play states surfaced by the player.
  const [videoId, setVideoId] = useState<string | null>(null);
  const [resolving, setResolving] = useState(true);
  const [resolveFailed, setResolveFailed] = useState(false);
  const [playErr, setPlayErr] = useState<PlayDenied | null>(null);
  const [playKey, setPlayKey] = useState(0);
  const [sessionDead, setSessionDead] = useState(false);
  // Continuous-watch accumulator: only contiguous playback counts toward
  // completion. Seek jumps reset continuity, so scrubbing to the end grants
  // nothing (server re-validates against DB-side minutes).
  const watchAcc = useRef({ last: 0, total: 0 });
  // Favorites live on the server. null = this database has no favorites yet,
  // so the control stays hidden instead of offering a button that cannot save.
  const [favoriteIds, setFavoriteIds] = useState<Set<number> | null>(null);
  const [favError, setFavError] = useState(false);

  // Granted enrollment (or admin testing) unlocks content. Server RPCs
  // re-enforce sign-in + caps independently — this gate is UX only.
  const enrolled = !!user && !user.banned && (user.enrolled.includes(slug) || user.role === "admin");

  useEffect(() => {
    let alive = true;
    void import("../lib/db/favoritesDb")
      .then((m) => m.favoriteLessonIndexes(slug))
      .then((list) => {
        if (alive) setFavoriteIds(list === null ? null : new Set(list));
      })
      .catch(() => {
        if (alive) setFavoriteIds(null);
      });
    return () => {
      alive = false;
    };
  }, [slug]);

  useEffect(() => {
    if (ready && !user) {
      window.location.href = "signin.html";
      return;
    }
    if (user?.banned) window.location.hash = "#/dashboard";
  }, [user, ready]);

  // Monotonic guard must reset per video: Math.max against the PREVIOUS
  // lesson's count leaked "limit reached" onto unopened lessons.
  const videoRef = useRef(video);
  useEffect(() => {
    counted.current = false;
    minsSavedRef.current = false;
    watchAcc.current = { last: 0, total: 0 };
    setRealDur(0);
    setPlayErr(null);
    setPlayKey(0);
    setSessionDead(false);
    setVideoId(null);
    setResolving(true);
    setResolveFailed(false);
    if (!course || !isSupabaseConfigured()) {
      setResolving(false);
      return;
    }
    // Resolve the DB row id for this position (player fetches its own URL).
    const total = course.modules.length;
    const at = Math.min(Math.max(0, video), Math.max(0, total - 1));
    if (user && course) {
      if (videoRef.current !== video) {
        videoRef.current = video;
        setPlays(getViews(user, slug, video));
      } else {
        // same video remount (fullscreen transitions, HMR): never lower
        setPlays((p) => Math.max(p, getViews(user, slug, video)));
      }
    }
    window.scrollTo(0, 0);
    let alive = true;
    // A resolve that never settles used to leave `resolving` stuck true forever:
    // the page kept rendering the empty pulse skeleton (a blank box where the
    // player belongs) and swallowed the error, so a student saw a dead page and
    // a view was already burned by /api/play. Bound it and surface a real state.
    const settle = window.setTimeout(() => {
      if (!alive) return;
      alive = false;
      setResolveFailed(true);
      setResolving(false);
    }, RESOLVE_TIMEOUT_MS);
    void import("../lib/db/examsDb")
      .then((m) => m.videoIdBySlug(course.slug, at))
      .then((id) => {
        if (!alive) return;
        window.clearTimeout(settle);
        setVideoId(id);
        setResolving(false);
      })
      .catch(() => {
        if (!alive) return;
        window.clearTimeout(settle);
        setResolveFailed(true);
        setResolving(false);
      });
    return () => {
      alive = false;
      window.clearTimeout(settle);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, video]);

  // Server truth wins on page open: an admin restart (or another device)
  // only reaches this browser by re-reading — local cache alone would show
  // stale burned-out counts forever. refreshKey lets the limit screen retry.
  const [refreshKey, setRefreshKey] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  // Parts touched (sticky-unlock persisted) this session — no repeat calls.
  const touchedRef = useRef<string>("");
  // Latest fetch wins: a slow answer for a previous lesson must never
  // overwrite the current one (the old alive-flag, race-safe).
  const refreshSeq = useRef(0);
  // Single source of counts: re-read server rows and mirror them locally.
  // Called on mount AND once real playback starts (the grant may have burned
  // a view our mount snapshot predates). Never invents counts client-side —
  // local +1 estimates overshot the server (repeat window) and oscillated.
  const refreshServerCounts = (targetIdx: number) => {
    if (!isSupabaseConfigured() || !user || !course) return;
    const my = ++refreshSeq.current;
    setRefreshing(true);
    void import("../lib/db/watchDb")
      .then((m) => m.getWatchStateDb(slug, lang))
      .then((rows) => {
        if (my !== refreshSeq.current) return;
        replaceProgress(
          user,
          slug,
          rows.map((r) => ({ idx: r.sort_order, views: r.views_count, done: r.done, unlocked: r.unlocked })),
        );
        const cur = rows.find((r) => r.sort_order === targetIdx);
        setPlays(cur ? cur.views_count : 0);
        setDoneTick((n) => n + 1);
        // Persist the open state: an opened-while-entitled part stays open
        // even if an admin later restarts a DIFFERENT part. Burns no views.
        if (cur && cur.unlocked) {
          const key = `${slug}:${targetIdx}`;
          if (touchedRef.current !== key) {
            touchedRef.current = key;
            void import("../lib/db/watchDb")
              .then((w) => (cur.video_id ? w.touchUnlockedDb(cur.video_id) : Promise.resolve()))
              .catch(() => {
                /* unlocked display already correct; server sync retries later */
              });
          }
        }
      })
      .catch(() => {
        /* offline — local counts stay */
      })
      .finally(() => {
        if (my === refreshSeq.current) setRefreshing(false);
      });
  };
  useEffect(() => {
    if (!isSupabaseConfigured() || !user || !course) {
      setRefreshing(false);
      return;
    }
    refreshServerCounts(idx);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, video, lang, user?.email, refreshKey]);

  if (!user) return null;

  // The rail is the navigation of this view (the top bar steps aside on
  // desktop), so every state of the page keeps it. The curriculum is passed
  // separately so it can sit on the end side while the lesson keeps the room.
  const shell = (body: ReactNode, outline?: ReactNode) => (
    <main
      id="content"
      className="min-h-dvh w-full"
      style={{ background: "color-mix(in srgb, var(--kt-line) 55%, white)" }}
    >
      <div className="flex w-full items-start">
        <LessonRail user={user} />
        <div className="mx-auto min-w-0 w-full max-w-[1680px] flex-1 px-4 pb-16 pt-5 sm:px-6 lg:px-5">
          <div
            className={
              outline
                ? "grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_clamp(300px,31vw,480px)] xl:gap-10"
                : ""
            }
          >
            <div className="min-w-0">{body}</div>
            {outline && (
              <aside className="min-w-0 xl:sticky xl:top-5 xl:max-h-[calc(100dvh-2.5rem)] xl:overflow-y-auto xl:overscroll-contain [scrollbar-width:thin]">
                {outline}
              </aside>
            )}
          </div>
        </div>
      </div>
    </main>
  );

  // Re-granted mid-session? The App refreshes grants on every navigation,
  // but a stale list must never blank-screen: say so with a retry.
  if (!enrolled) {
    return shell(
      <div className="rounded-[20px] border p-8 text-center" style={{ borderColor: "var(--kt-line)" }}>
        <p className="text-lg font-bold" style={{ fontFamily: "var(--font-display)" }}>{w.noAccessT}</p>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>{w.noAccessD}</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="btn btn-secondary mt-5"
        >
          {w.retryBtn}
        </button>
      </div>,
    );
  }

  // Missing course or zero lessons must NEVER white-screen: friendly panels.
  if (!course) {
    return shell(
      <div className="rounded-[20px] border p-8 text-center" style={{ borderColor: "var(--kt-line)" }}>
        <p className="text-lg font-bold" style={{ fontFamily: "var(--font-display)" }}>{w.noCourseT}</p>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>{w.noCourseD}</p>
        <a href="#/courses" className="btn btn-secondary mt-5">{w.backToCourse}</a>
      </div>,
    );
  }
  const total = course.modules.length;
  if (total === 0) {
    return shell(
      <>
        <a href={`#/courses/${slug}`} className="text-sm font-bold" style={{ color: "var(--accent)" }}>
          {w.backToCourse}
        </a>
        <div className="mt-5 rounded-[20px] border p-8 text-center" style={{ borderColor: "var(--kt-line)" }}>
          <p className="text-lg font-bold" style={{ fontFamily: "var(--font-display)" }}>{w.emptyT}</p>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>{w.emptyD}</p>
        </div>
      </>,
    );
  }

  const idx = Math.min(Math.max(0, video), total - 1);
  const mod = course.modules[idx] ?? { t: "", d: "" };
  const vid = videos[idx] ?? { src: "", mins: 10, assign: "", exam: "" };
  const left = Math.max(0, MAX_VIEWS - plays);
  const unlocked = isUnlocked(user, slug, idx);
  const links = [
    vid.assign ? { label: w.assignL, href: vid.assign } : null,
    vid.exam ? { label: w.examL, href: vid.exam } : null,
  ].filter((x): x is { label: string; href: string } => x !== null);

  const onProgress = (seconds: number) => {
    // accumulate only contiguous playback — jumps >2s are seeks, never watched
    const acc = watchAcc.current;
    const delta = seconds - acc.last;
    if (delta >= 0 && delta < 2) acc.total += delta;
    acc.last = seconds;
    // Count display follows the SERVER only: the grant may already have
    // burned this view at mount (or the repeat window spared it) — a local
    // +1 here overshot and oscillated on every remount. Mirror the unlock
    // instantly, then re-read the authoritative count once per playback.
    if (counted.current || seconds < 3 || left <= 0) return;
    counted.current = true;
    // Owner rule: starting part N opens part N+1 (sticky; server mirrors
    // via migration 20261041's prev-started OR).
    unlockNextOnStart(user, slug, idx);
    refreshServerCounts(idx);
  };

  const onPlayDenied = (e: PlayDenied) => {
    setPlayErr(e);
  };

  const onSessionDead = () => {
    setSessionDead(true);
  };

  const signOutToLogin = () => {
    void import("../auth")
      .then((m) => m.signOutEverywhere())
      .catch(() => {})
      .finally(() => {
        window.location.href = "signin.html";
      });
  };

  const onSeeked = (seconds: number) => {
    watchAcc.current.last = seconds;
  };

  const onDuration = (seconds: number) => {
    setRealDur((prev) => (prev > 0 ? prev : seconds));
    // First real duration: heal the stored minutes (measured, not typed).
    if (!minsSavedRef.current && Number.isFinite(seconds) && seconds > 0) {
      minsSavedRef.current = true;
      const real = Math.max(1, Math.ceil(seconds / 60));
      if (real !== (vid.mins || 10)) {
        void import("../store").then((s) => s.setVideoMins(slug, idx, real));
        void import("../lib/db/examsDb")
          .then((m) => m.videoIdBySlug(slug, idx))
          .then((v) => {
            if (!v) return;
            return import("../lib/db/watchDb").then((w) => w.reportVideoMins(v, real));
          })
          .catch(() => {
            /* pre-migration DB or offline — local value stays */
          });
      }
    }
  };

  const onEnded = () => {
    // Ended playback completes outright — seek-to-end included, by decision.
    // The next part opens; watching honestly remains the student's choice.
    if (recordDone(user, slug, idx, watchAcc.current.total, realDur, vid.mins, true)) {
      setDoneTick((n) => n + 1);
    }
  };

  const go = (i: number) => {
    window.location.hash = `#/courses/${slug}/watch/${i}`;
  };

  // Locked lessons stay disabled: the unlock chain has one owner, the server.
  const stateOf = (i: number): LessonState => {
    if (!isUnlocked(user, slug, i)) return "locked";
    if (isDone(user, slug, i)) return i === idx ? "current" : "done";
    return i === idx ? "current" : "todo";
  };

  const isFavorite = favoriteIds?.has(idx) ?? false;
  const toggleFavorite = () => {
    if (!videoId || !favoriteIds) return;
    const on = !favoriteIds.has(idx);
    const next = new Set(favoriteIds);
    if (on) next.add(idx);
    else next.delete(idx);
    setFavoriteIds(next);
    setFavError(false);
    void import("../lib/db/favoritesDb")
      .then((m) => m.setLessonFavorite(videoId, on))
      .catch(() => {
        setFavoriteIds(favoriteIds);
        setFavError(true);
      });
  };

  return (
    <main id="content" className="section">
      <div className="mx-auto grid w-full max-w-[1560px] items-start gap-6 px-4 sm:px-6 lg:grid-cols-[auto_minmax(0,1fr)_380px] lg:gap-8 lg:px-8">
        <LessonRail user={user} />

        {/* MAIN */}
        <div className="min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <a
              href={`#/courses/${slug}`}
              className="inline-flex min-h-[44px] items-center text-sm font-bold"
              style={{ color: "var(--accent)" }}
            >
              {w.backToCourse}
            </a>
            <div className="flex items-center gap-2">
              <h1
                className="text-2xl font-bold md:text-3xl"
                style={{ fontFamily: "var(--font-display)" }}
              >
                {mod.t}
              </h1>
              {favoriteIds && (
                <button
                  type="button"
                  onClick={toggleFavorite}
                  disabled={!videoId}
                  aria-pressed={isFavorite}
                  aria-label={isFavorite ? w.removeFavorite : w.addFavorite}
                  title={isFavorite ? w.removeFavorite : w.addFavorite}
                  className="grid h-11 w-11 place-items-center rounded-full border transition-colors disabled:opacity-50"
                  style={{
                    borderColor: "var(--kt-line)",
                    background: isFavorite ? "var(--accent-soft)" : "transparent",
                    color: isFavorite ? "var(--accent)" : "var(--muted)",
                  }}
                >
                  {isFavorite ? <IconHeartFilled size={20} aria-hidden="true" /> : <IconHeart size={20} stroke={1.8} aria-hidden="true" />}
                </button>
              )}
            </div>
          </div>
          {mod.d && (
            <p className="mt-2 max-w-[70ch] leading-relaxed" style={{ color: "var(--muted)" }}>
              {mod.d}
            </p>
          )}
          {favoriteIds && (
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={toggleFavorite}
                aria-pressed={isFavorite}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-full border px-4 text-[13px] font-bold transition-colors"
                style={{
                  borderColor: "var(--kt-line)",
                  background: isFavorite ? "var(--accent-soft)" : "transparent",
                  color: isFavorite ? "var(--accent)" : "var(--muted)",
                }}
              >
                {isFavorite ? <IconHeartFilled size={16} aria-hidden="true" /> : <IconHeart size={16} stroke={1.8} aria-hidden="true" />}
                {isFavorite ? w.removeFavorite : w.addFavorite}
              </button>
              {favError && (
                <span className="text-[13px]" style={{ color: "var(--muted)" }}>
                  {w.favoriteFail}
                </span>
              )}
            </div>
          )}

            <div className="mt-5">
              {sessionDead ? (
                <div
                  className="rounded-[20px] border p-8 text-center"
                  style={{ borderColor: "var(--kt-line)" }}
                  role="alert"
                >
                  <p className="text-lg font-bold" style={{ fontFamily: "var(--font-display)" }}>
                    تم تسجيل الدخول من جهاز آخر
                  </p>
                  <p className="mt-1 text-sm" style={{ color: "var(--muted)" }} dir="ltr">
                    Signed in on another device. This device has been signed out.
                  </p>
                  <div className="mt-5 flex flex-wrap justify-center gap-3">
                    <button type="button" onClick={signOutToLogin} className="btn btn-primary">
                      {lang === "ar" ? "تسجيل الدخول" : "Sign in"}
                    </button>
                  </div>
                </div>
              ) : playErr ? (
                <div
                  className="rounded-[20px] border p-8 text-center"
                  style={{ borderColor: "var(--kt-line)" }}
                  role="alert"
                >
                  <p className="text-lg font-bold" style={{ fontFamily: "var(--font-display)" }}>
                    {playErr.ar !== "" ? playErr.ar : playErr.en !== "" ? playErr.en : w.refreshFail}
                  </p>
                  {playErr.ar !== "" && playErr.en !== "" && playErr.ar !== playErr.en && (
                    <p className="mt-1 text-sm" dir="ltr" style={{ color: "var(--muted)" }}>
                      {playErr.en}
                    </p>
                  )}
                  <div className="mt-5 flex flex-wrap justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setPlayErr(null);
                        setPlayKey((k) => k + 1);
                        setRefreshKey((k) => k + 1);
                      }}
                      disabled={refreshing}
                      className="btn btn-secondary disabled:opacity-60"
                    >
                      {refreshing ? "…" : w.retryBtn}
                    </button>
                    <a href={WA} className="btn btn-primary">
                      WhatsApp
                    </a>
                  </div>
                </div>
              ) : !unlocked ? (
                <div
                  className="rounded-[20px] p-8 text-center"
                  style={{ background: "var(--surface)" }}
                >
                  <p className="text-lg font-bold" style={{ fontFamily: "var(--font-display)" }}>
                    {w.lockedT}
                  </p>
                  <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
                    {w.lockedD}
                  </p>
                </div>
              ) : left <= 0 ? (
                <div
                  className="rounded-[20px] border p-8 text-center"
                  style={{ borderColor: "var(--kt-line)" }}
                >
                  <p className="text-lg font-bold" style={{ fontFamily: "var(--font-display)" }}>
                    {w.limitT}
                  </p>
                  <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
                    {w.limitD}
                  </p>
                  <div className="mt-5 flex flex-wrap justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => setRefreshKey((k) => k + 1)}
                      disabled={refreshing}
                      className="btn btn-secondary disabled:opacity-60"
                    >
                      {refreshing ? "…" : w.retryBtn}
                    </button>
                    <a href={WA} className="btn btn-primary">
                      WhatsApp
                    </a>
                  </div>
                </div>
              ) : resolving ? (
                <div
                  className="grid aspect-video w-full animate-pulse place-items-center rounded-[20px]"
                  style={{ background: "var(--surface)" }}
                  aria-label="loading"
                />
              ) : !videoId ? (
                <div
                  className="rounded-[20px] border p-8 text-center"
                  style={{ borderColor: "var(--kt-line)" }}
                >
                  <p className="font-bold" style={{ fontFamily: "var(--font-display)" }}>
                    {resolveFailed ? w.resolveFailT : w.noVideoT}
                  </p>
                  <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
                    {resolveFailed ? w.resolveFailD : w.noVideoD}
                  </p>
                  {resolveFailed && (
                    <div className="mt-5 flex flex-wrap justify-center gap-3">
                      <button
                        type="button"
                        onClick={() => setRefreshKey((k) => k + 1)}
                        className="btn btn-secondary"
                      >
                        {w.retryBtn}
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <ProtectedVideoPlayer
                  key={`${videoId}:${playKey}`}
                  videoId={videoId}
                  onProgress={onProgress}
                  onSeeked={onSeeked}
                  onDuration={onDuration}
                  onEnded={onEnded}
                  onDenied={onPlayDenied}
                  onSessionDead={onSessionDead}
                />
              )}
            </div>

            {unlocked && (
              <p className="mt-3 inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-[13px] font-bold" style={{
                background: left > 0 ? "var(--teal-soft)" : "var(--surface)",
                color: left > 0 ? "var(--kt-deep)" : "var(--muted)",
                fontFamily: "var(--font-display)",
              }}>
                {w.remaining.replace("{n}", String(left))}
              </p>
            )}

            <LessonExams slug={slug} idx={idx} />
            {links.length > 0 && (
              <div className="mt-6">
                <h2 className="font-bold" style={{ fontFamily: "var(--font-display)" }}>
                  {w.resourcesT}
                </h2>
                <div className="mt-3 flex flex-wrap gap-3">
                  {links.map((r) => {
                    const external = /^(https?:|data:|blob:)/.test(r.href);
                    return (
                      <a
                        key={r.label}
                        href={r.href}
                        {...(external ? { target: "_blank", rel: "noreferrer" } : {})}
                        className="btn btn-secondary"
                        style={{ minHeight: 44 }}
                      >
                        {r.label} →
                      </a>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

        {/* CURRICULUM — subjects and their progress */}
        <aside className="lg:sticky lg:top-6">
          <CourseOutline
            modules={course.modules}
            sections={course.sections}
            videos={videos}
            labels={{
              lessonsT: w.lessonsT,
              progressT: w.progressT,
              min: w.min,
              assignT: w.assignL,
              examT: w.examL,
              lockedT: w.rowLockedT,
              doneT: w.rowDoneT,
              currentT: w.rowCurrentT,
              subjectListT: w.subjectListT,
            }}
            currentIndex={idx}
            stateOf={stateOf}
            onOpen={go}
          />
        </aside>
      </div>
    </main>
  );
}
