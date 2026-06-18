"use client"

import useSWR from "swr"
import { useState } from "react"
import { MessageCircle, Send, Loader2, User } from "lucide-react"
import type { CommentItem } from "@/app/api/comments/route"

const LOCAL_NAME_KEY = "komik7_comment_name"

async function fetchComments(postId: number): Promise<CommentItem[]> {
  const res = await fetch(`/api/comments?postId=${postId}`)
  if (!res.ok) throw new Error("Gagal memuat komentar")
  const data = await res.json()
  return data.comments || []
}

function formatDate(iso: string): string {
  try {
    const d = new Date(iso)
    return d.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })
  } catch {
    return ""
  }
}

function CommentForm({
  postId,
  parent,
  onSuccess,
  onCancel,
  autoFocus,
}: {
  postId: number
  parent?: number
  onSuccess: (comment: CommentItem, pendingModeration: boolean) => void
  onCancel?: () => void
  autoFocus?: boolean
}) {
  const [name, setName] = useState(() =>
    typeof window !== "undefined" ? localStorage.getItem(LOCAL_NAME_KEY) || "" : ""
  )
  const [content, setContent] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim() || !content.trim()) {
      setError("Nama dan komentar wajib diisi")
      return
    }
    setSubmitting(true)
    setError(null)

    try {
      const res = await fetch("/api/comments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          postId,
          authorName: name.trim(),
          content: content.trim(),
          parent: parent || 0,
        }),
      })
      const data = await res.json()

      if (!res.ok) {
        setError(data.error || "Gagal mengirim komentar")
        setSubmitting(false)
        return
      }

      // Simpan nama untuk komentar berikutnya (kemudahan, bukan tracking)
      localStorage.setItem(LOCAL_NAME_KEY, name.trim())

      setContent("")
      onSuccess(data.comment, data.pendingModeration)
    } catch {
      setError("Gagal mengirim komentar, coba lagi")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-2">
      {error && (
        <p className="text-xs text-destructive bg-destructive/10 rounded-md px-3 py-2">{error}</p>
      )}
      <input
        type="text"
        placeholder="Nama"
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={100}
        className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
      />
      <textarea
        placeholder="Tulis komentar..."
        value={content}
        onChange={(e) => setContent(e.target.value)}
        maxLength={2000}
        rows={3}
        autoFocus={autoFocus}
        className="w-full resize-none rounded-md border border-border bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
      />
      <div className="flex items-center justify-end gap-2">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition"
          >
            Batal
          </button>
        )}
        <button
          type="submit"
          disabled={submitting}
          className="flex items-center gap-1.5 rounded-md bg-primary px-4 py-1.5 text-xs font-semibold text-primary-foreground transition hover:opacity-90 disabled:opacity-50"
        >
          {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
          Kirim
        </button>
      </div>
    </form>
  )
}

function CommentItemView({
  comment,
  postId,
  replies,
  onReplySuccess,
}: {
  comment: CommentItem
  postId: number
  replies: CommentItem[]
  onReplySuccess: (c: CommentItem, pending: boolean) => void
}) {
  const [replying, setReplying] = useState(false)

  return (
    <div className="space-y-3">
      <div className="flex gap-2.5">
        <div className="flex-shrink-0 h-8 w-8 rounded-full bg-muted flex items-center justify-center overflow-hidden">
          {comment.avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={comment.avatarUrl} alt={comment.authorName} className="h-full w-full object-cover" />
          ) : (
            <User className="h-4 w-4 text-muted-foreground" />
          )}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-baseline gap-2">
            <span className="text-sm font-semibold text-foreground">{comment.authorName}</span>
            <span className="text-[11px] text-muted-foreground">{formatDate(comment.date)}</span>
          </div>
          <p className="text-sm text-foreground/90 mt-0.5 whitespace-pre-wrap break-words">{comment.content}</p>
          <button
            onClick={() => setReplying((v) => !v)}
            className="mt-1 text-[11px] font-medium text-primary hover:underline"
          >
            Balas
          </button>

          {replying && (
            <div className="mt-2">
              <CommentForm
                postId={postId}
                parent={comment.id}
                autoFocus
                onCancel={() => setReplying(false)}
                onSuccess={(c, pending) => {
                  setReplying(false)
                  onReplySuccess(c, pending)
                }}
              />
            </div>
          )}
        </div>
      </div>

      {replies.length > 0 && (
        <div className="ml-[42px] space-y-3 border-l border-border pl-3">
          {replies.map((r) => (
            <div key={r.id} className="flex gap-2.5">
              <div className="flex-shrink-0 h-7 w-7 rounded-full bg-muted flex items-center justify-center overflow-hidden">
                {r.avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={r.avatarUrl} alt={r.authorName} className="h-full w-full object-cover" />
                ) : (
                  <User className="h-3.5 w-3.5 text-muted-foreground" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-baseline gap-2">
                  <span className="text-sm font-semibold text-foreground">{r.authorName}</span>
                  <span className="text-[11px] text-muted-foreground">{formatDate(r.date)}</span>
                </div>
                <p className="text-sm text-foreground/90 mt-0.5 whitespace-pre-wrap break-words">{r.content}</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function CommentSection({ postId }: { postId?: number }) {
  const { data, isLoading, mutate } = useSWR(
    postId ? `comments-${postId}` : null,
    () => fetchComments(postId as number),
    { revalidateOnFocus: false }
  )

  const [pendingNotice, setPendingNotice] = useState(false)
  const [optimistic, setOptimistic] = useState<CommentItem[]>([])

  if (!postId) return null

  // Dedupe by id — mencegah komentar tampil dobel ketika comment baru
  // langsung approved (tidak perlu moderasi) dan ikut muncul di refetch
  // data server, sementara masih ada juga di state optimistic lokal.
  const serverComments = data || []
  const serverIds = new Set(serverComments.map((c) => c.id))
  const visibleOptimistic = optimistic.filter((c) => !serverIds.has(c.id))
  const allComments = [...serverComments, ...visibleOptimistic]
  const topLevel = allComments.filter((c) => !c.parent)
  const repliesByParent = (parentId: number) => allComments.filter((c) => c.parent === parentId)

  function handleNewComment(comment: CommentItem, pending: boolean) {
    if (pending) {
      setPendingNotice(true)
      setTimeout(() => setPendingNotice(false), 6000)
    } else {
      setOptimistic((prev) => [...prev, comment])
      mutate()
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-1.5">
        <MessageCircle className="h-4 w-4 text-primary" />
        <span className="text-sm font-semibold text-foreground uppercase tracking-wide">
          Komentar {allComments.length > 0 && `(${allComments.length})`}
        </span>
      </div>

      <CommentForm postId={postId} onSuccess={handleNewComment} />

      {pendingNotice && (
        <p className="text-xs text-muted-foreground bg-muted/60 rounded-md px-3 py-2">
          Komentar Anda berhasil terkirim.
        </p>
      )}

      {isLoading ? (
        <div className="flex items-center justify-center py-6 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
        </div>
      ) : topLevel.length === 0 ? (
        <p className="text-sm text-muted-foreground text-center py-4">
          {pendingNotice ? "Komentar lain akan muncul di sini." : "Belum ada komentar. Jadilah yang pertama!"}
        </p>
      ) : (
        <div className="space-y-4">
          {topLevel.map((c) => (
            <CommentItemView
              key={c.id}
              comment={c}
              postId={postId}
              replies={repliesByParent(c.id)}
              onReplySuccess={handleNewComment}
            />
          ))}
        </div>
      )}
    </div>
  )
}