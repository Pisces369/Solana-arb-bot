"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const web3_js_1 = require("@solana/web3.js");
const bn_js_1 = __importDefault(require("bn.js"));
const config_js_1 = require("./config.js");
const utils_js_1 = require("./utils.js");
const spl_token_1 = require("@solana/spl-token");
const jupiter_rest_js_1 = require("./dex/jupiter_rest.js");
(async () => {
    if (!config_js_1.CONFIG.KEYPAIR)
        throw new Error('Set KEYPAIR in .env');
    const owner = await (0, utils_js_1.loadKeypair)(config_js_1.CONFIG.KEYPAIR);
    const connection = new web3_js_1.Connection(config_js_1.CONFIG.RPC_URL, 'confirmed');
    const baseMint = config_js_1.CONFIG.BASE_MINT;
    const quoteMint = config_js_1.CONFIG.QUOTE_MINT;
    const baseDecimals = await (0, utils_js_1.tokenDecimals)(connection, baseMint);
    const amountInBase = new bn_js_1.default(Math.floor(config_js_1.CONFIG.TRADE_SIZE_BASE * 10 ** baseDecimals));
    await (0, utils_js_1.ensureAta)(connection, owner.publicKey, baseMint, owner.publicKey);
    await (0, utils_js_1.ensureAta)(connection, owner.publicKey, quoteMint, owner.publicKey);
    if (baseMint.equals(spl_token_1.NATIVE_MINT)) {
        const baseAta = await (0, spl_token_1.getAssociatedTokenAddress)(baseMint, owner.publicKey, true);
        const bal = (await connection.getTokenAccountBalance(baseAta).catch(() => ({ value: { amount: '0' } }))).value.amount;
        if (new bn_js_1.default(bal).lt(amountInBase)) {
            console.log('Wrapping SOL -> WSOL…');
            await (0, utils_js_1.wrapSolIfNeeded)(connection, owner, config_js_1.CONFIG.TRADE_SIZE_BASE + 0.003);
        }
    }
    console.log('Scan loop started. Pair:', baseMint.toBase58(), '<->', quoteMint.toBase58());
    const MIN_PROFIT_BN = new bn_js_1.default(config_js_1.CONFIG.MIN_PROFIT_LAMPORTS);
    while (true) {
        try {
            const slippage = config_js_1.CONFIG.MAX_SLIPPAGE_BPS;
            const a1 = await (0, jupiter_rest_js_1.jupRestLeg)(connection, owner, baseMint, quoteMint, amountInBase, slippage, 'ORCA');
            let a2 = null;
            if (a1)
                a2 = await (0, jupiter_rest_js_1.jupRestLeg)(connection, owner, quoteMint, baseMint, a1.outAmount, slippage, 'RAYDIUM');
            const b1 = await (0, jupiter_rest_js_1.jupRestLeg)(connection, owner, baseMint, quoteMint, amountInBase, slippage, 'RAYDIUM');
            let b2 = null;
            if (b1)
                b2 = await (0, jupiter_rest_js_1.jupRestLeg)(connection, owner, quoteMint, baseMint, b1.outAmount, slippage, 'ORCA');
            // ---- DEBUG: show estimated round-trip profits each loop ----
            const profitA = a1 && a2 ? a2.outAmount.sub(amountInBase) : null; // ORCA -> RAYDIUM
            const profitB = b1 && b2 ? b2.outAmount.sub(amountInBase) : null; // RAYDIUM -> ORCA
            console.log(`DEBUG: ORCA->RAYDIUM estProfit=${profitA ? profitA.toString() : 'n/a'} lamports | ` +
                `RAYDIUM->ORCA estProfit=${profitB ? profitB.toString() : 'n/a'} lamports | ` +
                `min=${MIN_PROFIT_BN.toString()}`);
            const cands = [];
            if (a1 && a2)
                cands.push({ label: 'ORCA -> RAYDIUM', ixs: [...a1.ixs, ...a2.ixs], profit: a2.outAmount.sub(amountInBase) });
            if (b1 && b2)
                cands.push({ label: 'RAYDIUM -> ORCA', ixs: [...b1.ixs, ...b2.ixs], profit: b2.outAmount.sub(amountInBase) });
            let best = null;
            for (const c of cands)
                if (!best || c.profit.gt(best.profit))
                    best = c;
            if (best && best.profit.gt(MIN_PROFIT_BN)) {
                console.log(`💰 Opportunity ${best.label} profit ≈ ${best.profit.toString()} lamports`);
                const tx = new web3_js_1.Transaction();
                if (config_js_1.CONFIG.PRIORITY_FEE_MICROLAMPORTS > 0) {
                    tx.add(web3_js_1.ComputeBudgetProgram.setComputeUnitPrice({ microLamports: config_js_1.CONFIG.PRIORITY_FEE_MICROLAMPORTS }));
                    tx.add(web3_js_1.ComputeBudgetProgram.setComputeUnitLimit({ units: 1400000 }));
                }
                for (const ix of best.ixs)
                    tx.add(ix);
                tx.feePayer = owner.publicKey;
                const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash();
                tx.recentBlockhash = blockhash;
                tx.sign(owner);
                const sig = await connection.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 2 });
                console.log('⛓  sent', sig);
                const conf = await connection.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, 'confirmed');
                if (conf.value.err)
                    console.error('❌ reverted', conf.value.err);
                else
                    console.log('✅ confirmed', sig);
            }
        }
        catch (e) {
            console.error('scan error', e?.message || e);
        }
        await (0, utils_js_1.sleep)(900);
    }
})();
