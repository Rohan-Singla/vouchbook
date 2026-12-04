//! Take registry: the on-chain record of a Back the Take take.
//!
//! Settlement lives in the pm-AMM bet vault. This program only records what the take *is*
//! (source post, creator, contract terms) before the challenge opens, and what happened
//! (observed price, evidence) after the deadline, so neither can be changed after the fact.

use anchor_lang::prelude::*;

declare_id!("6DEH1jQgr5ZN2Wm11E4r99JFEVQsVQPkst5mmHSTbsgb");

/// pm-AMM program (same ID on devnet and mainnet). Every take must point at one of its bet vaults.
pub const PM_AMM_PROGRAM_ID: Pubkey = pubkey!("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");

pub const MAX_HANDLE: usize = 32;
pub const MAX_URL: usize = 200;
pub const MAX_SYMBOL: usize = 16;
pub const MAX_NETWORK: usize = 16;
pub const MAX_POOL: usize = 64;
pub const MAX_QUOTE: usize = 280;

#[program]
pub mod take_registry {
    use super::*;

    pub fn init_config(ctx: Context<InitConfig>, curator: Pubkey, resolver: Pubkey) -> Result<()> {
        let config = &mut ctx.accounts.config;
        config.admin = ctx.accounts.admin.key();
        config.curator = curator;
        config.resolver = resolver;
        config.take_count = 0;
        config.bump = ctx.bumps.config;
        Ok(())
    }

    pub fn set_roles(ctx: Context<SetRoles>, curator: Pubkey, resolver: Pubkey) -> Result<()> {
        let config = &mut ctx.accounts.config;
        config.curator = curator;
        config.resolver = resolver;
        Ok(())
    }

    pub fn register_take(ctx: Context<RegisterTake>, args: TakeArgs) -> Result<()> {
        require!(args.creator_handle.len() <= MAX_HANDLE, RegistryError::FieldTooLong);
        require!(args.post_url.len() <= MAX_URL, RegistryError::FieldTooLong);
        require!(args.asset_symbol.len() <= MAX_SYMBOL, RegistryError::FieldTooLong);
        require!(args.network.len() <= MAX_NETWORK, RegistryError::FieldTooLong);
        require!(args.pool.len() <= MAX_POOL, RegistryError::FieldTooLong);
        require!(args.quote.len() <= MAX_QUOTE, RegistryError::FieldTooLong);
        require!(args.threshold.mantissa > 0, RegistryError::InvalidTerms);
        require!(args.observation_window_secs > 0, RegistryError::InvalidTerms);

        let now = Clock::get()?.unix_timestamp;
        require!(args.commit_end_ts > now, RegistryError::InvalidTerms);
        require!(args.deadline_ts > args.commit_end_ts, RegistryError::InvalidTerms);
        require_keys_eq!(
            *ctx.accounts.bet_vault.owner,
            PM_AMM_PROGRAM_ID,
            RegistryError::NotABetVault
        );

        let config = &mut ctx.accounts.config;
        let take = &mut ctx.accounts.take;
        take.id = config.take_count;
        take.bump = ctx.bumps.take;
        take.status = TakeStatus::Open;
        take.mode = TakeMode::Quoted;
        take.creator_handle = args.creator_handle;
        take.post_url = args.post_url;
        take.creator_wallet = args.creator_wallet;
        take.creator_side = args.creator_side;
        take.asset_symbol = args.asset_symbol;
        take.network = args.network;
        take.pool = args.pool;
        take.comparator = args.comparator;
        take.threshold = args.threshold;
        take.observation_window_secs = args.observation_window_secs;
        take.price_source = args.price_source;
        take.commit_end_ts = args.commit_end_ts;
        take.deadline_ts = args.deadline_ts;
        take.bet_vault = ctx.accounts.bet_vault.key();
        take.terms_hash = args.terms_hash;
        take.created_at = now;
        take.resolution = None;
        take.quote = args.quote;
        config.take_count = config.take_count.checked_add(1).unwrap();

        emit!(TakeRegistered { id: take.id, bet_vault: take.bet_vault, terms_hash: take.terms_hash });
        Ok(())
    }

    /// The creator's wallet signs to say "this is my call". Only the wallet the curator linked
    /// to the handle at registration can confirm.
    pub fn confirm_take(ctx: Context<ConfirmTake>) -> Result<()> {
        let take = &mut ctx.accounts.take;
        require!(take.mode == TakeMode::Quoted, RegistryError::AlreadyConfirmed);
        require!(take.status == TakeStatus::Open, RegistryError::WrongStatus);
        require!(
            take.creator_wallet == Some(ctx.accounts.creator.key()),
            RegistryError::NotTheCreator
        );
        take.mode = TakeMode::Confirmed;
        Ok(())
    }

