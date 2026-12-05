//! Vouchbook exchange: an order book whose matching happens off chain and whose settlement
//! happens here, in the style of Polymarket's CTF Exchange.
//!
//! Traders deposit mUSDC once and then sign orders as plain text messages. The operator (our
//! matcher) pairs orders and submits each pair to `settle_match`; the program checks both
//! signatures, both limits and both remaining sizes before it moves anything. The operator can
//! choose which orders to match, but cannot trade for anyone or at a worse price than they signed.
//!
//! One Yes share plus one No share is always backed by exactly 1 mUSDC in the vault, so a market
//! can always pay out. Positions are balances in a `Position` account, not tokens.

use anchor_lang::prelude::*;
use anchor_lang::solana_program::instruction::{AccountMeta, Instruction};
use anchor_lang::solana_program::program::{invoke, invoke_signed};
use take_registry::{Outcome as RegistryOutcome, Side as RegistrySide, Take, TakeStatus};

declare_id!("5PHVkeXQ2LofzNsxaKBTFAiRb1jGYaTFq8eSGoQTtinD");

pub const TOKEN_PROGRAM_ID: Pubkey = pubkey!("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
pub const ED25519_PROGRAM_ID: Pubkey = pubkey!("Ed25519SigVerify111111111111111111111111111");
/// Prices are in basis points of 1 mUSDC: 6200 is 0.62.
pub const BPS: u64 = 10_000;
pub const MAX_FEE_BPS: u16 = 1_000;

#[program]
pub mod vouch_exchange {
    use super::*;

    /// `vault` is a token account for `mint` owned by the config PDA, created beforehand
    /// (for example as the config PDA's associated token account).
    pub fn init_config(ctx: Context<InitConfig>, operator: Pubkey, taker_fee_bps: u16) -> Result<()> {
        require!(taker_fee_bps <= MAX_FEE_BPS, ExchangeError::FeeTooHigh);
        let (mint, owner) = token_account_mint_owner(&ctx.accounts.vault.to_account_info())?;
        require_keys_eq!(mint, ctx.accounts.mint.key(), ExchangeError::WrongVault);
        require_keys_eq!(owner, ctx.accounts.config.key(), ExchangeError::WrongVault);
        let config = &mut ctx.accounts.config;
        config.admin = ctx.accounts.admin.key();
        config.operator = operator;
        config.mint = ctx.accounts.mint.key();
        config.vault = ctx.accounts.vault.key();
        config.taker_fee_bps = taker_fee_bps;
        config.platform_fees = 0;
        config.bump = ctx.bumps.config;
        Ok(())
    }

    pub fn update_config(ctx: Context<UpdateConfig>, operator: Pubkey, taker_fee_bps: u16) -> Result<()> {
        require!(taker_fee_bps <= MAX_FEE_BPS, ExchangeError::FeeTooHigh);
        let config = &mut ctx.accounts.config;
        config.operator = operator;
        config.taker_fee_bps = taker_fee_bps;
        Ok(())
    }

    pub fn deposit(ctx: Context<Deposit>, amount: u64) -> Result<()> {
        require!(amount > 0, ExchangeError::ZeroAmount);
        let t = &ctx.accounts;
        invoke(
            &token_transfer(t.source.key(), t.vault.key(), t.owner.key(), amount),
            &[t.source.to_account_info(), t.vault.to_account_info(), t.owner.to_account_info()],
        )?;
        let trader = &mut ctx.accounts.trader;
        if trader.owner == Pubkey::default() {
            trader.owner = ctx.accounts.owner.key();
            trader.bump = ctx.bumps.trader;
        }
        trader.balance = trader.balance.checked_add(amount).ok_or(ExchangeError::Overflow)?;
        emit!(Deposited { owner: trader.owner, amount, balance: trader.balance });
        Ok(())
    }

    pub fn withdraw(ctx: Context<Withdraw>, amount: u64) -> Result<()> {
        require!(amount > 0, ExchangeError::ZeroAmount);
        let trader = &mut ctx.accounts.trader;
        trader.balance = trader.balance.checked_sub(amount).ok_or(ExchangeError::InsufficientBalance)?;
        let balance = trader.balance;
        let t = &ctx.accounts;
        invoke_signed(
            &token_transfer(t.vault.key(), t.destination.key(), t.config.key(), amount),
            &[t.vault.to_account_info(), t.destination.to_account_info(), t.config.to_account_info()],
            &[&[b"config", &[t.config.bump]]],
        )?;
        emit!(Withdrawn { owner: t.owner.key(), amount, balance });
        Ok(())
    }

    /// Created before the take is registered: the registry records this account as the take's
    /// market. Orders rest until `auction_end_ts`, trade live until `trading_end_ts`.
    pub fn create_market(ctx: Context<CreateMarket>, take_id: u64, auction_end_ts: i64, trading_end_ts: i64) -> Result<()> {
        require!(trading_end_ts > auction_end_ts, ExchangeError::InvalidTimes);
        let market = &mut ctx.accounts.market;
        market.take_id = take_id;
        market.phase = Phase::Auction;
        market.outcome = None;
        market.auction_end_ts = auction_end_ts;
        market.trading_end_ts = trading_end_ts;
        market.bump = ctx.bumps.market;
        emit!(MarketCreated { market: market.key(), take_id, auction_end_ts, trading_end_ts });
        Ok(())
    }

    /// After the opening auction has been settled (or found to meet the minimum), the market
    /// trades continuously.
    pub fn open_live(ctx: Context<OperatorMarket>) -> Result<()> {
        let market = &mut ctx.accounts.market;
        require!(market.phase == Phase::Auction, ExchangeError::WrongPhase);
        require!(Clock::get()?.unix_timestamp >= market.auction_end_ts, ExchangeError::WrongPhase);
        market.phase = Phase::Live;
        emit!(MarketOpened { market: market.key(), pairs: market.pairs });
        Ok(())
    }

    /// Settle `fill` shares between two signed orders. `price_bps` is the price of the taker's
    /// outcome. Each order's signature is checked once, on its first fill: the transaction must
    /// carry an Ed25519 program instruction that verified the owner's signature over the order's
    /// text. Later fills match the order by the hash stored in its fill account.
    pub fn settle_match(ctx: Context<SettleMatch>, taker: Order, maker: Order, fill: u64, price_bps: u16) -> Result<()> {
        require!(fill > 0, ExchangeError::ZeroAmount);
        require!(price_bps > 0 && (price_bps as u64) < BPS, ExchangeError::BadPrice);
        require_keys_neq!(taker.owner, maker.owner, ExchangeError::SelfTrade);
        let now = Clock::get()?.unix_timestamp;
        let market_key = ctx.accounts.market.key();

        let ix_sysvar = ctx.accounts.instructions.to_account_info();
        check_order(&mut ctx.accounts.taker_fill, &taker, &market_key, fill, now, &ix_sysvar, ctx.bumps.taker_fill)?;
        check_order(&mut ctx.accounts.maker_fill, &maker, &market_key, fill, now, &ix_sysvar, ctx.bumps.maker_fill)?;

        let market = &mut ctx.accounts.market;
        let auction = match market.phase {
            Phase::Auction => {
                require!(now >= market.auction_end_ts, ExchangeError::WrongPhase);
                true
            }
            Phase::Live => {
                require!(now < market.trading_end_ts, ExchangeError::TradingClosed);
                false
            }
            _ => return err!(ExchangeError::WrongPhase),
        };

        let p = price_bps as u64;
        let q = fill;
        let kind = match_kind(&taker, &maker)?;
        require!(!auction || kind == MatchKind::Mint, ExchangeError::AuctionMintOnly);

        let tu = &mut ctx.accounts.taker_trader;
        let mu = &mut ctx.accounts.maker_trader;
        let tp = &mut ctx.accounts.taker_position;
        let mp = &mut ctx.accounts.maker_position;
        init_position(tp, market_key, taker.owner, ctx.bumps.taker_position);
        init_position(mp, market_key, maker.owner, ctx.bumps.maker_position);

        // What the taker pays (buy) or receives (sell) for its side, before the fee.
        let taker_notional;
        match kind {
            MatchKind::Normal => {
                // Same outcome, one buys and one sells, both at p.
                let (buy, sell) = if taker.side == OrderSide::Buy { (&taker, &maker) } else { (&maker, &taker) };
                require!(buy.price_bps as u64 >= p && sell.price_bps as u64 <= p, ExchangeError::PriceOutsideLimit);
                let x = mul_bps(q, p, false)?;
                taker_notional = x;
                let (bu, su, bp, sp) = if taker.side == OrderSide::Buy {
                    (&mut *tu, &mut *mu, &mut *tp, &mut *mp)
                } else {
                    (&mut *mu, &mut *tu, &mut *mp, &mut *tp)
                };
                bu.balance = bu.balance.checked_sub(x).ok_or(ExchangeError::InsufficientBalance)?;
                su.balance = su.balance.checked_add(x).ok_or(ExchangeError::Overflow)?;
                *sp.shares_mut(sell.outcome) = sp.shares(sell.outcome).checked_sub(q).ok_or(ExchangeError::InsufficientShares)?;
                *bp.shares_mut(buy.outcome) = bp.shares(buy.outcome).checked_add(q).ok_or(ExchangeError::Overflow)?;
            }
            MatchKind::Mint => {
                // Both buy, opposite outcomes; together they pay exactly 1 per pair.
                require!(taker.price_bps as u64 >= p && maker.price_bps as u64 >= BPS - p, ExchangeError::PriceOutsideLimit);
                let a = mul_bps(q, p, true)?;
                taker_notional = a;
                tu.balance = tu.balance.checked_sub(a).ok_or(ExchangeError::InsufficientBalance)?;
                mu.balance = mu.balance.checked_sub(q - a).ok_or(ExchangeError::InsufficientBalance)?;
                *tp.shares_mut(taker.outcome) = tp.shares(taker.outcome).checked_add(q).ok_or(ExchangeError::Overflow)?;
                *mp.shares_mut(maker.outcome) = mp.shares(maker.outcome).checked_add(q).ok_or(ExchangeError::Overflow)?;
                market.pairs = market.pairs.checked_add(q).ok_or(ExchangeError::Overflow)?;
                if auction {
                    *tp.auction_mut(taker.outcome) += q;
                    *mp.auction_mut(maker.outcome) += q;
                    *market.auction_mut(taker.outcome) += q;
                    *market.auction_mut(maker.outcome) += q;
                }
            }
            MatchKind::Merge => {
                // Both sell, opposite outcomes; the pair is destroyed and its 1 mUSDC split.
                require!(taker.price_bps as u64 <= p && maker.price_bps as u64 <= BPS - p, ExchangeError::PriceOutsideLimit);
                let a = mul_bps(q, p, false)?;
                taker_notional = a;
                *tp.shares_mut(taker.outcome) = tp.shares(taker.outcome).checked_sub(q).ok_or(ExchangeError::InsufficientShares)?;
                *mp.shares_mut(maker.outcome) = mp.shares(maker.outcome).checked_sub(q).ok_or(ExchangeError::InsufficientShares)?;
                tu.balance = tu.balance.checked_add(a).ok_or(ExchangeError::Overflow)?;
                mu.balance = mu.balance.checked_add(q - a).ok_or(ExchangeError::Overflow)?;
                market.pairs = market.pairs.checked_sub(q).ok_or(ExchangeError::Overflow)?;
            }
        }

        // Live trades: the taker pays the fee into the market, split with the platform at
        // resolution. Settling never writes the shared config, so markets settle in parallel.
        let fee = if auction { 0 } else { mul_bps(taker_notional, ctx.accounts.config.taker_fee_bps as u64, false)? };
        if fee > 0 {
            tu.balance = tu.balance.checked_sub(fee).ok_or(ExchangeError::InsufficientBalance)?;
            market.fee_pot = market.fee_pot.checked_add(fee).ok_or(ExchangeError::Overflow)?;
        }
        let traded = if auction { q } else { taker_notional };
        market.volume = market.volume.checked_add(traded).ok_or(ExchangeError::Overflow)?;

        ctx.accounts.taker_fill.filled += fill;
        ctx.accounts.maker_fill.filled += fill;
        emit!(OrderMatched {
            market: market_key,
            kind,
            auction,
            taker: taker.owner,
            taker_nonce: taker.nonce,
            taker_side: taker.side,
            taker_outcome: taker.outcome,
            maker: maker.owner,
            maker_nonce: maker.nonce,
            maker_side: maker.side,
            maker_outcome: maker.outcome,
            fill,
            price_bps,
            taker_notional,
            fee,
            taker_balance: ctx.accounts.taker_trader.balance,
            maker_balance: ctx.accounts.maker_trader.balance,
        });
        Ok(())
    }

    /// Permanently cancels one order, whatever the matcher does.
    pub fn cancel_order(ctx: Context<CancelOrder>, nonce: u64) -> Result<()> {
        let f = &mut ctx.accounts.fill;
        if f.owner == Pubkey::default() {
            f.owner = ctx.accounts.owner.key();
            f.nonce = nonce;
            f.bump = ctx.bumps.fill;
        }
        f.cancelled = true;
        emit!(OrderCancelled { owner: f.owner, nonce });
        Ok(())
    }

    /// Reads the registry's verdict. Anyone can call it once the take is settled there.
    pub fn resolve_market(ctx: Context<ResolveMarket>) -> Result<()> {
        let take = &ctx.accounts.take;
        let market = &mut ctx.accounts.market;
        require!(market.phase == Phase::Auction || market.phase == Phase::Live, ExchangeError::WrongPhase);
        require!(take.id == market.take_id, ExchangeError::WrongTake);

        // Half the market's fees to the platform, half to the pot for the creator and winners.
        let platform = market.fee_pot / 2;
        ctx.accounts.config.platform_fees = ctx.accounts.config.platform_fees.checked_add(platform).ok_or(ExchangeError::Overflow)?;
        let pot = market.fee_pot - platform;
        match (take.status, take.resolution.as_ref()) {
            (TakeStatus::Resolved, Some(r)) => {
                let outcome = match r.outcome {
                    RegistryOutcome::Yes => Outcome::Yes,
                    RegistryOutcome::No => Outcome::No,
                };
                let creator_side = match take.creator_side {
                    RegistrySide::Yes => Outcome::Yes,
                    RegistrySide::No => Outcome::No,
                };
                market.phase = Phase::Resolved;
                market.outcome = Some(outcome);
                // Right call: half the pot to the creator's linked wallet. Otherwise all of it
                // goes to the pre-market winners.
                if outcome == creator_side && take.creator_wallet.is_some() {
                    market.creator = take.creator_wallet;
                    market.creator_cut = pot / 2;
                }
                market.winners_cut = pot - market.creator_cut;
                if market.auction(outcome) == 0 {
                    // Nobody to share it with (the market never had an auction).
                    ctx.accounts.config.platform_fees += market.winners_cut;
                    market.winners_cut = 0;
                }
            }
            (TakeStatus::Refunded | TakeStatus::Void | TakeStatus::Cancelled, _) => {
                market.phase = Phase::Void;
                market.winners_cut = pot;
                if market.auction_yes + market.auction_no == 0 {
                    ctx.accounts.config.platform_fees += pot;
                    market.winners_cut = 0;
                }
            }
            _ => return err!(ExchangeError::NotSettledYet),
        }
        market.fee_pot = 0;
        emit!(MarketResolved {
            market: market.key(),
            void: market.phase == Phase::Void,
            outcome: market.outcome,
            creator_cut: market.creator_cut,
            winners_cut: market.winners_cut,
        });
        Ok(())
    }

    /// Winning shares pay 1 mUSDC each (a void market pays 0.5 per share), plus this position's
    /// share of the pot for pre-market winners. Paid into the trader's exchange balance.
    pub fn redeem(ctx: Context<Redeem>) -> Result<()> {
        let market = &ctx.accounts.market;
        let pos = &mut ctx.accounts.position;
        let (payout, auction_mine, auction_total) = match market.phase {
            Phase::Resolved => {
                let o = market.outcome.ok_or(ExchangeError::WrongPhase)?;
                (pos.shares(o), pos.auction(o), market.auction(o))
            }
            Phase::Void => ((pos.yes + pos.no) / 2, pos.auction_yes + pos.auction_no, market.auction_yes + market.auction_no),
            _ => return err!(ExchangeError::WrongPhase),
        };
        let bonus = if auction_total == 0 {
            0
        } else {
            ((market.winners_cut as u128) * (auction_mine as u128) / (auction_total as u128)) as u64
        };
        pos.yes = 0;
        pos.no = 0;
        pos.auction_yes = 0;
        pos.auction_no = 0;
        let trader = &mut ctx.accounts.trader;
        if trader.owner == Pubkey::default() {
            trader.owner = ctx.accounts.owner.key();
            trader.bump = ctx.bumps.trader;
        }
        trader.balance = trader.balance.checked_add(payout + bonus).ok_or(ExchangeError::Overflow)?;
        emit!(Redeemed { market: market.key(), owner: trader.owner, payout, bonus, balance: trader.balance });
        Ok(())
    }

    /// The creator's half of the pot, for a right call, into the linked wallet's exchange balance.
    pub fn claim_creator_fee(ctx: Context<ClaimCreatorFee>) -> Result<()> {
        let market = &mut ctx.accounts.market;
        require!(market.creator == Some(ctx.accounts.creator.key()), ExchangeError::NotTheCreator);
        let amount = market.creator_cut;
        require!(amount > 0, ExchangeError::ZeroAmount);
        market.creator_cut = 0;
        let trader = &mut ctx.accounts.trader;
        if trader.owner == Pubkey::default() {
            trader.owner = ctx.accounts.creator.key();
            trader.bump = ctx.bumps.trader;
        }
        trader.balance = trader.balance.checked_add(amount).ok_or(ExchangeError::Overflow)?;
        emit!(CreatorFeeClaimed { market: market.key(), creator: trader.owner, amount });
        Ok(())
    }

    /// Moves accrued platform fees into the admin's exchange balance.
    pub fn collect_platform_fees(ctx: Context<CollectPlatformFees>) -> Result<()> {
        let amount = ctx.accounts.config.platform_fees;
        ctx.accounts.config.platform_fees = 0;
        let trader = &mut ctx.accounts.trader;
        if trader.owner == Pubkey::default() {
            trader.owner = ctx.accounts.admin.key();
            trader.bump = ctx.bumps.trader;
        }
        trader.balance = trader.balance.checked_add(amount).ok_or(ExchangeError::Overflow)?;
        Ok(())
    }
}

// ---------- orders ----------

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum OrderSide {
    Buy,
    Sell,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum Outcome {
    Yes,
    No,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug)]
pub enum MatchKind {
    /// A buy and a sell of the same outcome: shares one way, mUSDC the other.
    Normal,
    /// A buy of Yes and a buy of No: a new pair is created.
    Mint,
    /// A sell of Yes and a sell of No: the pair is destroyed.
    Merge,
}

/// A signed order. The market is the account it is settled against; it is part of the signed
/// text, so an order cannot be replayed on another market.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug)]
pub struct Order {
    pub owner: Pubkey,
    pub side: OrderSide,
    pub outcome: Outcome,
    /// Limit: the most a buy pays, the least a sell accepts, per share.
    pub price_bps: u16,
    /// Shares, 6 decimals (1_000_000 is one share, which pays 1 mUSDC if it wins).
    pub size: u64,
    /// Unique per owner; identifies the order's fill account.
    pub nonce: u64,
    /// Unix seconds after which it no longer fills.
    pub expiry: i64,
}

/// The exact text the wallet signs. Wallets show it to the user as is.
pub fn order_message(order: &Order, market: &Pubkey) -> String {
    let side = if order.side == OrderSide::Buy { "buy" } else { "sell" };
    let outcome = if order.outcome == Outcome::Yes { "yes" } else { "no" };
    format!(
        "Vouchbook order\nmarket {}\n{} {}.{:06} {} at 0.{:04}\nnonce {} expires {}",
        market,
        side,
        order.size / 1_000_000,
        order.size % 1_000_000,
        outcome,
        order.price_bps,
        order.nonce,
        order.expiry
    )
}

pub fn match_kind(taker: &Order, maker: &Order) -> Result<MatchKind> {
    Ok(match (taker.outcome == maker.outcome, taker.side, maker.side) {
        (true, a, b) if a != b => MatchKind::Normal,
        (false, OrderSide::Buy, OrderSide::Buy) => MatchKind::Mint,
        (false, OrderSide::Sell, OrderSide::Sell) => MatchKind::Merge,
        _ => return err!(ExchangeError::OrdersDoNotCross),
    })
}

/// q * bps / 10_000, rounded down or up.
fn mul_bps(q: u64, bps: u64, round_up: bool) -> Result<u64> {
    let n = (q as u128) * (bps as u128);
    let v = if round_up { n.div_ceil(BPS as u128) } else { n / BPS as u128 };
    u64::try_from(v).map_err(|_| error!(ExchangeError::Overflow))
}

fn check_order(
    f: &mut Account<OrderFill>,
    order: &Order,
    market: &Pubkey,
    fill: u64,
    now: i64,
    ix_sysvar: &AccountInfo,
    bump: u8,
) -> Result<()> {
    require!(order.price_bps > 0 && (order.price_bps as u64) < BPS, ExchangeError::BadPrice);
    require!(now < order.expiry, ExchangeError::OrderExpired);
    let msg = order_message(order, market);
    let hash = solana_sha256_hasher::hash(msg.as_bytes()).to_bytes();
    if f.owner == Pubkey::default() {
        // First fill: the signature must be in this transaction.
        require!(signed_in_tx(ix_sysvar, &order.owner, msg.as_bytes())?, ExchangeError::MissingSignature);
        f.owner = order.owner;
        f.nonce = order.nonce;
        f.order_hash = hash;
        f.bump = bump;
    } else if f.order_hash == [0u8; 32] {
        // Cancelled on chain before it was ever filled.
        return err!(ExchangeError::OrderCancelled);
    } else {
        require!(f.order_hash == hash, ExchangeError::NonceReused);
    }
    require!(!f.cancelled, ExchangeError::OrderCancelled);
    let filled = f.filled.checked_add(fill).ok_or(ExchangeError::Overflow)?;
    require!(filled <= order.size, ExchangeError::Overfill);
    Ok(())
}

/// Whether an Ed25519 program instruction in this transaction verified `owner`'s signature over
/// `msg`. The runtime rejects the whole transaction if any such signature is invalid, so finding
/// the entry is enough. Only entries whose data sits inside the Ed25519 instruction itself count.
fn signed_in_tx(ix_sysvar: &AccountInfo, owner: &Pubkey, msg: &[u8]) -> Result<bool> {
    let count = {
        let data = ix_sysvar.try_borrow_data()?;
        require!(data.len() >= 2, ExchangeError::MissingSignature);
        u16::from_le_bytes([data[0], data[1]]) as usize
    };
    for i in 0..count {
        let ix = solana_instructions_sysvar::load_instruction_at_checked(i, ix_sysvar)?;
        if ix.program_id != ED25519_PROGRAM_ID || ix.data.len() < 2 {
            continue;
        }
        let d = &ix.data;
        let n = d[0] as usize;
        for s in 0..n {
            let o = 2 + s * 14;
            if d.len() < o + 14 {
                break;
            }
            let u = |k: usize| u16::from_le_bytes([d[o + k], d[o + k + 1]]) as usize;
            let (pk_off, pk_ix, msg_off, msg_len, msg_ix, sig_ix) = (u(4), u(6), u(8), u(10), u(12), u(2));
            if pk_ix != u16::MAX as usize || msg_ix != u16::MAX as usize || sig_ix != u16::MAX as usize {
                continue;
            }
            if d.len() < pk_off + 32 || d.len() < msg_off + msg_len {
                continue;
            }
            if &d[pk_off..pk_off + 32] == owner.as_ref() && &d[msg_off..msg_off + msg_len] == msg {
                return Ok(true);
            }
        }
    }
    Ok(false)
}

fn init_position(p: &mut Account<Position>, market: Pubkey, owner: Pubkey, bump: u8) {
    if p.owner == Pubkey::default() {
        p.market = market;
        p.owner = owner;
        p.bump = bump;
    }
}

/// SPL Token `Transfer` (instruction 3).
fn token_transfer(source: Pubkey, destination: Pubkey, authority: Pubkey, amount: u64) -> Instruction {
    let mut data = vec![3u8];
    data.extend_from_slice(&amount.to_le_bytes());
    Instruction {
        program_id: TOKEN_PROGRAM_ID,
        accounts: vec![
            AccountMeta::new(source, false),
            AccountMeta::new(destination, false),
            AccountMeta::new_readonly(authority, true),
        ],
        data,
    }
}

/// Mint and owner of an SPL Token account (the first 64 bytes of its layout).
fn token_account_mint_owner(acc: &AccountInfo) -> Result<(Pubkey, Pubkey)> {
    require_keys_eq!(*acc.owner, TOKEN_PROGRAM_ID, ExchangeError::WrongVault);
    let data = acc.try_borrow_data()?;
    require!(data.len() == 165, ExchangeError::WrongVault);
    let mint = Pubkey::try_from(&data[0..32]).map_err(|_| error!(ExchangeError::WrongVault))?;
    let owner = Pubkey::try_from(&data[32..64]).map_err(|_| error!(ExchangeError::WrongVault))?;
    Ok((mint, owner))
}

// ---------- accounts ----------

#[derive(Accounts)]
pub struct InitConfig<'info> {
    #[account(init, payer = admin, space = 8 + Config::INIT_SPACE, seeds = [b"config"], bump)]
    pub config: Account<'info, Config>,
    /// CHECK: the collateral mint; the vault is checked against it.
    pub mint: UncheckedAccount<'info>,
    /// CHECK: checked in the handler (token account for `mint`, owned by `config`).
    pub vault: UncheckedAccount<'info>,
    #[account(mut)]
    pub admin: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct UpdateConfig<'info> {
    #[account(mut, seeds = [b"config"], bump = config.bump, has_one = admin)]
    pub config: Account<'info, Config>,
    pub admin: Signer<'info>,
}

