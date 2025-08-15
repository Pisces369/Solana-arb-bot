import 'dotenv/config';
import { PublicKey } from '@solana/web3.js';

export const CONFIG = {
  RPC_URL: process.env.RPC_URL || 'https://api.mainnet-beta.solana.com',
  KEYPAIR: process.env.KEYPAIR || '',
  BASE_MINT: new PublicKey(process.env.BASE_MINT || 'So11111111111111111111111111111111111111112'),
  QUOTE_MINT: new PublicKey(process.env.QUOTE_MINT || 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'),
  MAX_SLIPPAGE_BPS: Number(process.env.MAX_SLIPPAGE_BPS || 40),
  MIN_PROFIT_LAMPORTS: Number(process.env.MIN_PROFIT_LAMPORTS || 25000),
  PRIORITY_FEE_MICROLAMPORTS: Number(process.env.PRIORITY_FEE_MICROLAMPORTS || 6000),
  TRADE_SIZE_BASE: Number(process.env.TRADE_SIZE_BASE || 0.05),
  DEX_WHITELIST: (process.env.DEX_WHITELIST || 'RAYDIUM,ORCA').split(',').map(s=>s.trim().toUpperCase())
};
