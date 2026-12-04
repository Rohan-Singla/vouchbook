# Source this before building the program: it puts Agave 4.4.2 and Anchor 1.2.2 first on PATH
# for this shell only. Devnet only accepts new deployments built for sBPF v3 (SIMD-0500), and
# the globally installed Solana 3.1 / Anchor 0.32 cannot produce them.
export PATH="$HOME/.local/share/solana/install/releases/4.4.2/solana-release/bin:$PATH"
anchor() { "$HOME/.avm/bin/anchor-1.2.2" "$@"; }
