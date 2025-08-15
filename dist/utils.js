"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.sleep = void 0;
exports.loadKeypair = loadKeypair;
exports.ensureAta = ensureAta;
exports.wrapSolIfNeeded = wrapSolIfNeeded;
exports.tokenDecimals = tokenDecimals;
const web3_js_1 = require("@solana/web3.js");
const spl_token_1 = require("@solana/spl-token");
const fs_1 = __importDefault(require("fs"));
async function loadKeypair(path) {
    const raw = JSON.parse(fs_1.default.readFileSync(path, 'utf8'));
    return web3_js_1.Keypair.fromSecretKey(new Uint8Array(raw));
}
async function ensureAta(connection, owner, mint, payer) {
    const ata = await (0, spl_token_1.getAssociatedTokenAddress)(mint, owner, true);
    const info = await connection.getAccountInfo(ata);
    const ixs = [];
    if (!info)
        ixs.push((0, spl_token_1.createAssociatedTokenAccountInstruction)(payer, ata, owner, mint));
    return { ata, ixs };
}
async function wrapSolIfNeeded(connection, owner, amountSol) {
    const { ata, ixs } = await ensureAta(connection, owner.publicKey, spl_token_1.NATIVE_MINT, owner.publicKey);
    const rent = await connection.getMinimumBalanceForRentExemption(165);
    const tx = new web3_js_1.Transaction();
    for (const ix of ixs)
        tx.add(ix);
    tx.add(web3_js_1.SystemProgram.transfer({ fromPubkey: owner.publicKey, toPubkey: ata, lamports: Math.floor(amountSol * 1e9) + rent }));
    tx.add((0, spl_token_1.createSyncNativeInstruction)(ata));
    tx.feePayer = owner.publicKey;
    tx.recentBlockhash = (await connection.getLatestBlockhash()).blockhash;
    tx.sign(owner);
    const sig = await (0, web3_js_1.sendAndConfirmRawTransaction)(connection, tx.serialize(), { skipPreflight: true });
    return { ata, sig };
}
async function tokenDecimals(connection, mint) {
    const info = await (0, spl_token_1.getMint)(connection, mint);
    return info.decimals;
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
exports.sleep = sleep;
