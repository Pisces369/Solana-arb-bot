import { Connection, Keypair, PublicKey, Transaction, ComputeBudgetProgram } from '@solana/web3.js';
import BN from 'bn.js';
import { CONFIG } from './config.js';
import { ensureAta, loadKeypair, sleep, tokenDecimals, wrapSolIfNeeded } from './utils.js';
import { NATIVE_MINT, getAssociatedTokenAddress } from '@solana/spl-token';
import { jupRestLeg } from './dex/jupiter_rest.js';

(async () => {
  if (!CONFIG.KEYPAIR) throw new Error('Set KEYPAIR in .env');
  const owner: Keypair = await loadKeypair(CONFIG.KEYPAIR);
  const connection = new Connection(CONFIG.RPC_URL, 'confirmed');

  const baseMint = CONFIG.BASE_MINT;
  const quoteMint = CONFIG.QUOTE_MINT;

  const baseDecimals = await tokenDecimals(connection, baseMint);
  const amountInBase = new BN(Math.floor(CONFIG.TRADE_SIZE_BASE * 10 ** baseDecimals));

  await ensureAta(connection, owner.publicKey, baseMint, owner.publicKey);
  await ensureAta(connection, owner.publicKey, quoteMint, owner.publicKey);

  if (baseMint.equals(NATIVE_MINT)) {
    const baseAta = await getAssociatedTokenAddress(baseMint, owner.publicKey, true);
    const bal = (await connection.getTokenAccountBalance(baseAta).catch(() => ({ value: { amount: '0' } }))).value.amount;
    if (new BN(bal).lt(amountInBase)) {
      console.log('Wrapping SOL -> WSOL…');
      await wrapSolIfNeeded(connection, owner, CONFIG.TRADE_SIZE_BASE + 0.003);
    }
  }

  console.log('Scan loop started. Pair:', baseMint.toBase58(), '<->', quoteMint.toBase58());

  const MIN_PROFIT_BN = new BN(CONFIG.MIN_PROFIT_LAMPORTS);

  while (true) {
    try {
      const slippage = CONFIG.MAX_SLIPPAGE_BPS;

      const a1 = await jupRestLeg(connection, owner, baseMint, quoteMint, amountInBase, slippage, 'ORCA');
      let a2: any = null;
      if (a1) a2 = await jupRestLeg(connection, owner, quoteMint, baseMint, a1.outAmount, slippage, 'RAYDIUM');

      const b1 = await jupRestLeg(connection, owner, baseMint, quoteMint, amountInBase, slippage, 'RAYDIUM');
      let b2: any = null;
      if (b1) b2 = await jupRestLeg(connection, owner, quoteMint, baseMint, b1.outAmount, slippage, 'ORCA');

      // ---- DEBUG: show estimated round-trip profits each loop ----
      const profitA = a1 && a2 ? a2.outAmount.sub(amountInBase) : null;          // ORCA -> RAYDIUM
      const profitB = b1 && b2 ? b2.outAmount.sub(amountInBase) : null;          // RAYDIUM -> ORCA
      console.log(
      `DEBUG: ORCA->RAYDIUM estProfit=${profitA ? profitA.toString() : 'n/a'} lamports | ` +
      `RAYDIUM->ORCA estProfit=${profitB ? profitB.toString() : 'n/a'} lamports | ` +
      `min=${MIN_PROFIT_BN.toString()}`
  );
      // ---- END DEBUG ----


      type Cand = { label: string; ixs: any[]; profit: BN };
      const cands: Cand[] = [];
      if (a1 && a2) cands.push({ label: 'ORCA -> RAYDIUM', ixs: [...a1.ixs, ...a2.ixs], profit: a2.outAmount.sub(amountInBase) });
      if (b1 && b2) cands.push({ label: 'RAYDIUM -> ORCA', ixs: [...b1.ixs, ...b2.ixs], profit: b2.outAmount.sub(amountInBase) });

      let best: Cand | null = null;
      for (const c of cands) if (!best || c.profit.gt(best.profit)) best = c;

      if (best && best.profit.gt(MIN_PROFIT_BN)) {
        console.log(`💰 Opportunity ${best.label} profit ≈ ${best.profit.toString()} lamports`);
        const tx = new Transaction();
        if (CONFIG.PRIORITY_FEE_MICROLAMPORTS > 0) {
          tx.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: CONFIG.PRIORITY_FEE_MICROLAMPORTS }));
          tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }));
        }
        for (const ix of best.ixs) tx.add(ix);
        tx.feePayer = owner.publicKey;
        const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash();
        tx.recentBlockhash = blockhash;
        tx.sign(owner);
        const sig = await connection.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 2 });
        console.log('⛓  sent', sig);
        const conf = await connection.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, 'confirmed');
        if (conf.value.err) console.error('❌ reverted', conf.value.err);
        else console.log('✅ confirmed', sig);
      }
    } catch (e: any) {
      console.error('scan error', e?.message || e);
    }
    await sleep(900);
  }
})();
