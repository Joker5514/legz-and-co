/**
 * Blog module (plugin: blog) — separate entity, own table/router namespace.
 * Public reads only when module AUTO + post published. Admin CRUD works in
 * DRAFT/AUTO; OFF blocks everything except admin status. No fake posts.
 */
import { and, desc, eq, ne } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { blogPosts } from "../../drizzle/schema";
import { getDb } from "../db";
import { getPluginModes } from "./registry";

export function slugify(title: string): string {
  const slug = title.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 180);
  return slug || "post";
}

export function blogPublicVisible(mode: string | undefined): boolean {
  return mode === "AUTO";
}

async function requireDb() {
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Blog unavailable: database is not configured." });
  return db;
}

async function requireBlogOn() {
  const modes = await getPluginModes();
  if (modes.blog === "OFF") {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Blog module is OFF. Switch it on in Admin > Modules first." });
  }
  return modes;
}

export async function listPublicPosts() {
  const modes = await getPluginModes();
  if (!blogPublicVisible(modes.blog)) return { visible: false, posts: [] };
  const db = await getDb();
  if (!db) return { visible: true, posts: [] };
  const posts = await db.select({ slug: blogPosts.slug, title: blogPosts.title, excerpt: blogPosts.excerpt, publishedAt: blogPosts.publishedAt })
    .from(blogPosts).where(eq(blogPosts.status, "published")).orderBy(desc(blogPosts.publishedAt)).limit(50);
  return { visible: true, posts };
}

export async function getPublicPost(slug: string) {
  const modes = await getPluginModes();
  if (!blogPublicVisible(modes.blog)) return { visible: false, post: null };
  const db = await getDb();
  if (!db) return { visible: true, post: null };
  // Public surface: only reader fields leave the server (never
  // authorUserId / status / internal timestamps).
  const rows = await db.select({
    slug: blogPosts.slug, title: blogPosts.title, excerpt: blogPosts.excerpt,
    body: blogPosts.body, publishedAt: blogPosts.publishedAt,
  }).from(blogPosts)
    .where(and(eq(blogPosts.slug, slug), eq(blogPosts.status, "published"))).limit(1);
  return { visible: true, post: rows[0] ?? null };
}

export async function listAdminPosts() {
  await requireBlogOn();
  const db = await requireDb();
  return db.select().from(blogPosts).orderBy(desc(blogPosts.updatedAt)).limit(100);
}

async function uniqueSlug(db: Awaited<ReturnType<typeof requireDb>>, base: string, excludeId?: number) {
  let slug = base;
  for (let n = 2; n < 100; n++) {
    const rows = await db.select({ id: blogPosts.id }).from(blogPosts)
      .where(excludeId ? and(eq(blogPosts.slug, slug), ne(blogPosts.id, excludeId)) : eq(blogPosts.slug, slug)).limit(1);
    if (!rows[0]) return slug;
    slug = `${base}-${n}`;
  }
  throw new TRPCError({ code: "CONFLICT", message: "Could not make a unique blog slug." });
}

export async function createPost(input: { title: string; excerpt?: string; body: string; status: "draft" | "published" }, authorUserId?: number) {
  await requireBlogOn();
  const db = await requireDb();
  const slug = await uniqueSlug(db, slugify(input.title));
  await db.insert(blogPosts).values({
    slug, title: input.title, excerpt: input.excerpt || null, body: input.body,
    status: input.status, authorUserId: authorUserId ?? null,
    publishedAt: input.status === "published" ? new Date() : null,
  });
  return { slug };
}

export async function updatePost(input: { id: number; title: string; excerpt?: string; body: string; status: "draft" | "published" }) {
  await requireBlogOn();
  const db = await requireDb();
  const existing = await db.select().from(blogPosts).where(eq(blogPosts.id, input.id)).limit(1);
  if (!existing[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Blog post not found." });
  const slug = await uniqueSlug(db, slugify(input.title), input.id);
  await db.update(blogPosts).set({
    slug, title: input.title, excerpt: input.excerpt || null, body: input.body, status: input.status,
    publishedAt: input.status === "published" ? (existing[0].publishedAt ?? new Date()) : null,
  }).where(eq(blogPosts.id, input.id));
  return { slug };
}

export async function deletePost(id: number) {
  await requireBlogOn();
  const db = await requireDb();
  await db.delete(blogPosts).where(eq(blogPosts.id, id));
  return { deleted: true };
}
