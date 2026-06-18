"use client"

import useSWR from "swr"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useMemo, useEffect, useRef, useState, useCallback } from "react"
import { getChapter, getChaptersByCategory, type Chapter, proxyImage } from "@/lib/api"
import { saveHistory } from "@/lib/storage"
import { ErrorState } from "@/components/states"
import { CommentSection } from "@/components/comment-section"
import { ChevronLeft, ChevronRight, List, MessageCircle, X, Loader2 } from "lucide-react"

export function Reader({ id }: { id: number }) {
  const router = useRouter()

  // ── 1️⃣  Chapter awal ──────────────────────────────────────────────────────
  const {
    data: firstChapter,
    error,
    isLoading,
    mutate,
  } = useSWR(["chapter", id], () => getChapter(id), { revalidateOnFocus: false })

  const categoryId = firstChapter?.categoryId ?? 0

  // ── 2️⃣  Sibling chapters (untuk hitung prev/next & info chapter berikutnya) ─
  const { data: siblings } = useSWR(
    categoryId ? ["siblings", categoryId] : null,
    () => getChaptersByCategory(categoryId, 100),
    { revalidateOnFocus: false },
  )

  const sortedSiblings = useMemo(() => {
    if (!siblings) return null
    return [...siblings].sort(
      (a, b) => (Number.parseFloat(a.chapterNumber) || 0) - (Number.parseFloat(b.chapterNumber) || 0),
    )
  }, [siblings])

  // ── 3️⃣  Chapter-chapter yang sudah dimuat & ditampilkan (continuous reading) ─
  // Index 0 selalu chapter `id` awal. Chapter selanjutnya di-append saat user
  // menekan tombol "Lanjut ke Chapter X" — bukan otomatis.
  const [loadedChapters, setLoadedChapters] = useState<Chapter[]>([])
  const [appendingAfterId, setAppendingAfterId] = useState<number | null>(null)
  const [appendError, setAppendError] = useState<string | null>(null)

  // Reset stack saat `id` prop berubah (misal user pakai tombol Prev / pilih chapter lain dari daftar)
  const initializedForId = useRef<number | null>(null)
  useEffect(() => {
    if (!firstChapter) return
    if (initializedForId.current === id) return
    initializedForId.current = id
    setLoadedChapters([firstChapter])
    setAppendError(null)
  }, [firstChapter, id])

  // ── Helper: cari sibling berikutnya dari sebuah chapter ──────────────────────
  const findNext = useCallback(
    (chapterId: number, chapterNumber: string): Chapter | null => {
      if (!sortedSiblings) return null
      const idx = sortedSiblings.findIndex((c) => c.id === chapterId)
      if (idx >= 0) return idx < sortedSiblings.length - 1 ? sortedSiblings[idx + 1] : null
      // fallback by chapter number kalau id tidak ketemu (edge case)
      const num = Number.parseFloat(chapterNumber) || 0
      const after = sortedSiblings.find((c) => (Number.parseFloat(c.chapterNumber) || 0) > num)
      return after ?? null
    },
    [sortedSiblings],
  )

  const findPrev = useCallback(
    (chapterId: number): Chapter | null => {
      if (!sortedSiblings) return null
      const idx = sortedSiblings.findIndex((c) => c.id === chapterId)
      return idx > 0 ? sortedSiblings[idx - 1] : null
    },
    [sortedSiblings],
  )

  // Chapter paling akhir yang sudah termuat di layar
  const lastLoaded = loadedChapters[loadedChapters.length - 1] ?? null
  const nextAfterLast = lastLoaded ? findNext(lastLoaded.id, lastLoaded.chapterNumber) : null

  // ── Append chapter berikutnya ke dalam scroll (tanpa reload/redirect) ───────
  const handleContinue = useCallback(
    async (target: Chapter) => {
      setAppendingAfterId(target.id) // dipakai sebagai key "sedang memuat setelah chapter X" — simpan id chapter SEBELUM target
      setAppendError(null)
      try {
        const full = await getChapter(target.id)
        setLoadedChapters((prev) => {
          if (prev.some((c) => c.id === full.id)) return prev
          return [...prev, full]
        })
        // Update URL & history TANPA remount/reset scroll
        window.history.pushState({ readerBack: true, chapterId: full.id }, "", `/baca/${full.id}`)
      } catch {
        setAppendError("Gagal memuat chapter berikutnya. Coba lagi.")
      } finally {
        setAppendingAfterId(null)
      }
    },
    [],
  )

  // ── Intercept tombol back HP → arahkan ke komik-detail ───────────────────
  useEffect(() => {
    if (!firstChapter) return
    window.history.pushState({ readerBack: true, chapterId: firstChapter.id }, "", `/baca/${firstChapter.id}`)
    const handlePopState = () => {
      router.replace(`/detail/${firstChapter.id}`)
    }
    window.addEventListener("popstate", handlePopState)
    return () => window.removeEventListener("popstate", handlePopState)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstChapter?.id, router])

  // ── 4️⃣  Chapter yang sedang "aktif" di viewport (untuk title strip & history) ─
  const [activeChapterId, setActiveChapterId] = useState<number | null>(null)
  const sectionRefs = useRef<Map<number, HTMLDivElement>>(new Map())

  useEffect(() => {
    if (loadedChapters.length === 0) return

    const observer = new IntersectionObserver(
      (entries) => {
        // Pilih entry paling atas yang masih terlihat sebagai "aktif"
        const visible = entries.filter((e) => e.isIntersecting)
        if (visible.length === 0) return
        visible.sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
        const topMost = visible[0]
        const chId = Number(topMost.target.getAttribute("data-chapter-id"))
        if (chId) setActiveChapterId(chId)
      },
      { rootMargin: "-40% 0px -55% 0px", threshold: 0 },
    )

    for (const el of sectionRefs.current.values()) observer.observe(el)
    return () => observer.disconnect()
  }, [loadedChapters])

  const activeChapter = loadedChapters.find((c) => c.id === activeChapterId) ?? loadedChapters[0] ?? null

  // Set default active = first chapter saat baru dimuat
  useEffect(() => {
    if (loadedChapters.length === 1) setActiveChapterId(loadedChapters[0].id)
  }, [loadedChapters])

  // ── Simpan history setiap kali chapter aktif berubah ──────────────────────
  useEffect(() => {
    if (!activeChapter) return
    saveHistory({
      seriesId: activeChapter.categoryId,
      seriesTitle: activeChapter.seriesTitle || activeChapter.title,
      seriesSlug: activeChapter.seriesSlug,
      lastChapterId: activeChapter.id,
      lastChapterNumber: activeChapter.chapterNumber,
      thumbnail: activeChapter.thumbnail,
    })
  }, [activeChapter])

  // ── Prev / Next untuk floating nav (relatif ke chapter aktif) ─────────────
  const prev = activeChapter ? findPrev(activeChapter.id) : null
  const next = activeChapter ? findNext(activeChapter.id, activeChapter.chapterNumber) : null

  // ── Floating nav visibility ────────────────────────────────────────────────
  const [navVisible, setNavVisible] = useState(true)
  const [commentOpen, setCommentOpen] = useState(false)
  const lastScrollY = useRef(0)
  const lastTapTime = useRef(0)

  const showNav = useCallback(() => setNavVisible(true), [])
  const hideNav = useCallback(() => setNavVisible(false), [])

  useEffect(() => {
    const handleScroll = () => {
      const currentY = window.scrollY
      const delta = currentY - lastScrollY.current
      if (delta < -10) showNav()
      else if (delta > 10 && currentY > 80) hideNav()
      lastScrollY.current = currentY
    }

    const handleDoubleTap = (e: TouchEvent) => {
      const now = Date.now()
      if (now - lastTapTime.current < 300) {
        showNav()
        e.preventDefault()
      }
      lastTapTime.current = now
    }

    window.addEventListener("scroll", handleScroll, { passive: true })
    document.addEventListener("touchend", handleDoubleTap, { passive: false })
    return () => {
      window.removeEventListener("scroll", handleScroll)
      document.removeEventListener("touchend", handleDoubleTap)
    }
  }, [showNav, hideNav])

  // ── Navigasi manual via floating nav (Prev / Next eksplisit) ──────────────
  // Next: kalau chapter tujuan SUDAH di-load (misal aktif bukan yg terakhir), cukup scroll ke sana.
  // Kalau belum ada, append seperti tombol "Lanjut" di akhir konten.
  const goNext = useCallback(() => {
    if (!next) return
    const already = loadedChapters.find((c) => c.id === next.id)
    if (already) {
      sectionRefs.current.get(already.id)?.scrollIntoView({ behavior: "smooth", block: "start" })
    } else {
      handleContinue(next)
    }
  }, [next, loadedChapters, handleContinue])

  const goPrev = useCallback(() => {
    if (!prev) return
    const already = loadedChapters.find((c) => c.id === prev.id)
    if (already) {
      sectionRefs.current.get(already.id)?.scrollIntoView({ behavior: "smooth", block: "start" })
    } else {
      // Prev chapter belum pernah dimuat (kasus normal) → reset reader ke chapter itu
      router.push(`/baca/${prev.id}`)
    }
  }, [prev, loadedChapters, router])

  // ── Loading / Error ────────────────────────────────────────────────────────
  if (isLoading) {
    return (
      <div className="space-y-2 pt-4">
        <div className="mx-auto h-6 w-2/3 animate-pulse rounded bg-muted" />
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="mx-auto aspect-[3/4] w-full max-w-3xl animate-pulse rounded bg-muted" />
        ))}
      </div>
    )
  }

  if (error || !firstChapter || loadedChapters.length === 0) {
    return <ErrorState message={error ? (error as Error).message : "Chapter tidak ditemukan"} onRetry={() => mutate()} />
  }

  const title = activeChapter?.seriesTitle || activeChapter?.title || firstChapter.seriesTitle

  return (
    <div className="relative">
      {/* ── Strip judul — ATAS ────────────────────────────────────────────── */}
      <div
        className={`fixed inset-x-0 top-0 z-50 transition-transform duration-300 ease-in-out ${
          navVisible ? "translate-y-0" : "-translate-y-full"
        }`}
      >
        <div className="bg-black/75 backdrop-blur-sm flex items-center gap-2 px-3 py-1.5">
          <Link
            href={`/detail/${firstChapter.id}`}
            className="flex-shrink-0 flex items-center justify-center h-7 w-7 rounded-full bg-white/10 text-white hover:bg-white/20 transition"
            aria-label="Kembali ke detail komik"
          >
            <ChevronLeft className="h-4 w-4" />
          </Link>
          <div className="flex-1 min-w-0 text-center">
            <p className="text-[12px] font-bold text-white leading-tight truncate">{title}</p>
            <p className="text-[10px] text-white/55 leading-tight">
              Chapter {activeChapter?.chapterNumber || "?"}
            </p>
          </div>
          <div className="flex-shrink-0 w-7" />
        </div>
      </div>

      {/* ── Konten komik — semua chapter yang sudah dimuat, satu scroll panjang ── */}
      <div className="bg-background">
        {loadedChapters.map((ch, chIdx) => {
          const isLastLoaded = chIdx === loadedChapters.length - 1
          const upcomingNext = isLastLoaded ? nextAfterLast : null

          return (
            <div
              key={ch.id}
              ref={(el) => {
                if (el) sectionRefs.current.set(ch.id, el)
                else sectionRefs.current.delete(ch.id)
              }}
              data-chapter-id={ch.id}
            >
              {/* Divider judul chapter — hanya tampil mulai chapter ke-2 supaya jelas batasnya */}
              {chIdx > 0 && (
                <div className="flex items-center gap-3 px-4 py-5">
                  <div className="h-px flex-1 bg-border" />
                  <span className="text-xs font-semibold text-muted-foreground whitespace-nowrap">
                    Chapter {ch.chapterNumber || "?"}
                  </span>
                  <div className="h-px flex-1 bg-border" />
                </div>
              )}

              <div className="mx-auto flex max-w-3xl flex-col">
                {ch.images.length === 0 ? (
                  <p className="p-10 text-center text-sm text-muted-foreground">
                    Tidak ada gambar pada chapter ini.
                  </p>
                ) : (
                  ch.images.map((src, i) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      key={i}
                      src={proxyImage(src) || "/placeholder.svg"}
                      alt={`${ch.seriesTitle || ch.title} - halaman ${i + 1}`}
                      loading="lazy"
                      crossOrigin="anonymous"
                      className="w-full min-h-[200px] bg-muted"
                      style={{ contentVisibility: "auto" }}
                    />
                  ))
                )}
              </div>

              {/* ── Di akhir chapter terakhir yang termuat: ajakan lanjut (bukan auto) ── */}
              {isLastLoaded && (
                <div className="px-4 py-8">
                  {upcomingNext ? (
                    <div className="mx-auto max-w-md text-center">
                      <p className="mb-3 text-sm text-muted-foreground">
                        Kamu sudah sampai akhir Chapter {ch.chapterNumber || "?"}
                      </p>
                      <button
                        onClick={() => handleContinue(upcomingNext)}
                        disabled={appendingAfterId === ch.id}
                        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground transition hover:opacity-90 disabled:cursor-wait disabled:opacity-70"
                      >
                        {appendingAfterId === ch.id ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            Memuat Chapter {upcomingNext.chapterNumber || "?"}...
                          </>
                        ) : (
                          <>
                            Lanjut ke Chapter {upcomingNext.chapterNumber || "?"}
                            <ChevronRight className="h-4 w-4" />
                          </>
                        )}
                      </button>
                      {appendError && (
                        <p className="mt-2 text-xs text-destructive">{appendError}</p>
                      )}
                      <Link
                        href={`/detail/${ch.id}`}
                        className="mt-3 inline-block text-xs text-muted-foreground underline-offset-2 hover:underline"
                      >
                        Atau lihat daftar chapter
                      </Link>
                    </div>
                  ) : (
                    <div className="mx-auto max-w-md text-center">
                      <p className="mb-3 text-sm text-muted-foreground">
                        Ini adalah chapter terbaru yang tersedia.
                      </p>
                      <Link
                        href={`/detail/${ch.id}`}
                        className="inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-card px-5 py-3 text-sm font-semibold text-foreground transition hover:border-primary/40"
                      >
                        <List className="h-4 w-4" />
                        Lihat Daftar Chapter
                      </Link>
                    </div>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* ── Drawer Komentar — bottom sheet, terpisah dari scroll konten komik ── */}
      {commentOpen && activeChapter && (
        <div className="fixed inset-0 z-[60] flex flex-col justify-end">
          {/* Backdrop */}
          <div
            className="absolute inset-0 bg-black/50"
            onClick={() => setCommentOpen(false)}
          />
          {/* Sheet */}
          <div className="relative bg-card rounded-t-2xl max-h-[80vh] flex flex-col">
            <div className="flex items-center justify-between px-4 py-3 border-b border-border flex-shrink-0">
              <span className="text-sm font-semibold text-foreground">
                Komentar Chapter {activeChapter.chapterNumber || ""}
              </span>
              <button
                onClick={() => setCommentOpen(false)}
                className="flex items-center justify-center h-7 w-7 rounded-full bg-muted text-muted-foreground hover:text-foreground transition"
                aria-label="Tutup komentar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="overflow-y-auto px-4 py-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
              <CommentSection postId={activeChapter.id} />
            </div>
          </div>
        </div>
      )}

      {/* ── Floating nav — BAWAH ──────────────────────────────────────────── */}
      <div
        className={`fixed inset-x-0 bottom-0 z-50 transition-transform duration-300 ease-in-out ${
          navVisible ? "translate-y-0" : "translate-y-full"
        }`}
      >
        <div className="bg-card/95 backdrop-blur border-t border-border shadow-[0_-4px_20px_rgba(0,0,0,0.12)]">
          <div className="mx-auto flex max-w-md items-center justify-between gap-1.5 px-3 py-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]">
            <button
              onClick={goPrev}
              disabled={!prev}
              className="flex items-center gap-0.5 rounded border border-border bg-background px-3 py-1.5 text-[12px] font-medium text-foreground transition hover:border-primary/40 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Prev
            </button>

            <Link
              href={`/detail/${activeChapter?.id ?? firstChapter.id}`}
              className="flex items-center gap-1 rounded bg-secondary px-3 py-1.5 text-[12px] font-medium text-secondary-foreground transition hover:opacity-90"
            >
              <List className="h-3.5 w-3.5" />
              Daftar Chapter
            </Link>

            <button
              onClick={() => setCommentOpen(true)}
              aria-label="Buka komentar"
              className="flex items-center justify-center rounded border border-border bg-background p-1.5 text-foreground transition hover:border-primary/40"
            >
              <MessageCircle className="h-4 w-4" />
            </button>

            <button
              onClick={goNext}
              disabled={!next || appendingAfterId !== null}
              className="flex items-center gap-0.5 rounded border border-border bg-background px-3 py-1.5 text-[12px] font-medium text-foreground transition hover:border-primary/40 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