#[derive(Accounts)]
pub struct Deposit<'info> {
    #[account(seeds = [b"config"], bump = config.bump, has_one = vault)]
    pub config: Account<'info, Config>,
    #[account(
        init_if_needed,
        payer = owner,
        space = 8 + Trader::INIT_SPACE,
        seeds = [b"trader", owner.key().as_ref()],
        bump
    )]
    pub trader: Account<'info, Trader>,
    /// CHECK: the owner's mUSDC token account; the token program checks it and its authority.
    #[account(mut)]
    pub source: UncheckedAccount<'info>,
    /// CHECK: equals config.vault.
    #[account(mut)]
    pub vault: UncheckedAccount<'info>,
    #[account(mut)]
    pub owner: Signer<'info>,
    /// CHECK: the SPL Token program.
    #[account(address = TOKEN_PROGRAM_ID)]
    pub token_program: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Withdraw<'info> {
    #[account(seeds = [b"config"], bump = config.bump, has_one = vault)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [b"trader", owner.key().as_ref()], bump = trader.bump, has_one = owner)]
    pub trader: Account<'info, Trader>,
    /// CHECK: any mUSDC token account the owner chooses; the token program checks the mint.
    #[account(mut)]
    pub destination: UncheckedAccount<'info>,
    /// CHECK: equals config.vault.
    #[account(mut)]
    pub vault: UncheckedAccount<'info>,
    pub owner: Signer<'info>,
    /// CHECK: the SPL Token program.
    #[account(address = TOKEN_PROGRAM_ID)]
    pub token_program: UncheckedAccount<'info>,
}

