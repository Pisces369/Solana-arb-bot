# Solana Arbitrage Bot (Starter)

> Atomic two-leg swap in a single Solana transaction using Raydium CLMM and/or Orca Whirlpools.
> You provide a small bankroll in WSOL/USDC. The bot scans for a spread and fires only when
> expected profit > slippage + fees + your min threshold.

### Safety
- You keep custody of keys locally (a JSON keypair file). Never paste your seed anywhere.
- Start **tiny** (single dollars). Spreads are rare; competition is high.
- Use private RPC if possible and tune `PRIORITY_FEE_MICROLAMPORTS`.

---

## 1) Install

```bash
# Node 20+ is recommended
npm i
cp .env.example .env
# edit .env with your RPC, keypair path, and parameters
```

## 2) Fund & prepare
- Fund the keypair with a few SOL for fees and for wrapping to WSOL (if using SOL/USDC).
- The bot ensures associated token accounts exist and will wrap SOL to WSOL if needed.

## 3) Run

```bash
npx ts-node src/index.ts
# or
npm start
```

You should see logs like:
- Scan loop starting…
- Detected opportunity Raydium -> Orca (profit X lamports)…
- sent <signature>, confirmed

## How it works
1. Fetches quotes from Raydium CLMM and Orca Whirlpools for BASE↔QUOTE with your trade size.
2. Computes the round-trip edge for both directions.
3. If `edge > MIN_PROFIT_LAMPORTS`, builds **one transaction** with both swaps and a priority fee,
   then sends it with `skipPreflight` to reduce race time.
4. If any leg fails, the whole tx reverts (atomic).

## Notes
- Pool discovery here is **naïve** (first matching pool). For production, index all pools and pick the deepest.
- Consider Jito bundles for same-block inclusion and better protection from back-running.
- If you change tokens, update `BASE_MINT`, `QUOTE_MINT` in `.env`.

## Troubleshooting
- `Account not found`: your Associated Token Account for the mint doesn't exist. The bot will try to create it.
- `insufficient funds`: reduce `TRADE_SIZE_BASE` or wrap more SOL (for WSOL).
- `Transaction was not confirmed`: raise priority fee or use a better RPC.
