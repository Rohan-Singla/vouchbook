"use client";
import { compact } from "@/lib/creator";
import { useXPost, type XPostData } from "@/lib/use-xpost";

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { hour: "numeric", minute: "2-digit", month: "short", day: "numeric", year: "numeric" }).replace(/, (\d{4}),/, ", $1 ·");

/** $cashtags, #tags, @mentions and links in X's link colour, the rest as plain text. */
function Rich({ text }: { text: string }) {
  const parts = text.split(/(\$[A-Za-z][A-Za-z0-9]{0,9}\b|#\w+|@\w{1,15}|https?:\/\/\S+)/g);
  return (
    <>
      {parts.map((p, i) =>
        i % 2 ? (
          <span key={i} className="text-[#1d9bf0]">
            {p.startsWith("http") ? p.replace(/^https?:\/\//, "").slice(0, 26) + (p.length > 34 ? "…" : "") : p}
          </span>
        ) : (
          p
        ),
      )}
    </>
  );
}

function XLogo({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-label="X">
      <path d="M18.24 2.25h3.31l-7.23 8.26 8.5 11.24h-6.65l-5.21-6.82-5.96 6.82H1.68l7.73-8.84L1.25 2.25h6.82l4.71 6.23 5.46-6.23Zm-1.16 17.52h1.83L7.08 4.13H5.12l11.96 15.64Z" />
    </svg>
  );
}

function Verified() {
  return (
    <svg viewBox="0 0 22 22" width={16} height={16} className="shrink-0 text-[#1d9bf0]" aria-label="Verified account">
      <path
        fill="currentColor"
        d="M20.4 11c0-1.3-.8-2.5-2-3 .4-1.3.1-2.7-.8-3.6-.9-.9-2.3-1.2-3.6-.8-.5-1.2-1.7-2-3-2s-2.5.8-3 2c-1.3-.4-2.7-.1-3.6.8-.9.9-1.2 2.3-.8 3.6-1.2.5-2 1.7-2 3s.8 2.5 2 3c-.4 1.3-.1 2.7.8 3.6.9.9 2.3 1.2 3.6.8.5 1.2 1.7 2 3 2s2.5-.8 3-2c1.3.4 2.7.1 3.6-.8.9-.9 1.2-2.3.8-3.6 1.2-.5 2-1.7 2-3Z"
      />
      <path fill="#fff" d="m9.6 14.6-3.2-3.2 1.3-1.3 1.9 1.9 4.6-4.9 1.3 1.3z" />
    </svg>
  );
}

/**
 * A post drawn the way X shows it: author, text, time and engagement, with a link to the original.
 * When X has nothing for the link (a deleted post, or a demo market), `fallback` fills it in from
 * what the market recorded on-chain, and the card says so.
 */
export function XPostCard({
  url,
  fallback,
  clamp,
  footer,
}: {
  url: string;
  fallback?: { handle: string; text: string };
  clamp?: boolean;
  footer?: React.ReactNode;
}) {
  const live = useXPost(url);
  if (live === undefined) return <div className="h-[168px] animate-pulse rounded-[12px] border border-rule bg-ink-2" aria-busy />;
  if (!live && !fallback) return null;
  const post: XPostData = live ?? {
    id: "",
    text: fallback!.text,
    createdAt: "",
    likes: -1,
    replies: -1,
    author: { handle: fallback!.handle, name: `@${fallback!.handle}`, avatar: null, verified: false },
  };
  return (
    <article className="flex flex-col rounded-[12px] border border-rule bg-ink-2 p-4">
      <header className="flex items-start gap-3">
        {post.author.avatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={post.author.avatar} alt="" width={40} height={40} className="size-10 shrink-0 rounded-full" />
        ) : (
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-ink-3 text-sm text-paper-2">{post.author.handle.slice(0, 1).toUpperCase()}</span>
        )}
        <div className="min-w-0 flex-1 leading-tight">
          <p className="flex items-center gap-1 truncate text-[15px] font-semibold text-paper">
            <span className="truncate">{post.author.name}</span>
            {post.author.verified && <Verified />}
          </p>
          <p className="truncate text-sm text-paper-3">@{post.author.handle}</p>
        </div>
        <a href={url} target="_blank" rel="noreferrer" className="relative z-10 text-paper-2 hover:text-paper" title="Open on X">
          <XLogo className="size-5" />
        </a>
      </header>
      <p className={`mt-3 whitespace-pre-wrap text-[15px] leading-relaxed text-paper ${clamp ? "line-clamp-6" : ""}`}>
        <Rich text={post.text} />
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-rule pt-3 text-sm text-paper-3">
        {live ? (
          <>
            <span>{when(post.createdAt)}</span>
            <span>
              <span className="num text-paper-2">{compact(post.likes)}</span> likes
            </span>
            <span>
              <span className="num text-paper-2">{compact(post.replies)}</span> replies
            </span>
          </>
        ) : (
          <span>X has nothing for this link right now; showing the words recorded with the market.</span>
        )}
        <a href={url} target="_blank" rel="noreferrer" className="relative z-10 ml-auto text-paper-2 hover:text-paper">
          View on X ↗
        </a>
      </div>
      {footer}
    </article>
  );
}