#[derive(Accounts)]
#[instruction(take_id: u64)]
pub struct CreateMarket<'info> {
    #[account(seeds = [b"config"], bump = config.bump, has_one = operator)]
    pub config: Account<'info, Config>,
    #[account(
        init,
        payer = operator,
        space = 8 + Market::INIT_SPACE,
        seeds = [b"market", take_id.to_le_bytes().as_ref()],
        bump
    )]
    pub market: Account<'info, Market>,
    #[account(mut)]
    pub operator: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct OperatorMarket<'info> {
    #[account(seeds = [b"config"], bump = config.bump, has_one = operator)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [b"market", market.take_id.to_le_bytes().as_ref()], bump = market.bump)]
    pub market: Account<'info, Market>,
    pub operator: Signer<'info>,
}

#[derive(Accounts)]
#[instruction(taker: Order, maker: Order)]
pub struct SettleMatch<'info> {
    #[account(seeds = [b"config"], bump = config.bump, has_one = operator)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [b"market", market.take_id.to_le_bytes().as_ref()], bump = market.bump)]
    pub market: Account<'info, Market>,
    #[account(mut)]
    pub operator: Signer<'info>,
    #[account(mut, seeds = [b"trader", taker.owner.as_ref()], bump = taker_trader.bump)]
    pub taker_trader: Account<'info, Trader>,
    #[account(mut, seeds = [b"trader", maker.owner.as_ref()], bump = maker_trader.bump)]
    pub maker_trader: Account<'info, Trader>,
    #[account(
        init_if_needed,
        payer = operator,
        space = 8 + Position::INIT_SPACE,
        seeds = [b"position", market.key().as_ref(), taker.owner.as_ref()],
        bump
    )]
    pub taker_position: Account<'info, Position>,
    #[account(
        init_if_needed,
        payer = operator,
        space = 8 + Position::INIT_SPACE,
        seeds = [b"position", market.key().as_ref(), maker.owner.as_ref()],
        bump
    )]
    pub maker_position: Account<'info, Position>,
    #[account(
        init_if_needed,
        payer = operator,
        space = 8 + OrderFill::INIT_SPACE,
        seeds = [b"fill", taker.owner.as_ref(), taker.nonce.to_le_bytes().as_ref()],
        bump
    )]
    pub taker_fill: Account<'info, OrderFill>,
    #[account(
        init_if_needed,
        payer = operator,
        space = 8 + OrderFill::INIT_SPACE,
        seeds = [b"fill", maker.owner.as_ref(), maker.nonce.to_le_bytes().as_ref()],
        bump
    )]
    pub maker_fill: Account<'info, OrderFill>,
    /// CHECK: the instructions sysvar, read for Ed25519 signature checks.
    #[account(address = solana_instructions_sysvar::ID)]
    pub instructions: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(nonce: u64)]
