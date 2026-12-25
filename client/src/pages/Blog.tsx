import { Link, useRoute } from "wouter";
import { trpc } from "@/lib/trpc";
import { StoreHeader } from "@/components/legz/StoreHeader";

/** Blog module customer surface. Renders only when blog module is AUTO;
 * otherwise the route is honestly absent (no fake posts, no claims). */
export function BlogList() {
  const q = trpc.plugins.blog.list.useQuery(undefined, { retry: false });
  return (
    <>
      <StoreHeader />
      <main className="legz-page" style={{ maxWidth: 760 }}>
        <h1 className="legz-display text-3xl">Blog</h1>
        {q.isLoading && <p className="legz-muted" style={{ marginTop: 16 }}>Loading…</p>}
        {q.data && !q.data.visible && <p className="legz-muted" style={{ marginTop: 16 }}>The blog isn't switched on yet.</p>}
        {q.data?.visible && q.data.posts.length === 0 && <p className="legz-muted" style={{ marginTop: 16 }}>No posts published yet — check back soon.</p>}
        <div style={{ display: "grid", gap: 14, marginTop: 20 }}>
          {(q.data?.posts ?? []).map((post: any) => (
            <article key={post.slug} className="legz-card" style={{ padding: 18 }}>
              <h2 className="legz-display text-xl"><Link href={`/blog/${post.slug}`}>{post.title}</Link></h2>
              {post.publishedAt && <p className="legz-muted" style={{ fontSize: 14 }}>{new Date(post.publishedAt).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}</p>}
              {post.excerpt && <p style={{ marginTop: 6 }}>{post.excerpt}</p>}
            </article>
          ))}
        </div>
      </main>
    </>
  );
}

export function BlogPostPage() {
  const [, params] = useRoute("/blog/:slug");
  const q = trpc.plugins.blog.get.useQuery({ slug: params?.slug ?? "" }, { retry: false, enabled: !!params?.slug });
  const post: any = q.data?.post;
  return (
    <>
      <StoreHeader />
      <main className="legz-page" style={{ maxWidth: 760 }}>
        <p><Link href="/blog">← All posts</Link></p>
        {q.isLoading && <p className="legz-muted" style={{ marginTop: 16 }}>Loading…</p>}
        {q.data && (!q.data.visible || !post) && <p className="legz-muted" style={{ marginTop: 16 }}>This post isn't available.</p>}
        {post && (
          <article style={{ marginTop: 16 }}>
            <h1 className="legz-display text-3xl">{post.title}</h1>
            {post.publishedAt && <p className="legz-muted">{new Date(post.publishedAt).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}</p>}
            {String(post.body).split(/\n{2,}/).map((para: string, i: number) => (
              <p key={i} style={{ marginTop: 14, lineHeight: 1.7 }}>{para}</p>
            ))}
          </article>
        )}
      </main>
    </>
  );
}

export default BlogList;
