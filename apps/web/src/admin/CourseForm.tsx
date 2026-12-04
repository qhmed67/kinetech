import { useEffect, useRef, useState } from "react";
import {
  IconBook,
  IconChevronUp,
  IconClock,
  IconPlus,
  IconVideo,
} from "@tabler/icons-react";
import {
  courseExists,
  getLastStoreError,
  getRawCourse,
  pushCourseNow,
  saveCourse,
  useContent,
  verifyCloudState,
  type StoreCourse,
} from "../store";
import { useLang } from "../components/lang";
import { Area, ChipInput, Field, RowActions, Section, Text } from "./ui";
import { ExamBuilder } from "./ExamBuilder";
import { VideoStreamFields } from "./VideoStreamFields";
import { extractDriveId, isUsableImageUrl, toDirectImageUrl } from "@kinetech/core";
import { extractYoutubeId, isDriveSource } from "../lib/videoGuard";
import { apiFetch } from "../lib/http";

function blank(): StoreCourse {
  const lt = { en: "", ar: "" };
  return {
    slug: "",
    cat: "tech",
    bac: false,
    cta: { en: "Buy Now", ar: "اشتري الآن" },
    name: { ...lt },
    designation: { en: "Our course", ar: "كورسنا" },
    quote: { ...lt },
    duration: { ...lt },
    lessons: { ...lt },
    schedule: { ...lt },
    level: { en: "Beginner", ar: "مبتدئ" },
    seats: { en: "Available", ar: "متاحة" },
    seatsN: 6,
    price: null,
    photoCard: "",
    photoDetail: "",
    instructor: { name: { ...lt }, spec: { ...lt }, bio: { ...lt } },
    outcomes: { en: [], ar: [] },
    modules: { en: [{ t: "", d: "" }], ar: [{ t: "", d: "" }] },
    sections: { en: [""], ar: [""] },
    videos: [{ src: "", mins: 10, assign: "", exam: "" }],
  };
}

const slugify = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

/** Plain absolute-URL text field. No uploads, no local files, no data-URIs:
    every media asset lives at a production URL (Drive direct link, CDN). */
function LinkField({
  label,
  opt,
  value,
  hint,
  onChange,
}: {
  label: string;
  opt?: string;
  value: string;
  hint?: string;
  onChange: (v: string) => void;
}) {
  return (
    <Field label={label} opt={opt}>
      <div className="grid gap-2">
        <Text value={value} dir="ltr" placeholder="https://…" onChange={(e) => onChange(e.target.value)} />
        {hint && <p className="adm-hint">{hint}</p>}
      </div>
    </Field>
  );
}

/** Video URL field: accepts YouTube or Google Drive share links, with a
    live source badge so the admin sees what the student player will do. */
function VideoLinkField({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const { lang, t } = useLang();
  const v = value.trim();
  const isYt = v !== "" && extractYoutubeId(v) !== null;
  const isDrive = !isYt && v !== "" && extractDriveId(v) !== null;
  const unknown = v !== "" && !isYt && !isDrive;
  return (
    <Field label={label}>
      <div className="grid gap-2">
        <Text value={value} dir="ltr" placeholder="https://drive.google.com/file/d/…" onChange={(e) => onChange(e.target.value)} />
        {(isYt || isDrive) && (
          <p className="text-xs font-bold" style={{ color: "var(--accent)" }}>
            {isYt ? "YouTube ✓" : "Google Drive ✓"}
          </p>
        )}
        {unknown && (
          <p className="text-xs font-bold" role="alert" style={{ color: "var(--adm-err)" }}>
            {lang === "ar"
              ? "رابط مش معروف — المشغّل ممكن ميشغلوش. الصق رابط YouTube أو Drive."
              : "Unrecognized link — the player may not play it. Paste a YouTube or Drive link."}
          </p>
        )}
        {hint && <p className="adm-hint">{hint}</p>}
        <p className="adm-hint">{t.admin.vidDriveHint}</p>
      </div>
    </Field>
  );
}
/** Image URL field with Google Drive auto-convert + live preview.
    Paste any Drive share link — it normalizes to a direct viewable URL. */
function ImageUrlField({
  label,
  value,
  hint,
  onChange,
}: {
  label: string;
  value: string;
  hint?: string;
  onChange: (v: string) => void;
}) {
  const { lang } = useLang();
  const direct = toDirectImageUrl(value);
  const ok = !value.trim() || isUsableImageUrl(direct);
  const preview = ok ? direct : "";
  return (
    <Field label={label}>
      <div className="grid gap-2">
        <Text
          value={value}
          dir="ltr"
          placeholder="https://drive.google.com/file/d/…"
          onChange={(e) => onChange(e.target.value)}
        />
        {hint && <p className="adm-hint">{hint}</p>}
        {value.trim() !== "" && !ok && (
          <p className="adm-hint" role="alert" style={{ color: "var(--adm-err)" }}>
            {lang === "ar" ? "رابط غير صالح — الصق رابط Drive أو رابط https مباشر." : "Invalid link — paste a Drive share link or a direct https URL."}
          </p>
        )}
        {preview !== "" && (
          <img
            src={preview}
            alt=""
            loading="lazy"
            style={{ height: 112, borderRadius: 12, objectFit: "cover" }}
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).style.display = "none";
            }}
          />
        )}
      </div>
    </Field>
  );
}

