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
