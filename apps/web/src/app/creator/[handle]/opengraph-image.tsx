import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { callText, fetchCreatorCalls, moveText } from "@/lib/calls";

export const alt = "A creator's price-call scorecard on Vouchbook";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const INK = "#0E0D0B";
const PAPER = "#EDE6DA";
const PAPER_3 = "#6E665B";
const BACK = "#C6F24E";
const FADE = "#FF6B4A";

/** Share card: the creator's hit rate on price calls and their latest scored ones. */
export default async function Image({ params }: { params: Promise<{ handle: string }> }) {
  const handle = decodeURIComponent((await params).handle).replace(/^@/, "");
  const dir = join(process.cwd(), "src/assets/fonts");
  const [serif, mono] = await Promise.all([
    readFile(join(dir, "InstrumentSerif-Italic.ttf")),
    readFile(join(dir, "JetBrainsMono-Regular.ttf")),
  ]);
  const data = await fetchCreatorCalls(handle, process.env.API_URL ?? "http://localhost:4000").catch(() => null);
  const s = data?.summary;
  const rate = s?.hitRate != null ? Math.round(s.hitRate * 100) : null;
  const recent = (data?.calls ?? []).filter((c) => c.tone === "serious" && c.result).slice(0, 3);

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: INK, color: PAPER, padding: 72, fontFamily: "Mono" }}>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 22, color: PAPER_3, letterSpacing: 2 }}>
          <span>PRICE CALL SCORECARD</span>
          <span>VOUCHBOOK</span>
        </div>
        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between" }}>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <span style={{ fontFamily: "Serif", fontSize: 96, lineHeight: 1 }}>@{handle}</span>
            <span style={{ fontSize: 28, color: PAPER_3, marginTop: 16 }}>
              {s?.scored ? `${s.hits} of ${s.scored} calls came true` : "no scored calls yet"}
            </span>
          </div>
          <span style={{ fontSize: 150, lineHeight: 1, color: rate === null ? PAPER_3 : rate >= 50 ? BACK : FADE }}>{rate === null ? "n/a" : `${rate}%`}</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: 24 }}>
          {recent.map((c) => (
            <div key={c.id} style={{ display: "flex", justifyContent: "space-between" }}>
              <span>
                {callText(c)} {moveText(c) ? `(${moveText(c)})` : ""}
              </span>
              <span style={{ color: c.result === "hit" ? BACK : FADE, letterSpacing: 3 }}>{c.result === "hit" ? "HIT" : "MISS"}</span>
            </div>
          ))}
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: "Serif", data: serif, style: "italic", weight: 400 },
        { name: "Mono", data: mono, style: "normal", weight: 400 },
      ],
    },
  );
}