pub struct CancelOrder<'info> {
    #[account(
        init_if_needed,
        payer = owner,
        space = 8 + OrderFill::INIT_SPACE,
        seeds = [b"fill", owner.key().as_ref(), nonce.to_le_bytes().as_ref()],
        bump
    )]
    pub fill: Account<'info, OrderFill>,
    #[account(mut)]
    pub owner: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ResolveMarket<'info> {
    #[account(mut, seeds = [b"config"], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [b"market", market.take_id.to_le_bytes().as_ref()], bump = market.bump)]
    pub market: Account<'info, Market>,
    /// The registry's record of this market's take.
    #[account(constraint = take.bet_vault == market.key() @ ExchangeError::WrongTake)]
    pub take: Account<'info, Take>,
}

#[derive(Accounts)]
pub struct Redeem<'info> {
    #[account(seeds = [b"market", market.take_id.to_le_bytes().as_ref()], bump = market.bump)]
    pub market: Account<'info, Market>,
    #[account(mut, seeds = [b"position", market.key().as_ref(), owner.key().as_ref()], bump = position.bump)]
    pub position: Account<'info, Position>,
    #[account(
        init_if_needed,
        payer = owner,
        space = 8 + Trader::INIT_SPACE,
        seeds = [b"trader", owner.key().as_ref()],
        bump
    )]
    pub trader: Account<'info, Trader>,
    #[account(mut)]
    pub owner: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ClaimCreatorFee<'info> {
    #[account(mut, seeds = [b"market", market.take_id.to_le_bytes().as_ref()], bump = market.bump)]
    pub market: Account<'info, Market>,
    #[account(
        init_if_needed,
        payer = creator,
        space = 8 + Trader::INIT_SPACE,
        seeds = [b"trader", creator.key().as_ref()],
        bump
    )]
    pub trader: Account<'info, Trader>,
    #[account(mut)]
    pub creator: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct CollectPlatformFees<'info> {
    #[account(mut, seeds = [b"config"], bump = config.bump, has_one = admin)]
    pub config: Account<'info, Config>,
    #[account(
        init_if_needed,
        payer = admin,
        space = 8 + Trader::INIT_SPACE,
        seeds = [b"trader", admin.key().as_ref()],
        bump
    )]
    pub trader: Account<'info, Trader>,
    #[account(mut)]
    pub admin: Signer<'info>,
    pub system_program: Program<'info, System>,
}