type TrackOpt = "bac" | "tech" | "other";

export function CourseForm({ slug }: { slug?: string }) {
  const { lang, t } = useLang();
  const a = t.admin;
  const isNew = !slug;
  const [course, setCourse] = useState<StoreCourse>(() => getRawCourse(slug ?? "") ?? blank());
  const lt: "en" | "ar" = lang === "ar" ? "ar" : "en";
  const [err, setErr] = useState("");
  const [saved, setSaved] = useState(false);
  const [cloud, setCloud] = useState<"idle" | "syncing" | "ok" | "fail">("idle");
  const [cloudErr, setCloudErr] = useState("");
  // Students covered by new-lesson notices (sessions widget) for this save.
  const [notified, setNotified] = useState<{ covered: number; total: number } | null>(null);
  // New-video titles this push detected (novel srcs). Null = not measured.
  const [freshCount, setFreshCount] = useState<number | null>(null);
  const setNoticeErr = (_v: string) => {};
  const [saveTick, setSaveTick] = useState(0);
  // Dirty = admin typed something not yet saved. While pristine, the form
  // follows store updates (hydrates, other tabs) instead of showing stale
  // rows — the stale-editor overwrite that ate adds/deletes.
  const dirtyRef = useRef(false);
  const storeVersion = useContent();
  // Duration auto-detect: per-lesson "measuring…" flags + session memory of
  // already-probed links (paste → debounce → measure → fill minutes).
  const [detecting, setDetecting] = useState<Record<number, boolean>>({});
  // Probe failed (network blocked / Drive download off / scan page): the old
  // value stays — the admin sees WHY instead of a silent "10 min".
  const [detectFail, setDetectFail] = useState<Record<number, boolean>>({});
  // Why it failed: "refused" = Drive denied the file itself (restricted
  // sharing, not anyone-with-link) — different fix than a blind file.
  const [detectWhy, setDetectWhy] = useState<Record<number, "refused">>({});
  const probedRef = useRef<Set<string>>(new Set());
  // Accordion: one open part at a time (long curricula stay scannable).
  const [openMod, setOpenMod] = useState<number | null>(0);

  // form follows the page language (global toggle in the admin header)
  useEffect(() => {
    setSaved(false);
    setCloud("idle");
  }, [lang]);

  // New course opened (or slug changed): load it fresh, clear edit state,
  // then fill video links from the admin-only RPC (video_sources is
  // RLS-locked; the store never carries playable URLs anymore).
  useEffect(() => {
    setCourse(getRawCourse(slug ?? "") ?? blank());
    setErr("");
    setSaved(false);
    setCloud("idle");
    setCloudErr("");
    setDetecting({});
    setDetectFail({});
    setDetectWhy({});
    setNotified(null);
    setNoticeErr("");
    setFreshCount(null);
    setOpenMod(0);
    probedRef.current.clear();
    failCounts.current = {};
    dirtyRef.current = false;
    const s = slug ?? "";
    if (s !== "") {
      void import("../lib/db/client")
        .then((m) => m.supabase())
        .then((sb) => (sb ? sb.rpc("admin_video_sources", { p_slug: s }) : null))
        .then((r) => {
          if (!r || r.error || s !== slug) return;
          const rows = ((r.data ?? []) as unknown as Array<{ video_id: string; sort_order: number; src_url: string }>);
          if (rows.length === 0) return;
          const byOrder = new Map(rows.map((x) => [x.sort_order, x.src_url]));
          setCourse((cur) => {
            // Late response must NEVER clobber admin typing: the form wins
            // over a stale fetch (this race ate freshly pasted links and the
            // save then pushed the old ones — "0 new", nothing added).
            if (cur.slug !== s || dirtyRef.current) return cur;
            const n = Math.max(cur.videos.length, ...[...byOrder.keys()], -1) + 1;
            const videos = Array.from({ length: n }, (_, i) => ({
              ...(cur.videos[i] ?? { src: "", mins: 10, assign: "", exam: "" }),
              src: byOrder.get(i) ?? cur.videos[i]?.src ?? "",
            }));
            return { ...cur, videos };
          });
        })
        .catch(() => {
          /* links stay blank for typing; save fills them */
        });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  // Optional: explicit stream ids (additive migration 20261122). Best-effort
  // — on a database where it is not applied this RPC is missing, the call
  // errors, and the fields simply stay blank (the server derives the Drive id
  // from the stored link at play time).
  useEffect(() => {
    const s = slug ?? "";
    if (s === "") return;
    void import("../lib/db/client")
      .then((m) => m.supabase())
      .then((sb) => (sb ? sb.rpc("admin_video_streams", { p_slug: s }) : null))
      .then((r) => {
        if (!r || r.error || s !== slug) return;
        const rows = (r.data ?? []) as unknown as Array<{
          sort_order: number;
          drive_file_id: string | null;
          youtube_video_id: string | null;
        }>;
        if (rows.length === 0) return;
        const byOrder = new Map(rows.map((x) => [x.sort_order, x]));
        setCourse((cur) => {
          if (cur.slug !== s || dirtyRef.current) return cur;
          const videos = cur.videos.map((v, i) => {
            const row = byOrder.get(i);
            return row
              ? { ...v, driveId: row.drive_file_id ?? "", youtubeId: row.youtube_video_id ?? "" }
              : v;
          });
          return { ...cur, videos };
        });
      })
      .catch(() => {
        /* pre-migration DB — derived at play time instead */
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  // Pristine follow: store changed under us (hydrate, another tab) and we
  // have no unsaved edits — reload instead of showing stale rows. Video
  // links always win from the current form (the store never carries them),
  // everything else follows server truth.
  useEffect(() => {
    if (dirtyRef.current || !slug) return;
    const fresh = getRawCourse(slug);
    if (!fresh) return;
    const strip = (c: StoreCourse) => ({ ...c, videos: c.videos.map((v) => ({ ...v, src: "" })) });
    if (JSON.stringify(strip(course)) === JSON.stringify(strip(fresh))) return;
    const n = Math.max(fresh.videos.length, course.videos.length);
    const videos = Array.from({ length: n }, (_, i) => ({
      ...(fresh.videos[i] ?? course.videos[i] ?? { src: "", mins: 10, assign: "", exam: "" }),
      src: course.videos[i]?.src ?? fresh.videos[i]?.src ?? "",
    }));
    setCourse({ ...fresh, videos });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeVersion, slug, course]);

  const set = (patch: Partial<StoreCourse>) => {
    setCourse((c) => ({ ...c, ...patch }));
    setSaved(false);
    setCloud("idle");
    setNotified(null);
    setNoticeErr("");
    setFreshCount(null);
    dirtyRef.current = true;
  };
  const setL = (key: "name" | "quote" | "duration" | "lessons" | "schedule" | "designation" | "cta" | "level" | "seats", v: string) =>
    set({ [key]: { ...course[key], [lt]: v } } as Partial<StoreCourse>);

  const track: TrackOpt = course.bac ? "bac" : course.cat === "other" ? "other" : "tech";
  const setTrack = (tr: TrackOpt) => {
    if (tr === "bac") set({ bac: true });
    else set({ bac: false, cat: tr });
  };

  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= course.modules.en.length) return;
    const swap = <T,>(arr: T[]): T[] => {
      const n = [...arr];
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    };
    const sec = (which: "en" | "ar") => course.sections?.[which] ?? [];
    set({
      modules: { en: swap(course.modules.en), ar: swap(course.modules.ar) },
      sections: { en: swap(sec("en")), ar: swap(sec("ar")) },
      videos: swap(course.videos),
    });
  };
  const delMod = (i: number) => {
    const drop = (arr: string[]) => arr.filter((_, k) => k !== i);
    set({
      modules: {
        en: course.modules.en.filter((_, k) => k !== i),
        ar: course.modules.ar.filter((_, k) => k !== i),
      },
      sections: {
        en: drop(course.sections?.en ?? []),
        ar: drop(course.sections?.ar ?? []),
      },
      videos: course.videos.filter((_, k) => k !== i),
    });
  };
  const addMod = () =>
    set({
      modules: {
        en: [...course.modules.en, { t: "", d: "" }],
        ar: [...course.modules.ar, { t: "", d: "" }],
      },
      sections: {
        en: [...(course.sections?.en ?? []), ""],
        ar: [...(course.sections?.ar ?? []), ""],
      },
      videos: [...course.videos, { src: "", mins: 10, assign: "", exam: "" }],
    });
  const setMod = (i: number, k: "t" | "d", v: string) => {
    const next = [...course.modules[lt]];
    next[i] = { ...next[i], [k]: v };
    set({ modules: { ...course.modules, [lt]: next } });
  };
  const setSec = (i: number, v: string) => {
    const cur = [...(course.sections?.[lt] ?? [])];
    while (cur.length <= i) cur.push("");
    cur[i] = v;
    set({ sections: { en: course.sections?.en ?? [], ar: course.sections?.ar ?? [], [lt]: cur } });
  };
  const setVid = (i: number, patch: Partial<StoreCourse["videos"][number]>) => {
    const vids = [...course.videos];
    vids[i] = { ...vids[i], ...patch };
    set({ videos: vids });
  };

  // Viewer-only Drive files expose no duration headers to browsers: the
  // server reads Google's Drive API metadata with a private key instead.
  // Returns seconds, "refused" (Drive denied the file — sharing/key issue),
  // or null (unreachable/unknown).
  const probeDriveMinutesServer = async (src: string): Promise<number | "refused" | null> => {
    try {
      const id = extractDriveId(src.trim());
      if (!id) return null;
      const { supabase } = await import("../lib/db/client");
      const sb = supabase();
      const { data } = sb ? await sb.auth.getSession() : { data: { session: null } };
      const token = data.session?.access_token;
      if (!token) return null;
      const r = await Promise.race([
        apiFetch("/api/drive-minutes", {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
          body: JSON.stringify({ fileId: id }),
        }),
        new Promise<null>((res) => window.setTimeout(() => res(null), 15000)),
      ]);
      if (!r) return null;
      const body = (await (r as Response).json().catch(() => null)) as {
        ok?: boolean; minutes?: number; code?: string;
      } | null;
      if (!body || body.ok !== true) {
        // UPSTREAM/FORBIDDEN = Drive refused the file itself (restricted
        // sharing or key problem) — distinct from "no duration found".
        return body?.code === "UPSTREAM" || body?.code === "FORBIDDEN" ? "refused" : null;
      }
      if (typeof body.minutes !== "number" || body.minutes <= 0) return null;
      return body.minutes * 60;
    } catch {
      return null;
    }
  };

  // Measure one lesson's real length and fill its minutes. Applies only if
  // the link is unchanged since the probe started (slow probes vs typing).
  // Success marks the link measured; failure counts up and shows only after
  // 3 misses — transients retry on the next edit cycle instead of sticking.
  const failCounts = useRef<Record<string, number>>({});
  const detectMins = async (i: number, src: string) => {
    const s = (src || "").trim();
    if (!s || typeof window === "undefined") return;
    setDetecting((d) => ({ ...d, [i]: true }));
    setDetectFail((d) => ({ ...d, [i]: false }));
    setDetectWhy((d) => {
      const n: Record<number, "refused"> = {};
      for (const [k, v] of Object.entries(d)) {
        if (Number(k) !== i) n[Number(k)] = v;
      }
      return n;
    });
    try {
      const { probeVideoDurationSecs } = await import("../lib/videoGuard");
      // Drive first tries the server (works viewer-only); direct metadata
      // preload only works when download is allowed — tried as fallback.
      let secs: number | "refused" | null = null;
      if (isDriveSource(s)) secs = await probeDriveMinutesServer(s);
      if (secs == null) secs = await probeVideoDurationSecs(s);
      if (typeof secs === "number" && secs > 0) {
        const mins = Math.max(1, Math.ceil(secs / 60));
        setCourse((c) => {
          if ((c.videos[i]?.src || "").trim() !== s) return c;
          const vids = [...c.videos];
          vids[i] = { ...vids[i], mins };
          return { ...c, videos: vids };
        });
        probedRef.current.add(s);
        delete failCounts.current[s];
        dirtyRef.current = true;
        setSaved(false);
        setCloud("idle");
      } else {
        failCounts.current[s] = (failCounts.current[s] ?? 0) + 1;
        if (failCounts.current[s] >= 3) {
          setDetectFail((d) => ({ ...d, [i]: true }));
          if (secs === "refused") setDetectWhy((d) => ({ ...d, [i]: "refused" }));
        }
      }
    } catch {
      /* keep the previous value */
      failCounts.current[s] = (failCounts.current[s] ?? 0) + 1;
      if (failCounts.current[s] >= 3) setDetectFail((d) => ({ ...d, [i]: true }));
    } finally {
      setDetecting((d) => ({ ...d, [i]: false }));
    }
  };

  // Paste → wait for typing to settle → measure every unmeasured link.
  // Failed links retry on later cycles (up to 3 misses), successes stick.
  useEffect(() => {
    const t = window.setTimeout(() => {
      course.videos.forEach((v, i) => {
        const s = (v.src || "").trim();
        if (s && !probedRef.current.has(s) && (failCounts.current[s] ?? 0) < 3) {
          void detectMins(i, s);
        }
      });
    }, 900);
    return () => window.clearTimeout(t);
  });

  const detectAll = () => {
    probedRef.current.clear();
    failCounts.current = {};
    course.videos.forEach((v, i) => {
      const s = (v.src || "").trim();
      if (s) void detectMins(i, s);
    });
  };

  // Lessons-widget notices for brand-new videos: the DB trigger already
  // made them — verify and fill only the gaps (missing trigger/partial).
  const confirmNotices = async (
    slugVal: string,
    fresh: Array<{ titleEn: string; titleAr: string }>,
    sinceIso: string,
  ) => {
    if (fresh.length === 0) {
      setNotified(null);
      setNoticeErr("");
      return;
    }
    try {
      const { ensureLessonNotices } = await import("../lib/db/adminUsers");
      setNotified(await ensureLessonNotices(slugVal, fresh, sinceIso));
      setNoticeErr("");
    } catch (e) {
      // Save is green; the notice step is not — say why (often: nobody
      // enrolled yet, or the admin session lapsed mid-save).
      setNotified(null);
      setNoticeErr(e instanceof Error ? e.message : String(e));
    }
  };

  const save = async () => {
    const name = course.name.en.trim() || course.name.ar.trim();
    if (!name) {
      setErr(a.required);
      return;
    }
    let s = isNew || !course.slug
      ? slugify(course.name.en) || slugify(course.name.ar) || `course-${Date.now()}`
      : course.slug.trim();
    if ((isNew || s !== slug) && courseExists(s)) {
      let n = 2;
      while (courseExists(`${s}-${n}`)) n += 1;
      s = `${s}-${n}`;
    }
    // Normalize Drive share links to direct URLs; drop any legacy data-URI.
    const photo = toDirectImageUrl(course.photoCard);
    const detailRaw = toDirectImageUrl(course.photoDetail);
    const photoDetail = detailRaw || photo;
    // Deterministic measure moment: fill every unmeasured link BEFORE the
    // snapshot is built, so Save stores real durations instead of hoping a
    // background probe won the race. Bounded (~8s, parallel); failures keep
    // going through paste-retry + Detect-all + student heal.
    const meas = new Map<number, number>();
    const pendIdx: number[] = [];
    course.videos.forEach((v, i) => {
      const s = (v.src || "").trim();
      if (s !== "" && !probedRef.current.has(s)) pendIdx.push(i);
    });
    if (pendIdx.length > 0) {
      try {
        const { probeVideoDurationSecs } = await import("../lib/videoGuard");
        const found = await Promise.all(pendIdx.map(async (i) => {
          const s = (course.videos[i].src || "").trim();
          try {
            const secs = await Promise.race([
              probeVideoDurationSecs(s, 8000, 1),
              new Promise<null>((res) => window.setTimeout(() => res(null), 8500)),
            ]);
            if (typeof secs === "number" && secs > 0) {
              return { i, s, mins: Math.max(1, Math.ceil(secs / 60)) };
            }
          } catch {
            /* background retry covers */
          }
          return { i, s, mins: null as number | null };
        }));
        for (const r of found) {
          if (r.mins !== null) {
            meas.set(r.i, r.mins);
            probedRef.current.add(r.s);
            delete failCounts.current[r.s];
          }
        }
      } catch {
        /* background retry covers */
      }
    }
    // Prune fully-blank lesson rows (no video, no titles, no section):
    // they would otherwise persist as empty months/parts forever.
    const keep = course.videos.map((_, i) => {
      const v = course.videos[i];
      const hasVideo = (v.src || "").trim() !== "" || (v.assign || "").trim() !== "" || (v.exam || "").trim() !== "";
      const t = (arr: Array<{ t: string; d: string }>) =>
        ((arr[i]?.t || "").trim() !== "" || (arr[i]?.d || "").trim());
      const hasText = t(course.modules.en) || t(course.modules.ar);
      const hasSec = ((course.sections.en[i] || "").trim() !== "" || (course.sections.ar[i] || "").trim() !== "");
      return hasVideo || hasText || hasSec;
    });
    const dropIdx = (arr: string[]) => arr.filter((_, i) => keep[i]);
    const dropMod = (arr: Array<{ t: string; d: string }>) => arr.filter((_, i) => keep[i]);
    const pruned: StoreCourse = {
      ...course,
      slug: s,
      photoCard: photo,
      photoDetail,
      modules: { en: dropMod(course.modules.en), ar: dropMod(course.modules.ar) },
      sections: { en: dropIdx(course.sections.en), ar: dropIdx(course.sections.ar) },
      // Measured-at-save durations win over whatever the field held.
      videos: course.videos
        .map((v, i) => ({ v, i }))
        .filter(({ i }) => keep[i])
        .map(({ v, i }) => (meas.has(i) ? { ...v, mins: meas.get(i) as number } : v)),
    };
    // Zero is allowed: an emptied course deletes every remote lesson (the
    // student sees "no lessons yet", never a white page or a blank row).
    setCourse(pruned);
    // Local first (skip the fire-and-forget push — the awaited push below
    // replaces it, so two concurrent pushes can never duplicate modules).
    const ok = saveCourse(pruned, true);
    if (!ok) {
      const detail = getLastStoreError();
      setErr(detail ? `${a.storageFull} (${detail})` : a.storageFull);
      return;
    }
    setErr("");
    setSaved(true);
    if (isNew) window.location.hash = `#/admin/courses/${s}`;
    // Awaited cloud push: the UI says plainly whether the save reached the
    // DB — including the exact database reason on failure. On success the
    // exam builders remount (video ids now resolvable).
    setCloud("syncing");
    setCloudErr("");
    setNotified(null);
    setFreshCount(null);
    // Margin before the push: trigger rows carry server time, which may run
    // seconds ahead of this device — the check must not miss them.
    const pushStart = new Date(Date.now() - 60_000).toISOString();
    const res = await pushCourseNow(pruned);
    setCloud(res.ok ? "ok" : "fail");
    if (res.ok) {
      dirtyRef.current = false;
      setSaveTick((k) => k + 1);
      setFreshCount(res.fresh.length);
      void confirmNotices(s, res.fresh, pushStart);
      // Close the loop: re-read the DB and let the pristine-follow reload
      // the form from server truth (a "synced" lie can't survive this).
      verifyCloudState();
    } else {
      setCloudErr(res.error ?? "");
    }
  };

  // Retry the cloud push with the CURRENT form state (slug normalized).
  const retryPush = async () => {
    const s = (isNew || !course.slug ? slug ?? "" : course.slug).trim() || course.slug.trim();
    setCloud("syncing");
    setCloudErr("");
    setNotified(null);
    setFreshCount(null);
    const pushStart = new Date(Date.now() - 60_000).toISOString();
    const res = await pushCourseNow({ ...course, slug: s });
    setCloud(res.ok ? "ok" : "fail");
    if (res.ok) {
      dirtyRef.current = false;
      setSaveTick((k) => k + 1);
      setFreshCount(res.fresh.length);
      void confirmNotices(s, res.fresh, pushStart);
      verifyCloudState();
    } else {
      setCloudErr(res.error ?? "");
    }
  };

  const statusText = !saved
    ? ""
    : cloud === "syncing"
      ? `${a.saved} …`
      : cloud === "ok"
        ? a.savedCloud
          + (freshCount !== null ? ` · ${a.newN.replace("{n}", String(freshCount))}` : "")
          + (notified !== null
            ? notified.total === 0
              ? ` · ${a.noEnrolled}`
              : ` · ${a.notifiedNE.replace("{c}", String(notified.covered)).replace("{t}", String(notified.total))}`
            : "")
        : cloud === "fail"
          ? a.savedLocalOnly
          : a.saved;

  // Save failures must name their cause where the status sits, not only at
  // the top of a page that scrolls away from the sticky bar.

  return (
    <div>
      <p className="adm-crumb">{a.dashT} / {a.coursesT}</p>
      <div className="adm-top">
        <h1>{isNew ? a.addCourse : course.name[lt] || course.slug}</h1>
        <div className="adm-acts">
          <a href="#/admin/courses" className="adm-btn tx">
            {a.back}
          </a>
          <button type="button" onClick={save} className="adm-btn">
            {a.save}
          </button>
        </div>
      </div>
      {err && (
        <p role="alert" className="adm-notice bad" style={{ marginBottom: 14 }}>{err}</p>
      )}

      <div className="adm-cols">
        <div className="min-w-0">
          <Section title={a.secBasic}>
            <div className="adm-full">
              <Field label={a.fName}>
                <Text
                  value={course.name[lt]}
                  dir={lt === "ar" ? "rtl" : "ltr"}
                  placeholder={lt === "ar" ? "مثال: دورة الـ Microcontroller من الصفر" : "e.g. Microcontroller from scratch"}
                  aria-invalid={err !== null || undefined}
                  onChange={(e) => setL("name", e.target.value)}
                />
              </Field>
            </div>
            <Field label={a.fDur} opt={lt === "ar" ? "بالأسابيع" : "in weeks"}>
              <Text
                type="number"
                min={1}
                dir="ltr"
                value={parseInt(course.duration.en, 10) || ""}
                placeholder="6"
                onChange={(e) => {
                  const n = Math.max(1, parseInt(e.target.value, 10) || 0);
                  if (!n) {
                    set({ duration: { en: "", ar: "" } });
                    return;
                  }
                  set({
                    duration: {
                      en: n === 1 ? "1 week" : `${n} weeks`,
                      ar: n === 1 ? "أسبوع" : n === 2 ? "أسبوعين" : `${n} أسابيع`,
                    },
                  });
                }}
              />
            </Field>
            <Field label={a.fSched}>
              <Text
                type="date"
                min={new Date().toISOString().slice(0, 10)}
                value={/^\d{4}-\d{2}-\d{2}$/.test(course.schedule[lt].trim()) ? course.schedule[lt].trim() : ""}
                dir="ltr"
                onChange={(e) => setL("schedule", e.target.value)}
              />
            </Field>
            <div className="adm-full">
              <Field label={a.fLessons}>
                <Text value={course.lessons[lt]} dir={lt === "ar" ? "rtl" : "ltr"} onChange={(e) => setL("lessons", e.target.value)} />
              </Field>
            </div>
            <div className="adm-full">
              <Field label={a.fQuote}>
                <Area
                  value={course.quote[lt]}
                  dir={lt === "ar" ? "rtl" : "ltr"}
                  placeholder={lt === "ar" ? "جملتين عن اللي هيتعلمه الطالب" : "Two lines on what the student learns"}
                  onChange={(e) => setL("quote", e.target.value)}
                />
              </Field>
            </div>
            <div className="adm-full">
              <Field label={a.fPrice}>
                <Text
                  value={course.price?.[lt] ?? ""}
                  dir={lt === "ar" ? "rtl" : "ltr"}
                  placeholder={a.fPricePh}
                  onChange={(e) => {
                    const v = e.target.value;
                    const cur = course.price ?? { en: "", ar: "" };
                    const next = { ...cur, [lt]: v };
                    set({ price: next.en.trim() || next.ar.trim() ? next : null });
                  }}
                />
              </Field>
            </div>
            <Field label={a.fDesig}>
              <Text
                value={course.designation[lt]}
                dir={lt === "ar" ? "rtl" : "ltr"}
                placeholder={lt === "ar" ? "مثال: برمجة المتحكمات" : "e.g. Microcontroller programming"}
                onChange={(e) => setL("designation", e.target.value)}
              />
            </Field>
            <div>
              <span className="adm-lb">{a.fLevel}</span>
              <Text value={course.level[lt]} dir={lt === "ar" ? "rtl" : "ltr"} onChange={(e) => setL("level", e.target.value)} />
            </div>
            <div>
              <span className="adm-lb">{a.fSeats}</span>
              <div className="grid grid-cols-[minmax(0,1fr)_120px] gap-2">
                <Text value={course.seats[lt]} dir={lt === "ar" ? "rtl" : "ltr"} onChange={(e) => setL("seats", e.target.value)} />
                <Text
                  type="number"
                  min={0}
                  dir="ltr"
                  aria-label={a.fSeatsN}
                  value={course.seatsN}
                  onChange={(e) => set({ seatsN: Math.max(0, parseInt(e.target.value, 10) || 0) })}
                />
              </div>
            </div>
            <Field label={a.fCta}>
              <Text value={course.cta[lt]} dir={lt === "ar" ? "rtl" : "ltr"} onChange={(e) => setL("cta", e.target.value)} />
            </Field>
            <div className="adm-full">
              <span className="adm-lb">{a.fTrack}</span>
              <div className="adm-seg" role="group" aria-label={a.fTrack}>
                {(["bac", "tech", "other"] as const).map((o) => (
                  <button key={o} type="button" onClick={() => setTrack(o)} aria-pressed={track === o} className="adm-chip">
                    {o === "bac" ? a.trackBac : o === "tech" ? a.trackTech : a.trackOther}
                  </button>
                ))}
              </div>
            </div>
          </Section>

        </div>
      </div>
      <Section title={a.secMedia}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={a.fInsName}>
            <Text value={course.instructor.name[lt]} dir={lt === "ar" ? "rtl" : "ltr"} onChange={(e) => set({ instructor: { ...course.instructor, name: { ...course.instructor.name, [lt]: e.target.value } } })} />
          </Field>
          <Field label={a.fInsSpec}>
            <Text value={course.instructor.spec[lt]} dir={lt === "ar" ? "rtl" : "ltr"} onChange={(e) => set({ instructor: { ...course.instructor, spec: { ...course.instructor.spec, [lt]: e.target.value } } })} />
          </Field>
        </div>
        <ImageUrlField label={a.fPhotoCard} value={course.photoCard} onChange={(v) => set({ photoCard: v })} />
        <ImageUrlField label={a.fPhotoDetail} value={course.photoDetail} onChange={(v) => set({ photoDetail: v })} />
      </Section>

      <Section title={a.secCurr}>
        {course.modules[lt].map((m, i) => {
          const open = openMod === i;
          const other = lt === "ar" ? "en" : "ar";
          // Cross-language fallback for header labels (titles typed in one
          // language show in both UI languages).
          const sec = ((course.sections?.[lt]?.[i] ?? "").trim()
            || (course.sections?.[other]?.[i] ?? "").trim());
          const title = ((m.t || "").trim()
            || (course.modules[other][i]?.t || "").trim());
          const vsrc = (course.videos[i]?.src ?? "").trim();
          const badge = vsrc === ""
            ? (lt === "ar" ? " · بلا فيديو" : " · no video")
            : extractYoutubeId(vsrc) !== null
              ? " · YouTube"
              : extractDriveId(vsrc) !== null
                ? " · Drive"
                : "";
          return (
          <div key={i} className="rounded-2xl border p-4" style={{ borderColor: "var(--kt-line)", background: "var(--surface)" }}>
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setOpenMod(open ? null : i)}
                aria-expanded={open}
                className="flex min-w-0 flex-1 items-center gap-2 text-start"
              >
                <strong className="flex-none" style={{ fontFamily: "var(--font-display)" }}>#{i + 1}</strong>
                <span className="min-w-0 flex-1 truncate text-sm" style={{ color: "var(--muted)" }}>
                  {[sec, title].filter(Boolean).join(" · ")}{badge}
                </span>
                <span aria-hidden="true" className="flex-none text-sm" style={{ color: "var(--muted)" }}>
                  {open ? "▾" : "▸"}
                </span>
              </button>
              <RowActions
                onUp={() => move(i, -1)}
                onDown={() => move(i, 1)}
                onDel={() => delMod(i)}
                upFirst={i === 0}
                downLast={i === course.modules[lt].length - 1}
              />
            </div>
            {open && (
            <div className="mt-3 grid gap-3">
              <Field label={a.secLabel}>
                <Text
                  value={course.sections?.[lt]?.[i] ?? ""}
                  dir={lt === "ar" ? "rtl" : "ltr"}
                  placeholder={a.secPh}
                  onChange={(e) => setSec(i, e.target.value)}
                />
              </Field>
              <Field label={a.modT}>
                <Text value={m.t} dir={lt === "ar" ? "rtl" : "ltr"} onChange={(e) => setMod(i, "t", e.target.value)} />
              </Field>
              <Field label={a.modD}>
                <Area value={m.d} dir={lt === "ar" ? "rtl" : "ltr"} onChange={(e) => setMod(i, "d", e.target.value)} />
              </Field>
              <div className="grid gap-3 sm:grid-cols-[1fr_150px]">
                <VideoLinkField label={a.vidSrc} value={course.videos[i]?.src ?? ""} onChange={(v) => setVid(i, { src: v.trim() })} />
                <Field label={a.vidMins}>
                  <div className="grid gap-1">
                    {(!detecting[i] && detectFail[i]) ? (
                      // Auto-measure impossible here (viewer-only Drive files
                      // expose no duration headers) — manual fallback so the
                      // lesson is never stuck on a wrong number.
                      <Text
                        type="number"
                        dir="ltr"
                        min={1}
                        value={course.videos[i]?.mins ?? 10}
                        onChange={(e) => setVid(i, { mins: Math.max(1, parseInt(e.target.value, 10) || 0) || 10 })}
                      />
                    ) : (
                      <p dir="ltr" className="rounded-xl border bg-white px-4 py-2.5 text-[15px] font-bold" style={{ borderColor: "var(--border)" }}>
                        {detecting[i]
                          ? (lt === "ar" ? "بيقيس…" : "measuring…")
                          : `${course.videos[i]?.mins ?? 10} ${lt === "ar" ? "دقيقة (تلقائي)" : "min (auto)"}`}
                      </p>
                    )}
                    {!detecting[i] && detectFail[i] && (
                      <p className="text-xs font-bold" role="alert" style={{ color: "#B3261E" }}>
                        {detectWhy[i] === "refused"
                          ? (lt === "ar"
                            ? "درايف رفض الملف — المشاركة لازم تبقى Anyone with the link (التحميل يفضل مقفول عادي)."
                            : "Drive refused the file — sharing must be Anyone with the link (download may stay OFF).")
                          : (lt === "ar"
                            ? "تعذر القياس التلقائي (ملف مشاهدة فقط) — دخّل المدة يدويًا."
                            : "Auto-measure impossible (view-only file) — enter minutes manually.")}
                      </p>
                    )}
                  </div>
                </Field>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <LinkField label={a.vidAssign} value={course.videos[i]?.assign ?? ""} onChange={(v) => setVid(i, { assign: v.trim() })} />
                <LinkField label={a.vidExam} value={course.videos[i]?.exam ?? ""} onChange={(v) => setVid(i, { exam: v.trim() })} />
              </div>
              <VideoStreamFields
                src={course.videos[i]?.src ?? ""}
                youtubeId={course.videos[i]?.youtubeId ?? ""}
                onYoutubeId={(v) => setVid(i, { youtubeId: v })}
              />
              {!isNew && course.slug.trim() !== "" && (
                <div className="rounded-2xl border p-4" style={{ borderColor: "var(--kt-teal)", background: "#fff" }}>
                  <h4 className="font-bold" style={{ fontFamily: "var(--font-display)" }}>
                    {a.examBuilderT}
                  </h4>
                  <p className="mt-1 text-[13px]" style={{ color: "var(--muted)" }}>
                    {a.examBuilderD}
                  </p>
                  <div className="mt-3">
                    <ExamBuilder key={`${course.slug.trim()}:${i}:${saveTick}`} slug={course.slug.trim()} idx={i} />
                  </div>
                </div>
              )}
            </div>
            )}
          </div>
          );
        })}
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={addMod} className="btn btn-secondary self-start" style={{ minHeight: 40, padding: "8px 18px", fontSize: 14 }}>
            + {a.addMod}
          </button>
          <button type="button" onClick={detectAll} className="btn btn-secondary self-start" style={{ minHeight: 40, padding: "8px 18px", fontSize: 14 }}>
            {a.vidDetectAll}
          </button>
        </div>
      </Section>

      <Section title={a.outcomesT}>
        <ChipInput
          items={course.outcomes[lt]}
          onChange={(items) => set({ outcomes: { ...course.outcomes, [lt]: items } })}
        />
      </Section>

      <div className="grid gap-3">
        <div className="flex gap-3">
          <button type="button" onClick={save} className="btn btn-primary">
            {a.save}
          </button>
          {saved && statusText && (
            <p role="status" className="self-center text-sm font-bold" style={{ color: "var(--adm-err)" }}>{statusText}</p>
          )}
        </div>
        {saved && cloud === "fail" && (
          <div className="grid gap-2">
            {cloudErr && (
              <p role="alert" dir="ltr" className="rounded-xl border px-4 py-2.5 text-[13px] font-bold" style={{ borderColor: "#B3261E", color: "#B3261E", background: "#FDF0EF" }}>
                {cloudErr}
              </p>
            )}
            <button type="button" onClick={retryPush} className="btn btn-secondary self-start" style={{ minHeight: 40, padding: "8px 18px", fontSize: 14 }}>
              {lt === "ar" ? "إعادة المزامنة" : "Retry cloud sync"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
