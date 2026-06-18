import { NextRequest, NextResponse } from "next/server"

export const runtime = "nodejs"
export const revalidate = 0

const SITE_BASE = "https://komik7.my.id"

export interface CommentItem {
  id: number
  authorName: string
  date: string
  content: string
  parent: number
  avatarUrl?: string
}

interface RawWPComment {
  id: number
  author_name: string
  date: string
  content: { rendered: string }
  parent: number
  author_avatar_urls?: Record<string, string>
  status: string
}

function stripHtml(html: string): string {
  return html
    .replace(/<\/p>\s*<p>/gi, "\n\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .trim()
}

// ── GET: ambil daftar komentar untuk 1 post (chapter / anchor series) ──
export async function GET(req: NextRequest) {
  const postId = req.nextUrl.searchParams.get("postId")
  if (!postId || Number.isNaN(Number(postId))) {
    return NextResponse.json({ error: "postId wajib diisi" }, { status: 400 })
  }

  try {
    const res = await fetch(
      `${SITE_BASE}/wp-json/wp/v2/comments?post=${postId}&per_page=100&order=asc&_fields=id,author_name,date,content,parent,author_avatar_urls,status`,
      { headers: { "User-Agent": "Mozilla/5.0" }, next: { revalidate: 0 } }
    )

    if (!res.ok) {
      return NextResponse.json({ error: "Gagal mengambil komentar" }, { status: 502 })
    }

    const raw = (await res.json()) as RawWPComment[]
    const comments: CommentItem[] = raw
      .filter((c) => c.status === "approved" || !c.status) // WP REST publik hanya return approved by default
      .map((c) => ({
        id: c.id,
        authorName: c.author_name || "Anonim",
        date: c.date,
        content: stripHtml(c.content?.rendered || ""),
        parent: c.parent || 0,
        avatarUrl: c.author_avatar_urls?.["48"],
      }))

    return NextResponse.json({ comments })
  } catch {
    return NextResponse.json({ error: "Gagal mengambil komentar" }, { status: 500 })
  }
}

// ── POST: kirim komentar baru (guest, tanpa login) ──
export async function POST(req: NextRequest) {
  let body: { postId?: number; authorName?: string; authorEmail?: string; content?: string; parent?: number }

  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Body request tidak valid" }, { status: 400 })
  }

  const { postId, authorName, authorEmail, content, parent } = body

  if (!postId || !authorName?.trim() || !content?.trim()) {
    return NextResponse.json(
      { error: "Nama dan komentar wajib diisi" },
      { status: 400 }
    )
  }

  // Email opsional — kalau diisi, validasi formatnya
  if (authorEmail?.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(authorEmail)) {
    return NextResponse.json({ error: "Format email tidak valid" }, { status: 400 })
  }

  try {
    const res = await fetch(`${SITE_BASE}/wp-json/wp/v2/comments`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "Mozilla/5.0",
      },
      body: JSON.stringify({
        post: postId,
        author_name: authorName.trim().slice(0, 100),
        ...(authorEmail?.trim() ? { author_email: authorEmail.trim().slice(0, 150) } : {}),
        content: content.trim().slice(0, 2000),
        parent: parent || 0,
      }),
    })

    const data = await res.json()

    if (!res.ok) {
      // WP mengembalikan error spesifik (misal: terlalu cepat kirim komentar lagi, dsb)
      const message =
        data?.message ||
        (res.status === 401
          ? "Komentar Anda perlu dimoderasi terlebih dahulu sebelum tayang."
          : "Gagal mengirim komentar")
      return NextResponse.json({ error: message }, { status: res.status })
    }

    // Status "hold" artinya masuk moderasi dulu (belum tayang publik)
    const pendingModeration = data.status === "hold" || data.status === undefined

    return NextResponse.json({
      success: true,
      pendingModeration,
      comment: {
        id: data.id,
        authorName: data.author_name || authorName,
        date: data.date || new Date().toISOString(),
        content: stripHtml(data.content?.rendered || content),
        parent: data.parent || 0,
      } as CommentItem,
    })
  } catch {
    return NextResponse.json({ error: "Gagal mengirim komentar, coba lagi" }, { status: 500 })
  }
}