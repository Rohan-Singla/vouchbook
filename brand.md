# Back the Take: design brief

```
Direction: editorial x betting slip. The creator's call is the headline; the market is the
           small print that makes it binding. Dark, warm, printed-matter feel.
Density:   comfortable on the feed, compact in the trade panel and receipts
Surface:   flat sections separated by hairlines; the only "card" is the slip (trade panel,
           receipt), which has a perforated edge
Type mood: quoted, ledgered, exact
Motion:    crisp, short ease-out; numbers tick, nothing bounces
```

## Palette (dark only)

| Token | Value | Role |
|---|---|---|
| `--ink` | `#0E0D0B` | page background, warm near-black (never `#000`) |
| `--ink-2` | `#171512` | raised surface: slip, inputs |
| `--rule` | `#2A2621` | hairlines, dividers |
| `--paper` | `#EDE6DA` | primary text, warm off-white |
| `--paper-2` | `#A39A8C` | secondary text, labels |
| `--paper-3` | `#6E665B` | tertiary, timestamps |
| `--back` | `#C6F24E` | **Back** side, YES, primary action. The one accent. |
| `--fade` | `#FF6B4A` | **Fade** side, NO. Used only where a side is shown. |

Back and Fade are semantic, not decorative: they never appear outside "which side" contexts.
Everything else is grayscale paper on ink.

## Type

- **Instrument Serif** (italic for quotes): the creator's call, page headlines. Large, tight.
- **Inter Tight**: UI text, labels, buttons. 400 / 500 / 600 only.
- **JetBrains Mono**: every number: prices, odds, stakes, countdowns, addresses. Tabular.

Sizes: 13 / 15 / 20 / 32 / 56. Labels are 11px uppercase mono with letter-spacing 0.08em.

## Do

- Lead every take with the quoted post in serif italic, attributed like a pull quote
  (`@handle · 2h`), then the contract restated in plain mono underneath.
- Show odds as a split bar: Back share vs Fade share, with the creator's own stake marked.
- Use hairline rules and generous left alignment; asymmetric 7/5 split on the take page
  (story left, slip right).
- Receipts look like a printed ticket: perforated edge, mono ledger rows, a stamped outcome.
- Say exact things: "Settles on the mean of 5 one-minute closes, Orca SOL/USDC, ending 00:00 UTC".

## Don't

- No gradients, no glassmorphism, no glow, no violet.
- No uniform rounded cards everywhere. Radius: 2px on inputs and buttons, 0 on sections,
  6px only on the slip.
- No hero metric tiles (big number + tiny label grid).
- No emoji, no rocket copy ("to the moon"), no "revolutionary".
- Do not color anything green/red for profit except the Back/Fade tokens.

Footer on any screen showing price data: "Data by CoinGecko API".
