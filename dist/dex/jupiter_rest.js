"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.jupRestLeg = jupRestLeg;
// src/dex/jupiter_rest.ts
const web3_js_1 = require("@solana/web3.js");
const bn_js_1 = __importDefault(require("bn.js"));
// Use Node 20's global fetch with timeout + retry
async function fetchJson(url, init = {}, tries = 3) {
    const fetchFn = globalThis.fetch;
    if (!fetchFn)
        throw new Error("global fetch is not available (need Node 18+)");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
        const res = await fetchFn(url, {
            ...init,
            headers: { "user-agent": "Mozilla/5.0", ...(init.headers || {}) },
            signal: controller.signal,
            cache: "no-store",
        });
        clearTimeout(timer);
        if (!res.ok) {
            const body = await res.text().catch(() => "");
            throw new Error(`HTTP ${res.status} ${res.statusText} ${body.slice(0, 140)}`);
        }
        return await res.json();
    }
    catch (e) {
        clearTimeout(timer);
        if (tries > 1) {
            await new Promise(r => setTimeout(r, 300 + Math.floor(Math.random() * 400)));
            return fetchJson(url, init, tries - 1);
        }
        throw e;
    }
}
async function jupRestLeg(_connection, owner, inputMint, outputMint, amountIn, slippageBps, venue = "ORCA") {
    try {
        // Quote (use host that works on your box)
        const qUrl = new URL("https://quote-api.jup.ag/v6/quote");
        qUrl.searchParams.set("inputMint", inputMint.toBase58());
        qUrl.searchParams.set("outputMint", outputMint.toBase58());
        qUrl.searchParams.set("amount", amountIn.toString());
        qUrl.searchParams.set("slippageBps", String(slippageBps));
        qUrl.searchParams.set("swapMode", "ExactIn");
        // qUrl.searchParams.set("restrictDexes", venue); // keep OFF so any venue can be used
        qUrl.searchParams.set("onlyDirectRoutes", "false");
        qUrl.searchParams.set("filterTopNResult", "10");
        const quote = await fetchJson(qUrl.toString());
        if (!quote?.data?.length) {
            console.warn(`[JUP][${venue}] no routes for ${inputMint.toBase58()} -> ${outputMint.toBase58()} amount=${amountIn.toString()} slippage=${slippageBps}`);
            return null;
        }
        const best = quote.data[0];
        const hops = (best?.routePlan || []).map((rp) => rp?.swapInfo?.label || rp?.swapInfo?.amm || "UNKNOWN");
        console.log(`[JUP][${venue}] got quote: out=${best.outAmount} legs=${hops.join(" > ")}`);
        // Build swap
        const swap = await fetchJson("https://quote-api.jup.ag/v6/swap", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
                quoteResponse: best,
                userPublicKey: owner.publicKey.toBase58(),
                wrapAndUnwrapSol: true,
                dynamicComputeUnitLimit: true,
                asLegacyTransaction: true,
            }),
        });
        const base64tx = swap?.swapTransaction;
        if (!base64tx) {
            console.warn(`[JUP][${venue}] swap builder returned no transaction`);
            return null;
        }
        // Try legacy first; fall back to v0
        try {
            const legacy = web3_js_1.Transaction.from(Buffer.from(base64tx, "base64"));
            return { outAmount: new bn_js_1.default(best.outAmount), ixs: legacy.instructions, label: venue };
        }
        catch {
            try {
                const v0 = web3_js_1.VersionedTransaction.deserialize(Buffer.from(base64tx, "base64"));
                const ixs = v0.message.instructions;
                return { outAmount: new bn_js_1.default(best.outAmount), ixs, label: venue };
            }
            catch (e) {
                console.warn(`[JUP][${venue}] failed to decode tx: ${e?.message || e}`);
                return null;
            }
        }
    }
    catch (e) {
        console.warn(`[JUP][${venue}] fatal error: ${e?.message || e}`);
        return null;
    }
}