    pub fn record_resolution(ctx: Context<RecordResolution>, args: ResolutionArgs) -> Result<()> {
        require!(args.evidence_uri.len() <= MAX_URL, RegistryError::FieldTooLong);
        let take = &mut ctx.accounts.take;
        require!(take.status == TakeStatus::Open, RegistryError::WrongStatus);
        let now = Clock::get()?.unix_timestamp;
        require!(now >= take.deadline_ts, RegistryError::DeadlineNotReached);

        // The outcome is derived here from the recorded observation, so the resolver cannot
        // record a price and an outcome that disagree with the published rule.
        let outcome = match take.comparator {
            Comparator::Above => {
                if args.observed.gt(&take.threshold)? {
                    Outcome::Yes
                } else {
                    Outcome::No
                }
            }
        };

        take.status = TakeStatus::Resolved;
        take.resolution = Some(Resolution {
            observed: args.observed,
            observed_at: args.observed_at,
            outcome,
            evidence_hash: args.evidence_hash,
            evidence_uri: args.evidence_uri,
            resolved_at: now,
        });
        emit!(TakeResolved { id: take.id, outcome, observed: args.observed });
        Ok(())
    }

    /// Terminal states that do not come from a price: nobody took the other side (Refunded),
    /// no valid observation (Void), or pulled before the challenge closed (Cancelled).
    pub fn close_without_outcome(ctx: Context<CloseWithoutOutcome>, status: TakeStatus) -> Result<()> {
        let take = &mut ctx.accounts.take;
        require!(take.status == TakeStatus::Open, RegistryError::WrongStatus);
        let now = Clock::get()?.unix_timestamp;
        match status {
            TakeStatus::Cancelled => require!(now < take.commit_end_ts, RegistryError::WrongStatus),
            TakeStatus::Refunded => require!(now >= take.commit_end_ts, RegistryError::WrongStatus),
            TakeStatus::Void => require!(now >= take.deadline_ts, RegistryError::DeadlineNotReached),
            _ => return err!(RegistryError::WrongStatus),
        }
        take.status = status;
        Ok(())
    }
}

// ---------- accounts ----------

#[derive(Accounts)]
pub struct InitConfig<'info> {
    #[account(init, payer = admin, space = 8 + Config::INIT_SPACE, seeds = [b"config"], bump)]
    pub config: Account<'info, Config>,
    #[account(mut)]
    pub admin: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct SetRoles<'info> {
    #[account(mut, seeds = [b"config"], bump = config.bump, has_one = admin)]
    pub config: Account<'info, Config>,
    pub admin: Signer<'info>,
}

#[derive(Accounts)]
pub struct RegisterTake<'info> {
    #[account(mut, seeds = [b"config"], bump = config.bump, has_one = curator)]
    pub config: Account<'info, Config>,
    #[account(
        init,
        payer = curator,
        space = 8 + Take::INIT_SPACE,
        seeds = [b"take", config.take_count.to_le_bytes().as_ref()],
        bump
    )]
    pub take: Account<'info, Take>,
    /// CHECK: only its owner is checked (must be the pm-AMM program). The curator created it.
    pub bet_vault: UncheckedAccount<'info>,
    #[account(mut)]
    pub curator: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ConfirmTake<'info> {
    #[account(mut, seeds = [b"take", take.id.to_le_bytes().as_ref()], bump = take.bump)]
    pub take: Account<'info, Take>,
    pub creator: Signer<'info>,
}

#[derive(Accounts)]
pub struct RecordResolution<'info> {
    #[account(seeds = [b"config"], bump = config.bump, has_one = resolver)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [b"take", take.id.to_le_bytes().as_ref()], bump = take.bump)]
    pub take: Account<'info, Take>,
    pub resolver: Signer<'info>,
}

#[derive(Accounts)]
pub struct CloseWithoutOutcome<'info> {
    #[account(seeds = [b"config"], bump = config.bump, has_one = curator)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [b"take", take.id.to_le_bytes().as_ref()], bump = take.bump)]
    pub take: Account<'info, Take>,
    pub curator: Signer<'info>,
}

// ---------- state ----------

