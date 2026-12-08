
import { cached, pg } from "@backtake/db";

/** What we can learn about an X post without a paid X API plan. */
export interface XPost {
  id: string;
  text: string;
  createdAt: string;
  likes: number;
  replies: number;
  /** id is X's numeric user id: unlike the handle it never changes or gets reused. */
  author: { id: string | null; handle: string; name: string; avatar: string | null; verified: boolean };
  /** Set when X no longer returns the post and this is our saved copy. */
  deleted?: boolean;
}

/** Status id from an x.com / twitter.com post link, or null. */
export function postId(url: string): string | null {
  const m = url.trim().match(/^(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x|twitter)\.com\/[A-Za-z0-9_]{1,15}\/status\/(\d{1,25})/);
  return m ? m[1] : null;
}

/**
 * Reads a post through X's public embed endpoint (cdn.syndication.twimg.com), the one embedded
 * posts use. It is undocumented, so it can change without notice: callers treat null as
 * "unavailable", never as an error. Follower counts are not in it.
 */
export const fetchPost = (id: string) => cached(`x:post:${id}`, 600, () => fetchPostLive(id));

async function fetchPostLive(id: string): Promise<XPost | null> {
  const token = ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, "");
  let post: XPost | null = null;
  try {
    const res = await fetch(`https://cdn.syndication.twimg.com/tweet-result?id=${id}&token=${token}&lang=en`, {
      headers: { accept: "application/json" },
    });
    if (res.ok) {
      const b = (await res.json()) as {
        __typename?: string;
        id_str?: string;
        text?: string;
        created_at?: string;
        favorite_count?: number;
        conversation_count?: number;
        user?: { id_str?: string; screen_name?: string; name?: string; profile_image_url_https?: string; verified?: boolean; is_blue_verified?: boolean };
      };
      if (b.__typename === "Tweet" && b.id_str === id && b.user?.screen_name) {
        post = {
          id,
          text: b.text ?? "",
          createdAt: b.created_at ?? "",
          likes: b.favorite_count ?? 0,
          replies: b.conversation_count ?? 0,
          author: {
            id: b.user.id_str ?? null,
            handle: b.user.screen_name,
            name: b.user.name ?? b.user.screen_name,
            avatar: b.user.profile_image_url_https?.replace("_normal.", "_bigger.") ?? null,
            verified: !!(b.user.verified || b.user.is_blue_verified),
          },
        };
      }
    }
  } catch {
    post = null;
  }
  return post;
}

/** Keeps our own copy of a post a market is on, so the market still shows it if X drops it. */
export async function savePost(post: XPost) {
  const url = `https://x.com/${post.author.handle}/status/${post.id}`;
  await pg()`
    INSERT INTO x_posts (id, url, handle, text, data) VALUES (${post.id}, ${url}, ${post.author.handle}, ${post.text}, ${post})
    ON CONFLICT (id) DO UPDATE SET text = EXCLUDED.text, data = EXCLUDED.data, fetched_at = now(), deleted_at = NULL`;
}

/**
 * The post as X serves it now, else our saved copy marked `deleted`. A saved post that X stops
 * returning is stamped deleted_at the first time we notice.
 */
export async function postOrSaved(id: string): Promise<XPost | null> {
  const live = await fetchPost(id);
  if (live) return live;
  const [row] = await pg()`UPDATE x_posts SET deleted_at = coalesce(deleted_at, now()) WHERE id = ${id} RETURNING data`;
  return row ? { ...(row.data as XPost), deleted: true } : null;
}

/** An X account's public profile and how its own recent posts landed. */
export interface XProfile {
  handle: string;
  name: string;
  avatar: string | null;
  verified: boolean;
  bio: string;
  followers: number;
  following: number;
  posts: number;
  joined: string;
  /** Engagement on the account's own recent posts (retweets excluded); null when none came back. */
  recent: { count: number; medianLikes: number; avgLikes: number; avgReplies: number; topLikes: number } | null;
}

/**
 * Reads a profile through X's embedded-timeline page (syndication.twitter.com/srv/timeline-profile),
 * which carries the user object with follower counts alongside recent posts. Undocumented like the
 * post endpoint, and it returns an empty timeline for some accounts (new, quiet or rate limited),
 * so callers treat null as "unavailable".
 */
export const fetchProfile = (handle: string) => cached(`x:profile:${handle.toLowerCase()}`, 1800, () => fetchProfileLive(handle));

async function fetchProfileLive(handle: string): Promise<XProfile | null> {
  const key = handle.toLowerCase();
  let profile: XProfile | null = null;
  try {
    const res = await fetch(`https://syndication.twitter.com/srv/timeline-profile/screen-name/${encodeURIComponent(handle)}`, {
      headers: { "user-agent": "Mozilla/5.0", accept: "text/html" },
    });
    const html = res.ok ? await res.text() : "";
    const json = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/)?.[1];
    if (json) {
      type Tweet = {
        full_text?: string;
        text?: string;
        favorite_count?: number;
        reply_count?: number;
        user?: {
          screen_name?: string;
          name?: string;
          profile_image_url_https?: string;
          verified?: boolean;
          is_blue_verified?: boolean;
          description?: string;
          followers_count?: number;
          friends_count?: number;
          statuses_count?: number;
          created_at?: string;
        };
      };
      const entries = ((JSON.parse(json) as { props?: { pageProps?: { timeline?: { entries?: { content?: { tweet?: Tweet } }[] } } } })
        .props?.pageProps?.timeline?.entries ?? [])
        .map((e) => e.content?.tweet)
        .filter((t): t is Tweet => !!t?.user);
      const own = entries.filter((t) => t.user!.screen_name?.toLowerCase() === key && !(t.full_text ?? t.text ?? "").startsWith("RT @"));
      const u = own[0]?.user ?? entries.find((t) => t.user!.screen_name?.toLowerCase() === key)?.user;
      if (u?.screen_name) {
        const likes = own.map((t) => t.favorite_count ?? 0).sort((a, b) => a - b);
        profile = {
          handle: u.screen_name,
          name: u.name ?? u.screen_name,
          avatar: u.profile_image_url_https?.replace("_normal.", "_bigger.") ?? null,
          verified: !!(u.verified || u.is_blue_verified),
          bio: u.description ?? "",
          followers: u.followers_count ?? 0,
          following: u.friends_count ?? 0,
          posts: u.statuses_count ?? 0,
          joined: u.created_at ?? "",
          recent: own.length
            ? {
                count: own.length,
                medianLikes: likes[Math.floor(likes.length / 2)],
                avgLikes: likes.reduce((n, x) => n + x, 0) / likes.length,
                avgReplies: own.reduce((n, t) => n + (t.reply_count ?? 0), 0) / own.length,
                topLikes: likes[likes.length - 1],
              }
            : null,
        };
      }
    }
  } catch {
    profile = null;
  }
  return profile;
}