// ---------- state ----------

#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    /// Creates markets and settles matches (the matcher and keeper).
    pub operator: Pubkey,
    pub mint: Pubkey,
    pub vault: Pubkey,
    /// Charged to the taker on live trades; half to the platform, half to the market's pot.
    pub taker_fee_bps: u16,
    pub platform_fees: u64,
    pub bump: u8,
}

/// A trader's free mUSDC inside the exchange.
#[account]
#[derive(InitSpace)]
pub struct Trader {
    pub owner: Pubkey,
    pub balance: u64,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum Phase {
    /// Orders rest until the pre-market ends; then the opening auction settles (mints only).
    Auction,
    Live,
    Resolved,
    /// Refunded, void or cancelled in the registry: every share pays 0.5.
    Void,
}

#[account]
#[derive(InitSpace)]
pub struct Market {
    pub take_id: u64,
    pub phase: Phase,
    pub outcome: Option<Outcome>,
    pub auction_end_ts: i64,
    pub trading_end_ts: i64,
    /// Outstanding Yes/No pairs, each backed by 1 mUSDC.
    pub pairs: u64,
    /// mUSDC traded (taker side for live trades, pairs for the auction).
    pub volume: u64,
    /// Taker fees so far; at resolution half go to the platform, half to the creator and winners.
    pub fee_pot: u64,
    /// Shares bought in the opening auction, per outcome: the pot is shared pro rata to these.
    pub auction_yes: u64,
    pub auction_no: u64,
    pub creator: Option<Pubkey>,
    pub creator_cut: u64,
    pub winners_cut: u64,
    pub bump: u8,
}

impl Market {
    pub fn auction(&self, o: Outcome) -> u64 {
        if o == Outcome::Yes { self.auction_yes } else { self.auction_no }
    }
    fn auction_mut(&mut self, o: Outcome) -> &mut u64 {
        if o == Outcome::Yes { &mut self.auction_yes } else { &mut self.auction_no }
    }
}

#[account]
#[derive(InitSpace)]
pub struct Position {
    pub market: Pubkey,
    pub owner: Pubkey,
    pub yes: u64,
    pub no: u64,
    pub auction_yes: u64,
    pub auction_no: u64,
    pub bump: u8,
}

impl Position {
    pub fn shares(&self, o: Outcome) -> u64 {
        if o == Outcome::Yes { self.yes } else { self.no }
    }
    fn shares_mut(&mut self, o: Outcome) -> &mut u64 {
        if o == Outcome::Yes { &mut self.yes } else { &mut self.no }
    }
    pub fn auction(&self, o: Outcome) -> u64 {
        if o == Outcome::Yes { self.auction_yes } else { self.auction_no }
    }
    fn auction_mut(&mut self, o: Outcome) -> &mut u64 {
        if o == Outcome::Yes { &mut self.auction_yes } else { &mut self.auction_no }
    }
}

/// How much of one order has filled. Created on its first fill (or an on-chain cancel).
#[account]
#[derive(InitSpace)]
pub struct OrderFill {
    pub owner: Pubkey,
    pub nonce: u64,
    /// sha256 of the signed order text; later fills must be the same order.
    pub order_hash: [u8; 32],
    pub filled: u64,
    pub cancelled: bool,
    pub bump: u8,
}

// ---------- events / errors ----------

#[event]
pub struct Deposited {
    pub owner: Pubkey,
    pub amount: u64,
    pub balance: u64,
}

#[event]
pub struct Withdrawn {
    pub owner: Pubkey,
    pub amount: u64,
    pub balance: u64,
}

#[event]
pub struct MarketCreated {
    pub market: Pubkey,
    pub take_id: u64,
    pub auction_end_ts: i64,
    pub trading_end_ts: i64,
}

#[event]
pub struct MarketOpened {
    pub market: Pubkey,
    pub pairs: u64,
}

#[event]
pub struct OrderMatched {
    pub market: Pubkey,
    pub kind: MatchKind,
    pub auction: bool,
    pub taker: Pubkey,
    pub taker_nonce: u64,
    pub taker_side: OrderSide,
    pub taker_outcome: Outcome,
    pub maker: Pubkey,
    pub maker_nonce: u64,
    pub maker_side: OrderSide,
    pub maker_outcome: Outcome,
    pub fill: u64,
    /// Price of the taker's outcome.
    pub price_bps: u16,
    pub taker_notional: u64,
    pub fee: u64,
    pub taker_balance: u64,
    pub maker_balance: u64,
}

#[event]
pub struct OrderCancelled {
    pub owner: Pubkey,
    pub nonce: u64,
}

#[event]
pub struct MarketResolved {
    pub market: Pubkey,
    pub void: bool,
    pub outcome: Option<Outcome>,
    pub creator_cut: u64,
    pub winners_cut: u64,
}

#[event]
pub struct Redeemed {
    pub market: Pubkey,
    pub owner: Pubkey,
    pub payout: u64,
    pub bonus: u64,
    pub balance: u64,
}

#[event]
pub struct CreatorFeeClaimed {
    pub market: Pubkey,
    pub creator: Pubkey,
    pub amount: u64,
}

#[error_code]
pub enum ExchangeError {
    #[msg("Fee is above the maximum")]
    FeeTooHigh,
    #[msg("The vault is not a token account for the mint owned by the exchange")]
    WrongVault,
    #[msg("Amount must be above zero")]
    ZeroAmount,
    #[msg("Arithmetic overflow")]
    Overflow,
    #[msg("Not enough mUSDC in the exchange balance")]
    InsufficientBalance,
    #[msg("Not enough shares")]
    InsufficientShares,
    #[msg("Trading end must be after the auction end")]
    InvalidTimes,
    #[msg("The market is not in a phase that allows this")]
    WrongPhase,
    #[msg("Trading has ended")]
    TradingClosed,
    #[msg("Price must be between 0.0001 and 0.9999")]
    BadPrice,
    #[msg("An order cannot match its own owner")]
    SelfTrade,
    #[msg("These orders cannot be matched with each other")]
    OrdersDoNotCross,
    #[msg("The opening auction only creates new pairs")]
    AuctionMintOnly,
    #[msg("The price is outside an order's limit")]
    PriceOutsideLimit,
    #[msg("The order has expired")]
    OrderExpired,
    #[msg("No verified signature for this order in the transaction")]
    MissingSignature,
    #[msg("The order was cancelled")]
    OrderCancelled,
    #[msg("This nonce belongs to a different order")]
    NonceReused,
    #[msg("The fill is larger than what is left of the order")]
    Overfill,
    #[msg("The take does not belong to this market")]
    WrongTake,
    #[msg("The take has no outcome yet")]
    NotSettledYet,
    #[msg("Signer is not the creator of this right call")]
    NotTheCreator,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn order(side: OrderSide, outcome: Outcome, price_bps: u16) -> Order {
        Order { owner: Pubkey::new_unique(), side, outcome, price_bps, size: 10_000_000, nonce: 7, expiry: 1_800_000_000 }
    }

