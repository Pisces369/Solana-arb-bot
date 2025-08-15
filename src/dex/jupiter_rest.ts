// src/dex/jupiter_rest.ts
import { Connection, Keypair, PublicKey, Transaction, VersionedTransaction, TransactionInstruction } from "@solana/web3.js";
import BN from "bn.js";

// Use Node 20's global fetch with timeout + retry
async function fetchJson(url: string, init: any = {}, tries = 3): Promise<any> {
  const fetchFn: any = (globalThis as any).fetch;
  if (!fetchFn) throw new Error("global fetch is not available (need Node 18+)");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetchFn(url, {
      ...init,
      headers: { "user-agent": "Mozilla/5.0", ...(init.headers || {}) },
      signal: controller.signal,
      cache: "no-store" as any,
    });
    clearTimeout(timer);
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`HTTP ${res.status} ${res.statusText} ${body.slice(0,140)}`);
    }
    return await res.json();
  } catch (e:any) {
    clearTimeout(timer);
    if (tries > 1) {
      await new Promise(r => setTimeout(r, 300 + Math.floor(Math.random()*400)));
      return fetchJson(url, init, tries - 1);
    }
    throw e;
  }
}

export type JupQuote = {
  outAmount: BN;
  ixs: TransactionInstruction[];
  label: string;
};

export async function jupRestLeg(
  _connection: Connection,
  owner: Keypair,
  inputMint: PublicKey,
  outputMint: PublicKey,
  amountIn: BN,
  slippageBps: number,
  venue: "ORCA" | "RAYDIUM" = "ORCA"
): Promise<JupQuote | null> {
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
    const hops = (best?.routePlan || []).map((rp: any) => rp?.swapInfo?.label || rp?.swapInfo?.amm || "UNKNOWN");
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
      const legacy = Transaction.from(Buffer.from(base64tx, "base64"));
      return { outAmount: new BN(best.outAmount), ixs: legacy.instructions as any, label: venue };
    } catch {
      try {
        const v0 = VersionedTransaction.deserialize(Buffer.from(base64tx, "base64"));
        const ixs: TransactionInstruction[] = (v0.message as any).instructions;
        return { outAmount: new BN(best.outAmount), ixs, label: venue };
      } catch (e:any) {
        console.warn(`[JUP][${venue}] failed to decode tx: ${e?.message || e}`);
        return null;
      }
    }
  } catch (e:any) {
    console.warn(`[JUP][${venue}] fatal error: ${e?.message || e}`);
    return null;
  }
}
