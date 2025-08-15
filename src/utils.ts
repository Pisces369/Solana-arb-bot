import { Connection, Keypair, PublicKey, SystemProgram, Transaction, sendAndConfirmRawTransaction } from '@solana/web3.js';
import { getAssociatedTokenAddress, createAssociatedTokenAccountInstruction, createSyncNativeInstruction, getMint, TOKEN_PROGRAM_ID, NATIVE_MINT } from '@solana/spl-token';
import BN from 'bn.js';
import fs from 'fs';

export async function loadKeypair(path: string): Promise<Keypair> {
  const raw = JSON.parse(fs.readFileSync(path, 'utf8'));
  return Keypair.fromSecretKey(new Uint8Array(raw));
}

export async function ensureAta(connection: Connection, owner: PublicKey, mint: PublicKey, payer: PublicKey) {
  const ata = await getAssociatedTokenAddress(mint, owner, true);
  const info = await connection.getAccountInfo(ata);
  const ixs = [];
  if (!info) ixs.push(createAssociatedTokenAccountInstruction(payer, ata, owner, mint));
  return { ata, ixs };
}

export async function wrapSolIfNeeded(connection: Connection, owner: Keypair, amountSol: number) {
  const { ata, ixs } = await ensureAta(connection, owner.publicKey, NATIVE_MINT, owner.publicKey);
  const rent = await connection.getMinimumBalanceForRentExemption(165);
  const tx = new Transaction();
  for (const ix of ixs) tx.add(ix);
  tx.add(SystemProgram.transfer({fromPubkey: owner.publicKey, toPubkey: ata, lamports: Math.floor(amountSol * 1e9) + rent}));
  tx.add(createSyncNativeInstruction(ata));
  tx.feePayer = owner.publicKey;
  tx.recentBlockhash = (await connection.getLatestBlockhash()).blockhash;
  tx.sign(owner);
  const sig = await sendAndConfirmRawTransaction(connection, tx.serialize(), {skipPreflight: true});
  return { ata, sig };
}

export async function tokenDecimals(connection: Connection, mint: PublicKey) {
  const info = await getMint(connection, mint);
  return info.decimals;
}

export const sleep = (ms:number)=>new Promise(r=>setTimeout(r,ms));