    #[test]
    fn message_is_stable() {
        let m = Pubkey::default();
        let o = Order { size: 12_345_678, price_bps: 620, ..order(OrderSide::Buy, Outcome::Yes, 620) };
        assert_eq!(
            order_message(&o, &m),
            "Vouchbook order\nmarket 11111111111111111111111111111111\nbuy 12.345678 yes at 0.0620\nnonce 7 expires 1800000000"
        );
    }

    #[test]
    fn match_kinds() {
        use OrderSide::*;
        use Outcome::*;
        assert_eq!(match_kind(&order(Buy, Yes, 1), &order(Sell, Yes, 1)).unwrap(), MatchKind::Normal);
        assert_eq!(match_kind(&order(Buy, Yes, 1), &order(Buy, No, 1)).unwrap(), MatchKind::Mint);
        assert_eq!(match_kind(&order(Sell, Yes, 1), &order(Sell, No, 1)).unwrap(), MatchKind::Merge);
        assert!(match_kind(&order(Buy, Yes, 1), &order(Buy, Yes, 1)).is_err());
        assert!(match_kind(&order(Buy, Yes, 1), &order(Sell, No, 1)).is_err());
    }

    #[test]
    fn mint_split_always_sums_to_one_per_pair() {
        for q in [1u64, 3, 999_999, 1_000_000, 7_777_777] {
            for p in [1u64, 3333, 5000, 6667, 9999] {
                let a = mul_bps(q, p, true).unwrap();
                assert!(a <= q);
                assert_eq!(a + (q - a), q);
                // The maker never pays above its side's price.
                assert!((q - a) as u128 * BPS as u128 <= q as u128 * (BPS - p) as u128);
            }
        }
    }
}
