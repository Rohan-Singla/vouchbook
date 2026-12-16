import { readFile } from "node:fs/promises";
import { claimText, valueText } from "@/lib/market-text";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { idOfSlug } from "@/lib/market-path";
import { fetchTake } from "@/lib/takes";
import { usd, usdObserved, utc } from "@/lib/format";

export const alt = "A market on Vouchbook";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const INK = "#0E0D0B";
const PAPER = "#EDE6DA";
const PAPER_3 = "#6E665B";
const BACK = "#C6F24E";
const FADE = "#FF6B4A";

/** Share card: the quote, the contract, and the result once settled. */
export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const id = idOfSlug((await params).slug);
  const dir = join(process.cwd(), "src/assets/fonts");
  const [serif, mono] = await Promise.all([
    readFile(join(dir, "InstrumentSerif-Italic.ttf")),
    readFile(join(dir, "JetBrainsMono-Regular.ttf")),
  ]);
  const take = Number.isNaN(id) ? null : await fetchTake(id).catch(() => null);

  const quote = take ? take.quote || `${claimText(take)}.` : "Vouchbook";
  const right = take?.resolution ? take.resolution.outcome === take.creatorSide : null;
  const pot = take ? take.backTotal + take.fadeTotal : 0;

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: INK, color: PAPER, padding: 72, fontFamily: "Mono" }}>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 22, color: PAPER_3, letterSpacing: 2 }}>
          <span>{take ? `@${take.handle.toUpperCase()}` : ""}</span>
          <span>VOUCHBOOK</span>
        </div>
        <div style={{ display: "flex", fontFamily: "Serif", fontSize: quote.length > 70 ? 64 : 84, lineHeight: 1.05 }}>“{quote}”</div>
        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", fontSize: 26 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {take && (
              <span style={{ color: PAPER_3 }}>
                {claimText(take)} · {utc(take.deadlineTs)}
              </span>
            )}
            {take && <span>{right === null ? `${pot.toFixed(0)} mUSDC volume · back or fade` : `resolved at ${take.kind === "fear-greed" || take.kind === "outperform" ? valueText(take, take.resolution!.observed) : usdObserved(take.resolution!.observed, take.threshold, take.upper, take.stop)}`}</span>}
          </div>
          {right !== null && (
            <div style={{ display: "flex", border: `4px solid ${right ? BACK : FADE}`, color: right ? BACK : FADE, padding: "10px 22px", fontSize: 34, letterSpacing: 4, transform: "rotate(-3deg)" }}>
              {right ? "CALLED IT" : "MISSED"}
            </div>
          )}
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
