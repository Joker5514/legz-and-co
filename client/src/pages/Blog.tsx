import { useEffect } from "react";
import { Link, useRoute } from "wouter";
import { ArrowLeft, ArrowRight, Newspaper, PowerOff } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { StoreHeader } from "@/components/legz/StoreHeader";
import { StoreFooter } from "@/components/legz/StoreFooter";
import { EmptyState } from "@/components/legz/EmptyState";
import { ErrorState } from "@/components/legz/ErrorState";
import { LegzWordmark } from "@/components/legz/BrandName";
import { applyPageMeta, blogPostPageMeta, unavailablePageMeta } from "@/lib/pageMeta";

/**
 * Blog module customer surface. Posts render only when the blog module is
 * AUTO; otherwise the page says so honestly (no fake posts, no claims).
 * Black/gold storefront chrome, 360px-first: single column, 44px targets,
 * long titles/words wrap instead of overflowing.
 */

type BlogPostSummary = {
  slug: string;
  title: string;
  excerpt?: string | null;
  publishedAt?: string | Date | null;
};

function formatDate(value: string | Date): string {
  return new Date(value).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

function BlogShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="legz-scope legz-backdrop flex min-h-screen flex-col">
      <StoreHeader />
      <main className="mx-auto w-full max-w-[760px] flex-1 px-4 py-8 sm:px-6 sm:py-12">
        {children}
      </main>
      <StoreFooter />
    </div>
  );
}

/** Honest off/empty card: gold icon ring, plain words, real next steps. */
function BlogStateCard({
  icon,
  title,
  body,
  headingLevel = 2,
}: {
  icon: typeof PowerOff;
  title: string;
  body: string;
  headingLevel?: 1 | 2;
}) {
  return (
    <div className="legz-card mt-8 [&_h2]:text-[var(--gold-300)]">
      <EmptyState
        headingLevel={headingLevel}
        icon={icon}
        title={title}
        body={body}
        action={
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Link href="/products" className="legz-btn legz-btn--primary legz-btn--sm">
              Shop the store
            </Link>
            <Link href="/help" className="legz-btn legz-btn--secondary legz-btn--sm">
              Get help
            </Link>
          </div>
        }
      />
    </div>
  );
}

export function BlogList() {
  const q = trpc.plugins.blog.list.useQuery(undefined, { retry: false });
  // A switched-off blog is a placeholder, not a landing page: noindex it.
  useEffect(() => {
    if (q.data && !q.data.visible) {
      applyPageMeta(document, "/blog", window.location.origin, unavailablePageMeta("/blog"));
    }
  }, [q.data]);
  const posts = (q.data?.posts ?? []) as BlogPostSummary[];
  return (
    <BlogShell>
      <p className="legz-eyebrow"><LegzWordmark /> &amp; Co.</p>
      <h1 className="legz-h1 legz-gradient-text mt-2 break-words">Blog</h1>
      <p className="legz-muted mt-3 max-w-prose">
        News and notes from the shop — posted here only when there is something
        real to share.
      </p>

      {q.isLoading && (
        <div className="legz-card mt-8" aria-busy="true">
          <p className="legz-muted" role="status">
            Loading posts…
          </p>
        </div>
      )}

      {q.isError && (
        <div className="legz-card mt-8 [&_h2]:text-[var(--gold-300)]">
          <ErrorState
            title="The blog couldn't load"
            body="Something went wrong on our side. Try again in a moment."
            onRetry={() => q.refetch()}
            retrying={q.isRefetching}
          />
        </div>
      )}

      {q.data && !q.data.visible && (
        <BlogStateCard
          icon={PowerOff}
          title="The blog isn't switched on yet"
          body="There are no posts to read right now. When the blog is turned on, published posts will show up here."
        />
      )}

      {q.data?.visible && posts.length === 0 && (
        <BlogStateCard
          icon={Newspaper}
          title="No posts published yet"
          body="The blog is on, but nothing has been published. Check back soon."
        />
      )}

      {q.data?.visible && posts.length > 0 && (
        <div className="mt-8 grid gap-4">
          {posts.map((post) => (
            <article key={post.slug} className="legz-card min-w-0">
              <h2 className="legz-h3 break-words" style={{ color: "var(--gold-300)" }}>
                <Link
                  href={`/blog/${post.slug}`}
                  className="hover:underline hover:underline-offset-4"
                >
                  {post.title}
                </Link>
              </h2>
              {post.publishedAt && (
                <p className="legz-faint mt-1 text-sm">{formatDate(post.publishedAt)}</p>
              )}
              {post.excerpt && (
                <p className="legz-muted mt-2 break-words leading-relaxed">{post.excerpt}</p>
              )}
              <Link
                href={`/blog/${post.slug}`}
                className="legz-link mt-2 inline-flex min-h-11 items-center gap-1 text-sm font-semibold"
                aria-label={`Read ${post.title}`}
              >
                Read post <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </article>
          ))}
        </div>
      )}
    </BlogShell>
  );
}

export function BlogPostPage() {
  const [, params] = useRoute("/blog/:slug");
  const q = trpc.plugins.blog.get.useQuery(
    { slug: params?.slug ?? "" },
    { retry: false, enabled: !!params?.slug },
  );
  const post = q.data?.post as
    | (BlogPostSummary & { body?: string | null })
    | null
    | undefined;
  const unavailable = !!q.data && (!q.data.visible || !post);
  // Dynamic article meta from the real post; unavailable posts noindex.
  useEffect(() => {
    const path = `/blog/${params?.slug ?? ""}`;
    if (post && q.data?.visible) {
      applyPageMeta(document, path, window.location.origin, blogPostPageMeta(post));
    } else if (unavailable) {
      applyPageMeta(document, path, window.location.origin, unavailablePageMeta(path));
    }
  }, [post, q.data?.visible, unavailable, params?.slug]);
  return (
    <BlogShell>
      <Link
        href="/blog"
        className="legz-link inline-flex min-h-11 items-center gap-1 text-sm font-semibold"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> All posts
      </Link>

      {q.isLoading && (
        <div className="legz-card mt-4" aria-busy="true">
          <p className="legz-muted" role="status">
            Loading post…
          </p>
        </div>
      )}

      {q.isError && (
        <div className="legz-card mt-4 [&_h2]:text-[var(--gold-300)]">
          <ErrorState
            headingLevel={1}
            title="This post couldn't load"
            body="Something went wrong on our side. Try again in a moment."
            onRetry={() => q.refetch()}
            retrying={q.isRefetching}
          />
        </div>
      )}

      {unavailable && (
        <BlogStateCard
          headingLevel={1}
          icon={Newspaper}
          title="This post isn't available"
          body={
            q.data && !q.data.visible
              ? "The blog isn't switched on yet, so there are no posts to read right now."
              : "It may have been unpublished or the link may be wrong. Head back to all posts to see what is published."
          }
        />
      )}

      {post && q.data?.visible && (
        <article className="mt-4 min-w-0">
          <p className="legz-eyebrow"><LegzWordmark /> &amp; Co. Blog</p>
          <h1 className="legz-h1 legz-gradient-text mt-2 break-words">{post.title}</h1>
          {post.publishedAt && (
            <p className="legz-faint mt-2 text-sm">{formatDate(post.publishedAt)}</p>
          )}
          <hr className="legz-rule mt-6" />
          {String(post.body ?? "")
            .split(/\n{2,}/)
            .filter((para) => para.trim().length > 0)
            .map((para, i) => (
              <p key={i} className="mt-5 break-words leading-[1.75]">
                {para}
              </p>
            ))}
        </article>
      )}
    </BlogShell>
  );
}

export default BlogList;
