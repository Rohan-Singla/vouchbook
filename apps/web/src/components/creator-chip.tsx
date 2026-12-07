"use client";
import Link from "next/link";
import { compact, joined, record, useCreatorConfirmed, useListing, useProfile } from "@/lib/creator";
import type { Take } from "@/lib/takes";

function Avatar({ src, handle, size }: { src: string | null | undefined; handle: string; size: number }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" width={size} height={size} style={{ width: size, height: size }} className="shrink-0 rounded-full border border-rule" />
  ) : (
    <span style={{ width: size, height: size }} className="grid shrink-0 place-items-center rounded-full border border-rule bg-ink-3 text-xs text-paper-2">
      {handle.slice(0, 1).toUpperCase()}
    </span>
  );
}

/** One line on a market card: avatar, name, followers, and their hit rate on Vouchbook. */
export function CreatorLine({ take, takes }: { take: Take; takes?: Take[] }) {
  const { profile } = useProfile(take.handle);
  const confirmed = useCreatorConfirmed(take.id);
  const r = takes ? record(takes, take.handle) : null;
  return (
    <Link href={`/creator/${take.handle}`} className="relative z-10 flex min-w-0 items-center gap-2 text-xs hover:[&_.name]:text-paper">
      <Avatar src={profile?.avatar} handle={take.handle} size={22} />
      <span className="name truncate font-medium text-paper-2">{profile?.name ?? `@${take.handle}`}</span>
      {profile?.verified && <span className="text-back" title="Verified on X">✓</span>}
      {confirmed && <span className="shrink-0 rounded-[3px] bg-back/15 px-1 text-[10px] font-medium uppercase tracking-wider text-back" title="The creator confirmed this call by logging in with X">confirmed</span>}
      {profile && <span className="num shrink-0 text-paper-3">{compact(profile.followers)} followers</span>}
      {r && r.settled > 0 && (
        <span className="num shrink-0 text-paper-3">
          · {r.called}/{r.settled} called
        </span>
      )}
    </Link>
  );
}

/** The creator panel on a take page. */
export function CreatorPanel({ take, takes }: { take: Take; takes: Take[] }) {
  const { profile, loaded } = useProfile(take.handle);
  const listing = useListing(take.id);
  const confirmed = listing?.confirmed;
  const r = record(takes, take.handle);
  const stats: [string, string][] = [
    ["Followers", profile ? compact(profile.followers) : loaded ? "n/a" : "…"],
    ["Hit rate", r.settled ? `${Math.round((r.called / r.settled) * 100)}%` : "n/a"],
    ["Median likes", profile?.recent ? compact(profile.recent.medianLikes) : loaded ? "n/a" : "…"],
  ];
  return (
    <section className="card p-4">
      <h2 className="label">Who made the call</h2>
      <Link href={`/creator/${take.handle}`} className="mt-3 flex items-center gap-3 hover:[&_.name]:underline">
        <Avatar src={profile?.avatar} handle={take.handle} size={44} />
        <div className="min-w-0">
          <p className="name truncate font-medium text-paper">
            {profile?.name ?? `@${take.handle}`} {profile?.verified && <span className="text-back" title="Verified on X">✓</span>}
          </p>
          <p className="truncate text-xs text-paper-3">
            @{profile?.handle ?? take.handle}
            {profile?.joined && ` · on X since ${joined(profile.joined)}`}
          </p>
        </div>
      </Link>
      <p
        className={`mt-3 rounded-[4px] border px-2.5 py-1.5 text-xs ${confirmed ? "border-back/40 bg-back/10 text-back" : "border-rule text-paper-3"}`}
      >
        {confirmed
          ? listing?.listedBy && listing.listedBy.toLowerCase() !== take.handle.toLowerCase()
            ? `✓ Confirmed by the creator, signed in with X. Listed by @${listing.listedBy}.`
            : "✓ Confirmed by the creator: they listed this call logged in with X."
          : listing?.listedBy
            ? `Listed by @${listing.listedBy} from a public post. The creator has not confirmed it; a reviewer checked the call is real.`
            : "Listed from a public post. The creator has not confirmed it; a reviewer checked the call is real."}
      </p>
      {profile?.bio && <p className="mt-3 line-clamp-3 text-sm leading-snug text-paper-2">{profile.bio}</p>}
      <dl className="mt-4 grid grid-cols-3 gap-2">
        {stats.map(([k, v]) => (
          <div key={k}>
            <dt className="label">{k}</dt>
            <dd className="num mt-1 text-[15px] text-paper">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs text-paper-3">
        {r.listed} {r.listed === 1 ? "call" : "calls"} on Vouchbook, {r.settled} settled.{" "}
        <Link href={`/creator/${take.handle}`} className="text-paper-2 underline underline-offset-2 hover:text-paper">
          Full record
        </Link>
      </p>
    </section>
  );
}

export { Avatar };