#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    pub curator: Pubkey,
    pub resolver: Pubkey,
    pub take_count: u64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Take {
    pub id: u64,
    pub bump: u8,
    pub status: TakeStatus,
    pub mode: TakeMode,
    // attribution
    #[max_len(MAX_HANDLE)]
    pub creator_handle: String,
    #[max_len(MAX_URL)]
    pub post_url: String,
    pub creator_wallet: Option<Pubkey>,
    /// The side the creator's call is on. "SOL above $70" with creator_side = Yes.
    pub creator_side: Side,
    // terms
    #[max_len(MAX_SYMBOL)]
    pub asset_symbol: String,
    #[max_len(MAX_NETWORK)]
    pub network: String,
    /// DEX pool whose candles settle the take (CoinGecko on-chain pool address).
    #[max_len(MAX_POOL)]
    pub pool: String,
    pub comparator: Comparator,
    pub threshold: Price,
    /// Settlement price is the mean of 1-minute closes over this window, ending at the deadline.
    pub observation_window_secs: u32,
    pub price_source: PriceSource,
    pub commit_end_ts: i64,
    pub deadline_ts: i64,
    pub bet_vault: Pubkey,
    /// sha256 of the canonical terms JSON, so the off-chain terms page can be checked.
    pub terms_hash: [u8; 32],
    pub created_at: i64,
    pub resolution: Option<Resolution>,
    /// The creator's words as posted, kept on-chain so deleting or editing the post changes
    /// nothing. Last field so takes created before it existed still decode (as "").
    #[max_len(MAX_QUOTE)]
    pub quote: String,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, InitSpace)]
pub struct Resolution {
    pub observed: Price,
    pub observed_at: i64,
    pub outcome: Outcome,
    /// sha256 of the raw API response used as evidence.
    pub evidence_hash: [u8; 32],
    #[max_len(MAX_URL)]
    pub evidence_uri: String,
    pub resolved_at: i64,
}

/// A price as mantissa * 10^expo. Long-tail tokens trade far below $0.01, so a fixed
/// number of decimals is not enough.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub struct Price {
    pub mantissa: u64,
    pub expo: i8,
}

impl Price {
    /// Strict greater-than across different exponents.
    pub fn gt(&self, other: &Price) -> Result<bool> {
        let shift = |p: &Price, to: i8| -> Result<u128> {
            let diff = (p.expo - to) as u32;
            10u128
                .checked_pow(diff)
                .and_then(|m| (p.mantissa as u128).checked_mul(m))
                .ok_or_else(|| error!(RegistryError::PriceOverflow))
        };
        let lo = self.expo.min(other.expo);
        Ok(shift(self, lo)? > shift(other, lo)?)
    }
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum TakeStatus {
    Open,
    Resolved,
    Refunded,
    Void,
    Cancelled,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum TakeMode {
    /// We quoted a public post. The creator has not endorsed the take.
    Quoted,
    /// The creator's wallet signed it.
    Confirmed,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum Side {
    Yes,
    No,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum Outcome {
    Yes,
    No,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum Comparator {
    /// Strictly above the threshold at the deadline. "Touches" is a different contract.
    Above,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum PriceSource {
    CoinGeckoOnchainOhlcv,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct TakeArgs {
    pub creator_handle: String,
    pub post_url: String,
    pub creator_wallet: Option<Pubkey>,
    pub creator_side: Side,
    pub asset_symbol: String,
    pub network: String,
    pub pool: String,
    pub comparator: Comparator,
    pub threshold: Price,
    pub observation_window_secs: u32,
    pub price_source: PriceSource,
    pub commit_end_ts: i64,
    pub deadline_ts: i64,
    pub terms_hash: [u8; 32],
    pub quote: String,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct ResolutionArgs {
    pub observed: Price,
    pub observed_at: i64,
    pub evidence_hash: [u8; 32],
    pub evidence_uri: String,
}

// ---------- events / errors ----------

#[event]
pub struct TakeRegistered {
    pub id: u64,
    pub bet_vault: Pubkey,
    pub terms_hash: [u8; 32],
}

#[event]
pub struct TakeResolved {
    pub id: u64,
    pub outcome: Outcome,
    pub observed: Price,
}

#[error_code]
pub enum RegistryError {
    #[msg("A text field is longer than allowed")]
    FieldTooLong,
    #[msg("Terms are invalid (threshold, window or timestamps)")]
    InvalidTerms,
    #[msg("The linked account is not owned by the pm-AMM program")]
    NotABetVault,
    #[msg("Take is already confirmed by its creator")]
    AlreadyConfirmed,
    #[msg("Signer is not the creator wallet linked to this take")]
    NotTheCreator,
    #[msg("Take is not in a status that allows this")]
    WrongStatus,
    #[msg("The deadline has not been reached")]
    DeadlineNotReached,
    #[msg("Price comparison overflowed")]
    PriceOverflow,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(mantissa: u64, expo: i8) -> Price {
        Price { mantissa, expo }
    }

    #[test]
    fn price_gt_handles_mixed_exponents() {
        assert!(p(7001, -2).gt(&p(70, 0)).unwrap()); // 70.01 > 70
        assert!(!p(7000, -2).gt(&p(70, 0)).unwrap()); // 70.00 is not strictly above 70
        assert!(!p(69_999_999, -6).gt(&p(70, 0)).unwrap());
        assert!(p(2_301, -8).gt(&p(23, -6)).unwrap()); // 0.00002301 > 0.000023
    }
}
