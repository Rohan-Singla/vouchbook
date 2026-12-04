import "server-only";

/** What we can learn about an X post without a paid X API plan. */
export interface XPost {
  id: string;
  text: string;
  createdAt: string;
  likes: number;
  replies: number;
  author: { handle: string; name: string; avatar: string | null; verified: boolean };
}

/** Status id from an x.com / twitter.com post link, or null. */
export function postId(url: string): string | null {
  const m = url.match(/^https:\/\/(?:www\.)?(?:x|twitter)\.com\/[A-Za-z0-9_]{1,15}\/status\/(\d{1,25})/);
  return m ? m[1] : null;
}

const cache = new Map<string, { at: number; post: XPost | null }>();

/**
 * Reads a post through X's public embed endpoint (cdn.syndication.twimg.com), the one embedded
 * posts use. It is undocumented, so it can change without notice: callers treat null as
 * "unavailable", never as an error. Follower counts are not in it.
 */
export async function fetchPost(id: string): Promise<XPost | null> {
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.post;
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
        user?: { screen_name?: string; name?: string; profile_image_url_https?: string; verified?: boolean; is_blue_verified?: boolean };
      };
      if (b.__typename === "Tweet" && b.id_str === id && b.user?.screen_name) {
        post = {
          id,
          text: b.text ?? "",
          createdAt: b.created_at ?? "",
          likes: b.favorite_count ?? 0,
          replies: b.conversation_count ?? 0,
          author: {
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
  cache.set(id, { at: Date.now(), post });
  return post;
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

const profiles = new Map<string, { at: number; profile: XProfile | null }>();

/**
 * Reads a profile through X's embedded-timeline page (syndication.twitter.com/srv/timeline-profile),
 * which carries the user object with follower counts alongside recent posts. Undocumented like the
 * post endpoint, and it returns an empty timeline for some accounts (new, quiet or rate limited),
 * so callers treat null as "unavailable".
 */
export async function fetchProfile(handle: string): Promise<XProfile | null> {
  const key = handle.toLowerCase();
  const hit = profiles.get(key);
  if (hit && Date.now() - hit.at < 30 * 60_000) return hit.profile;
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
  profiles.set(key, { at: Date.now(), profile });
  return profile;
}
