const crypto = require("node:crypto");

const CHATEVM_ADDRESS = "0x3165Ad535cFde975687fcB1999a7b6F8E9b1C6D0";
const CHAT_SELECTOR = "0x5277e753";
const ETH_RPCS = [
  "https://ethereum-rpc.publicnode.com",
  "https://eth.llamarpc.com",
  "https://1rpc.io/eth",
];

function pad32(h) { return h.padStart(64, "0"); }
function padRight32(h) { return h.length % 64 === 0 ? h : h + "0".repeat(64 - (h.length % 64)); }

function encodeChatCall(promptStr) {
  const payload = Buffer.from(promptStr, "utf8").toString("hex");
  return CHAT_SELECTOR + pad32("20") + pad32((payload.length / 2).toString(16)) + padRight32(payload);
}

function decodeChatResponse(resultHex) {
  const clean = resultHex.startsWith("0x") ? resultHex.slice(2) : resultHex;
  if (clean.length < 128) throw new Error("Empty ABI response");
  const word0 = parseInt(clean.slice(0, 64), 16);
  const word1 = parseInt(clean.slice(64, 128), 16);
  if (word0 === 32 && word1 === 96 && clean.length >= 256) {
    const s = 64;
    const replyOff = s + parseInt(clean.slice(s + 64, s + 128), 16) * 2;
    const len = parseInt(clean.slice(replyOff, replyOff + 64), 16);
    return Buffer.from(clean.slice(replyOff + 64, replyOff + 64 + len * 2), "hex").toString("utf8").replace(/\0+$/, "");
  }
  if (word0 === 64) {
    const len = parseInt(clean.slice(128, 192), 16);
    return Buffer.from(clean.slice(192, 192 + len * 2), "hex").toString("utf8").replace(/\0+$/, "");
  }
  throw new Error("Unrecognized ABI layout");
}

async function askChatEVM(prompt) {
  const data = encodeChatCall(prompt);
  for (const rpc of ETH_RPCS) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 8000);
      const res = await fetch(rpc, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ctrl.signal,
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: CHATEVM_ADDRESS, data }, "latest"] }),
      });
      clearTimeout(t);
      const json = await res.json();
      if (json.result) return decodeChatResponse(json.result);
    } catch (_) {}
  }
  throw new Error("L1 RPC unavailable");
}

function extractTargetQuote(title, desc) {
  const m = (desc || "").match(/"([^"]{4,120})"/);
  if (m) return m[1].trim();
  const t = (title || "").match(/"([^"]{4,120})"/);
  return (t ? t[1] : title || "").trim();
}

function textSimilarity(a, b) {
  const norm = (s) => s.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const sa = norm(a), sb = norm(b);
  if (!sa || !sb) return 0;
  if (sa === sb) return 1;
  const wa = new Set(sa.split(" ").filter(Boolean));
  const wb = new Set(sb.split(" ").filter(Boolean));
  let shared = 0;
  for (const w of wa) if (wb.has(w)) shared++;
  const wordSim = shared / Math.max(wa.size, wb.size, 1);
  const bigrams = (s) => {
    const out = new Set();
    for (let i = 0; i < s.length - 1; i++) out.add(s.slice(i, i + 2));
    return out;
  };
  const ba = bigrams(sa), bb = bigrams(sb);
  let biHit = 0;
  for (const g of ba) if (bb.has(g)) biHit++;
  const bigramSim = (2 * biHit) / Math.max(ba.size + bb.size, 1);
  return Math.min(1, 0.6 * wordSim + 0.4 * bigramSim);
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  try {
    const { chain = "base", bountyId = 1601, bountyTitle = "", bountyDesc = "", claims = [] } = req.body || {};
    const secret = process.env.JUDGE_SECRET || "poidh-gotchi-fallback-salt";

    let bTitle = bountyTitle;
    let bDesc = bountyDesc;
    let pool = Array.isArray(claims) ? claims : [];

    try {
      const pRes = await fetch(`https://poidh.xyz/${chain}/bounty/${Number(bountyId)}/data`);
      if (pRes.ok) {
        const data = await pRes.json();
        const bObj = data.bounty || data;
        bTitle = bObj.title || bObj.name || bTitle;
        bDesc = bObj.description || bDesc;
        const rawClaims = Array.isArray(data.claims) ? data.claims : (data.bounty?.claims || []);
        if (rawClaims.length > 0) {
          pool = rawClaims.map((c, idx) => ({
            id: c.claimId ?? c.id ?? String(idx + 1),
            title: c.title || `Claim #${c.claimId || idx + 1}`,
            description: c.description || "",
            author: c.issuer || c.author || "",
            uri: (c.uri || c.url || "").startsWith("ipfs://")
              ? "https://ipfs.io/ipfs/" + (c.uri || c.url).slice(7)
              : (c.uri || c.url || ""),
          }));
        }
      }
    } catch (_) {}

    if (pool.length === 0) return res.status(200).json({ verifiedGotchi: false, targetQuote: "", scored: [] });

    const txt = `${bTitle} ${bDesc}`.toLowerCase();
    const verifiedGotchi = txt.includes("poidh-gotchi") || txt.includes("chatevm replay(") || txt.includes("0x3165ad535cfde975687fcb1999a7b6f8e9b1c6d0");
    const targetQuote = extractTargetQuote(bTitle, bDesc);
    const reqWords = new Set(`${bTitle} ${bDesc}`.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length >= 3));

    const scored = await Promise.all(
      pool.map(async (c) => {
        const claimWords = `${c.title || ""} ${c.description || ""}`.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean);
        let hits = 0;
        for (const w of new Set(claimWords)) if (reqWords.has(w)) hits++;
        const reqScore = Math.min(15, hits * 3) + (c.uri ? 10 : 0);

        const claimHash = "0x" + crypto
          .createHash("sha256")
          .update(`${secret}:${chain}:${bountyId}:${c.id}:${c.author || ""}:${c.uri || ""}:${c.title || ""}`)
          .digest("hex");

        let hashScore = 0;
        let verdict = "L1 skipped";
        try {
          const reply = await askChatEVM(`hash ${claimHash.slice(2, 10)}`);
          hashScore = Math.round(textSimilarity(reply, targetQuote) * 75);
          verdict = `“${reply}”`;
        } catch (_) {}

        return {
          claim: c,
          claimHashPrefix: claimHash.slice(0, 12),
          total: Math.min(100, hashScore + reqScore),
          hashScore,
          reqScore,
          verdict,
        };
      })
    );

    scored.sort((a, b) => b.total - a.total);
    return res.status(200).json({ verifiedGotchi, targetQuote, scored });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};
