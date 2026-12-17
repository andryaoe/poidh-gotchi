// POIDH-GOTCHI — Autonomous Onchain Pet (ChatEVM × poidh)
// Built for poidh Bounty #1601: https://poidh.xyz/base/bounty/1601

const CHATEVM_ADDRESS = "0x3165Ad535cFde975687fcB1999a7b6F8E9b1C6D0";
const SELECTORS = {
  chat: "0x5277e753",   // chat(bytes)
  replay: "0xdc39e370", // replay(bytes,bytes32)
};

const ETH_RPCS = [
  "https://ethereum-rpc.publicnode.com",
  "https://eth.llamarpc.com",
  "https://1rpc.io/eth",
  "https://rpc.ankr.com/eth",
];

const STAGES = [
  { minXp: 0, name: "STAGE 1: ONCHAIN EGG" },
  { minXp: 25, name: "STAGE 2: 200K BLOB" },
  { minXp: 55, name: "STAGE 3: CHAIN GREMLIN" },
  { minXp: 85, name: "STAGE 4: EVM LEVIATHAN" },
];

const POIDH_BASE = "0x5555Fa783936C260f77385b4E153B9725feF1719";

const state = {
  chain: "base",
  bountyId: 1601,
  bountyInfo: { title: "", description: "" },
  claims: [],
  claimCursor: 0,
  eatenCount: 0,
  hunger: 65,
  chaos: 20,
  xp: 10,
  autoMode: true,
  soundOn: false,
  countdown: 25,
  isInferring: false,
  persona: "roast",
  mode: "idle", // "idle" | "catch" | "duel"
  petX: 88,
  catchScore: 0,
  catchLeft: 15,
  snacks: [],
  pacLetters: [],
  pacY: 56,
  duelData: null,
  currentSeed: "0x1744edd758673a3cc34b8338ec356226c58e9e6ee87f2f21f5b3208cf7558ee8",
  lastProof: null,
  animTick: 0,
  eatFlash: 0,
  loveFlash: 0,
};

const els = {
  l1Pill: document.getElementById("l1-pill"),
  poidhPill: document.getElementById("poidh-pill"),
  autoToggleBtn: document.getElementById("auto-toggle-btn"),
  soundToggleBtn: document.getElementById("sound-toggle-btn"),
  petStage: document.getElementById("pet-stage"),
  petCountdown: document.getElementById("pet-countdown"),
  petCanvas: document.getElementById("pet-canvas"),
  petSpeech: document.getElementById("pet-speech"),
  barHunger: document.getElementById("bar-hunger"),
  barChaos: document.getElementById("bar-chaos"),
  barXp: document.getElementById("bar-xp"),
  mealThumb: document.getElementById("meal-thumb"),
  mealTitle: document.getElementById("meal-title"),
  instructForm: document.getElementById("instruct-form"),
  instructInput: document.getElementById("instruct-input"),
  feedNowBtn: document.getElementById("feed-now-btn"),
  catchBtn: document.getElementById("catch-btn"),
  duelBtn: document.getElementById("duel-btn"),
  replayBtn: document.getElementById("replay-btn"),
  verifyMsg: document.getElementById("verify-msg"),
  eatenCount: document.getElementById("eaten-count"),
  sourceForm: document.getElementById("source-form"),
  chainSelect: document.getElementById("chain-select"),
  bountyInput: document.getElementById("bounty-input"),
  brainLog: document.getElementById("brain-log"),
  previewModeBadge: document.getElementById("preview-mode-badge"),
  previewTitle: document.getElementById("preview-title"),
  previewDesc: document.getElementById("preview-desc"),
  previewMintBtn: document.getElementById("preview-mint-btn"),
  previewCopyBtn: document.getElementById("preview-copy-btn"),
  judgeBtn: document.getElementById("judge-btn"),
  judgeResults: document.getElementById("judge-results"),
  bountyOpenLink: document.getElementById("bounty-open-link"),
};

// ---------- Hex & ABI Helpers ----------
function utf8ToHex(str) {
  return Array.from(new TextEncoder().encode(str), (b) => b.toString(16).padStart(2, "0")).join("");
}

function hexToUtf8(hex) {
  const clean = hex.startsWith("0x") ? hex.slice(2) : hex;
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return new TextDecoder().decode(bytes).replace(/\0+$/, "");
}

function pad32(h) { return h.padStart(64, "0"); }
function padRight32(h) { return h.length % 64 === 0 ? h : h + "0".repeat(64 - (h.length % 64)); }

function encodeChatCall(promptStr) {
  const payload = utf8ToHex(promptStr);
  return SELECTORS.chat + pad32("20") + pad32((payload.length / 2).toString(16)) + padRight32(payload);
}

function encodeReplayCall(promptStr, seedHex) {
  const payload = utf8ToHex(promptStr);
  const cleanSeed = seedHex.replace(/^0x/, "").padStart(64, "0").slice(0, 64);
  return SELECTORS.replay + pad32("40") + cleanSeed + pad32((payload.length / 2).toString(16)) + padRight32(payload);
}

function decodeChatResponse(resultHex) {
  const clean = resultHex.startsWith("0x") ? resultHex.slice(2) : resultHex;
  if (clean.length < 128) throw new Error("Empty ABI response");
  const word0 = parseInt(clean.slice(0, 64), 16);
  const word1 = parseInt(clean.slice(64, 128), 16);

  // Struct (bytes prompt, bytes reply, bytes32 seed)
  if (word0 === 32 && word1 === 96 && clean.length >= 256) {
    const structStart = 64;
    const replyOff = structStart + parseInt(clean.slice(structStart + 64, structStart + 128), 16) * 2;
    const seed = "0x" + clean.slice(structStart + 128, structStart + 192);
    const len = parseInt(clean.slice(replyOff, replyOff + 64), 16);
    return { reply: hexToUtf8(clean.slice(replyOff + 64, replyOff + 64 + len * 2)), seed };
  }
  if (word0 === 64) {
    const seed = "0x" + clean.slice(64, 128);
    const len = parseInt(clean.slice(128, 192), 16);
    return { reply: hexToUtf8(clean.slice(192, 192 + len * 2)), seed };
  }
  throw new Error("Unrecognized ABI layout");
}

// ---------- Ethereum L1 Multi-RPC ----------
async function ethCall(data) {
  let lastErr = null;
  for (const rpc of ETH_RPCS) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 12000);
      const res = await fetch(rpc, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ctrl.signal,
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "eth_call",
          params: [{ to: CHATEVM_ADDRESS, data }, "latest"],
        }),
      });
      clearTimeout(timer);
      const json = await res.json();
      if (json.error) {
        const msg = json.error.message || JSON.stringify(json.error);
        if (msg.toLowerCase().includes("revert") || msg.toLowerCase().includes("too long")) {
          const e = new Error(msg);
          e.isRevert = true;
          throw e;
        }
        throw new Error(msg);
      }
      return { result: json.result, rpc };
    } catch (err) {
      if (err.isRevert) throw err;
      lastErr = err;
    }
  }
  throw lastErr || new Error("RPC failed");
}

async function askChatEVM(rawPrompt) {
  let words = rawPrompt.toLowerCase().replace(/[^a-z0-9\s:]/g, " ").trim().split(/\s+/).filter(Boolean);
  if (words.length > 6) words = words.slice(0, 6);
  if (words.length === 0) words = ["hello", "pet"];

  while (words.length >= 1) {
    const prompt = words.join(" ");
    try {
      const { result, rpc } = await ethCall(encodeChatCall(prompt));
      const decoded = decodeChatResponse(result);
      return { prompt, reply: decoded.reply || "...", seed: decoded.seed, rpc };
    } catch (err) {
      if (err.isRevert && words.length > 1) {
        words.pop();
        continue;
      }
      throw err;
    }
  }
  throw new Error("12-token limit exceeded");
}

// ---------- 8-bit Audio Synth (Music + SFX) ----------
let audioCtx = null;
let bgmTimer = null;
let bgmStep = 0;
const BGM_NOTES = [261.63, 329.63, 392.0, 523.25, 392.0, 329.63, 293.66, 349.23, 440.0, 349.23, 329.63, 261.63];

function ensureAudioCtx() {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
    return audioCtx;
  } catch (_) {
    return null;
  }
}

function playTone(freq, duration = 0.1, type = "square", vol = 0.16, delay = 0) {
  const ctx = ensureAudioCtx();
  if (!ctx || !state.soundOn) return;
  try {
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(vol, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + duration + 0.01);
  } catch (_) {}
}

function startBgm() {
  stopBgm();
  if (!state.soundOn) return;
  bgmTimer = setInterval(() => {
    if (!state.soundOn) return;
    const note = BGM_NOTES[bgmStep % BGM_NOTES.length];
    bgmStep++;
    playTone(note, 0.18, "triangle", 0.07, 0);
  }, 260);
}

function stopBgm() {
  if (bgmTimer) {
    clearInterval(bgmTimer);
    bgmTimer = null;
  }
}

function playSeedChirp(seedHex) {
  if (!state.soundOn) return;
  const b0 = parseInt(seedHex.slice(2, 4) || "40", 16);
  const b1 = parseInt(seedHex.slice(4, 6) || "60", 16);
  const b2 = parseInt(seedHex.slice(6, 8) || "80", 16);
  playTone(280 + (b0 % 12) * 35, 0.09, "square", 0.18, 0);
  playTone(360 + (b1 % 10) * 40, 0.09, "square", 0.18, 0.09);
  playTone(440 + (b2 % 10) * 45, 0.12, "square", 0.18, 0.18);
}

// ---------- Procedural 8-bit Tamagotchi Renderer ----------
function drawPixelSprite(ctx, seedHex, stageIdx, startX, startY, px = 8, blink = false) {
  const seed = seedHex.replace(/^0x/, "").padEnd(64, "a");
  const bytes = [];
  for (let i = 0; i < 16; i++) bytes.push(parseInt(seed.slice(i * 2, i * 2 + 2), 16));

  ctx.fillStyle = "#1e2a18";
  for (let row = 0; row < 8; row++) {
    const mask = bytes[row % bytes.length];
    for (let col = 0; col < 4; col++) {
      let filled = false;
      if (stageIdx === 0) {
        const egg = [0x18, 0x3c, 0x7e, 0x7e, 0x7e, 0x7e, 0x3c, 0x18][row];
        filled = Boolean((egg >> (7 - col)) & 1);
      } else {
        const core = row >= 2 && row <= 6 && col >= 1;
        filled = core || Boolean((mask >> col) & 1);
      }
      if (filled) {
        ctx.fillRect(startX + col * px, startY + row * px, px - 1, px - 1);
        ctx.fillRect(startX + (7 - col) * px, startY + row * px, px - 1, px - 1);
      }
    }
  }

  if (stageIdx >= 1 && !blink) {
    ctx.fillStyle = "#c7d3b4";
    ctx.fillRect(startX + 2 * px, startY + 3 * px, px - 1, px - 1);
    ctx.fillRect(startX + 5 * px, startY + 3 * px, px - 1, px - 1);
  }
  if (stageIdx >= 2) {
    ctx.fillStyle = "#1e2a18";
    ctx.fillRect(startX + 1 * px, startY - px, px - 1, px - 1);
    ctx.fillRect(startX + 6 * px, startY - px, px - 1, px - 1);
  }
}

function drawPet() {
  const ctx = els.petCanvas.getContext("2d");
  const w = els.petCanvas.width;
  const h = els.petCanvas.height;
  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = "rgba(30, 42, 24, 0.06)";
  for (let x = 0; x < w; x += 8) ctx.fillRect(x, 0, 1, h);
  for (let y = 0; y < h; y += 8) ctx.fillRect(0, y, w, 1);

  const stageIdx = STAGES.reduce((acc, s, idx) => (state.xp >= s.minXp ? idx : acc), 0);
  els.petStage.textContent = state.mode === "catch"
    ? `CATCH MODE (${state.catchLeft}s)`
    : state.mode === "duel"
    ? "EVM DUEL ARENA"
    : STAGES[stageIdx].name;

  const blink = state.animTick % 45 < 3;

  if (state.mode === "catch") {
    // Update falling snacks
    if (Math.random() < 0.28) {
      state.snacks.push({ x: 16 + Math.floor(Math.random() * (w - 36)), y: 8 });
    }
    ctx.fillStyle = "#1e2a18";
    ctx.font = "bold 11px monospace";
    ctx.fillText(`SCORE: ${state.catchScore} (TAP L/R)`, 8, 14);

    state.snacks = state.snacks.filter((s) => {
      s.y += 6;
      ctx.fillStyle = "#1e2a18";
      ctx.fillRect(s.x, s.y, 10, 10);
      ctx.fillStyle = "#c7d3b4";
      ctx.fillRect(s.x + 3, s.y + 3, 4, 4);

      if (s.y >= 88 && s.y <= 130 && s.x + 10 >= state.petX && s.x <= state.petX + 48) {
        state.catchScore++;
        state.xp = Math.min(100, state.xp + 2);
        state.eatFlash = 6;
        playSeedChirp(state.currentSeed);
        updateBars();
        return false;
      }
      return s.y < h;
    });

    drawPixelSprite(ctx, state.currentSeed, Math.max(1, stageIdx), state.petX, 88, 6, blink);
    state.animTick++;
    return;
  }

  if (state.mode === "duel" && state.duelData) {
    const d = state.duelData;
    const sx = d.shake > 0 ? (Math.random() > 0.5 ? 4 : -4) : 0;
    const sy = d.shake > 0 ? (Math.random() > 0.5 ? 3 : -3) : 0;
    if (d.shake > 0) d.shake--;

    ctx.save();
    ctx.translate(sx, sy);
    ctx.fillStyle = "#1e2a18";
    ctx.font = "bold 10px monospace";
    ctx.fillText(`#${d.a.id} HP:${d.hpA}`, 12, 16);
    ctx.fillText(`#${d.b.id} HP:${d.hpB}`, 140, 16);
    ctx.strokeStyle = "#1e2a18";
    ctx.strokeRect(12, 20, 80, 6);
    ctx.strokeRect(140, 20, 80, 6);
    ctx.fillRect(12, 20, Math.max(0, d.hpA * 0.8), 6);
    ctx.fillRect(140, 20, Math.max(0, d.hpB * 0.8), 6);

    const bobA = d.ko === "A" ? 26 : Math.round(Math.sin(state.animTick * 0.25) * 2);
    const bobB = d.ko === "B" ? 26 : Math.round(Math.cos(state.animTick * 0.25) * 2);

    if (d.flashA <= 0 || d.flashA % 2 === 0) {
      drawPixelSprite(ctx, d.seedA, d.ko === "A" ? 1 : 2, d.xA, 54 + bobA, 6, blink);
    }
    if (d.flashB <= 0 || d.flashB % 2 === 0) {
      drawPixelSprite(ctx, d.seedB, d.ko === "B" ? 1 : 2, d.xB, 54 + bobB, 6, blink);
    }
    if (d.flashA > 0) d.flashA--;
    if (d.flashB > 0) d.flashB--;

    // Projectile pixel fireball
    if (d.projActive) {
      ctx.fillStyle = "#1e2a18";
      ctx.fillRect(d.projX, 72, 12, 8);
      ctx.fillStyle = "#c7d3b4";
      ctx.fillRect(d.projX + 3, 74, 4, 4);
    }

    // Floating damage / KO banner
    if (d.banner) {
      ctx.fillStyle = "#1e2a18";
      ctx.font = "bold 12px monospace";
      ctx.fillText(d.banner, d.bannerX || 94, 44);
    } else {
      ctx.font = "bold 11px monospace";
      ctx.fillText("VS", 112, 80);
    }

    ctx.restore();
    state.animTick++;
    return;
  }

  // Idle mode: Original-sized Gotchi catching marching claim title letters
  const px = 8;
  const spriteSize = 8 * px;
  const baseX = 24;

  if (state.pacLetters.length === 0 && state.claims.length > 0) {
    const fallbackClaim = state.claims[Math.floor(Math.random() * state.claims.length)];
    spawnPacLetters(fallbackClaim.title);
  }

  let targetY = 48;
  if (state.pacLetters.length > 0) {
    const nextL = state.pacLetters[0];
    targetY = Math.max(12, Math.min(84, nextL.y - 28));
  }
  state.pacY += (targetY - state.pacY) * 0.25;
  const bobY = Math.round(Math.sin(state.animTick * 0.2) * 3);
  const lungeX = state.eatFlash > 0 ? 8 : 0;
  const startX = baseX + lungeX;
  const startY = Math.round(state.pacY) + bobY;

  drawPixelSprite(ctx, state.currentSeed, stageIdx, startX, startY, px, blink);

  // Move and render marching letters from right to left
  ctx.font = "bold 12px monospace";
  const remaining = [];
  for (const l of state.pacLetters) {
    l.x -= 2.6;
    if (l.x <= startX + spriteSize - 6 && Math.abs((l.y - 28) - state.pacY) < 28) {
      state.eatFlash = 5;
      continue; // Caught by Gotchi
    }
    if (l.x > -12) {
      ctx.fillStyle = "#1e2a18";
      ctx.fillText(l.ch, l.x, l.y);
      remaining.push(l);
    }
  }
  state.pacLetters = remaining;

  if (state.eatFlash > 0) {
    state.eatFlash--;
    ctx.fillStyle = "#1e2a18";
    ctx.font = "bold 11px monospace";
    ctx.fillText("NOM!", startX + spriteSize + 4, startY + 10);
  }
  if (state.loveFlash > 0) {
    state.loveFlash--;
    ctx.fillStyle = "#1e2a18";
    ctx.font = "bold 12px monospace";
    ctx.fillText("♥ +2 XP", startX + spriteSize + 4, startY + 24);
  }

  ctx.fillStyle = "rgba(30, 42, 24, 0.2)";
  ctx.fillRect(startX + 4, startY + spriteSize + 2, spriteSize - 8, 3);
  state.animTick++;
}

// ---------- Status & Logs ----------
function setPill(el, mode, text) {
  el.classList.remove("loading", "error");
  if (mode) el.classList.add(mode);
  el.querySelector("span:last-child").textContent = text;
}

function updateBars() {
  els.barHunger.style.width = `${Math.max(5, Math.min(100, state.hunger))}%`;
  els.barChaos.style.width = `${Math.max(5, Math.min(100, state.chaos))}%`;
  els.barXp.style.width = `${Math.max(5, Math.min(100, state.xp))}%`;
  els.eatenCount.textContent = `${state.eatenCount} claims eaten`;
}

function appendLog(sourceLabel, proof) {
  const empty = els.brainLog.querySelector(".log-empty");
  if (empty) empty.remove();

  const item = document.createElement("div");
  item.className = "log-item";
  item.innerHTML = `
    <div class="log-meta">${sourceLabel} • prompt: "${proof.prompt}" • seed: ${proof.seed.slice(0, 12)}…</div>
    <div class="log-reply">“${proof.reply}”</div>
  `;
  els.brainLog.prepend(item);
  while (els.brainLog.children.length > 20) {
    els.brainLog.lastChild.remove();
  }
}

// ---------- Autonomous Core Loop ----------
async function loadPoidhFeed(chain, bountyId) {
  state.chain = chain;
  state.bountyId = Number(bountyId);
  state.claimCursor = 0;
  setPill(els.poidhPill, "loading", `poidh: Loading ${chain} #${bountyId}...`);

  try {
    const res = await fetch(`https://poidh.xyz/${chain}/bounty/${bountyId}/data`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const bObj = data.bounty || data;
    state.bountyInfo = {
      title: bObj.title || bObj.name || "",
      description: bObj.description || "",
    };
    if (els.bountyOpenLink) {
      els.bountyOpenLink.href = `https://poidh.xyz/${chain}/bounty/${bountyId}`;
    }
    const rawClaims = Array.isArray(data.claims) ? data.claims : (data.bounty?.claims || []);
    state.claims = rawClaims.map((c, idx) => ({
      id: c.claimId ?? c.id ?? String(idx + 1),
      title: c.title || `Claim #${c.claimId || idx + 1}`,
      uri: (c.uri || c.url || "").startsWith("ipfs://")
        ? "https://ipfs.io/ipfs/" + (c.uri || c.url).slice(7)
        : (c.uri || c.url || ""),
    }));
    setPill(els.poidhPill, "", `poidh: ${chain} #${bountyId} (${state.claims.length})`);
    await feedNextClaimAuto();
  } catch (err) {
    setPill(els.poidhPill, "error", "poidh: Feed error");
    els.petSpeech.textContent = `Could not reach poidh feed: ${err.message}`;
  }
}

function spawnPacLetters(titleText) {
  const words = (titleText || "poidh snack").trim().split(/\s+/).filter(Boolean).slice(0, 6);
  const lanes = [34, 76, 118];
  const letters = [];
  let cursorX = 244;
  words.forEach((word, wIdx) => {
    const laneY = lanes[(wIdx + Math.floor(Math.random() * 2)) % lanes.length];
    for (const ch of word) {
      letters.push({ ch, x: cursorX, y: laneY });
      cursorX += 11;
    }
    cursorX += 16;
  });
  state.pacLetters = letters;
}

async function feedNextClaimAuto() {
  if (state.isInferring || state.claims.length === 0) return;
  const claim = state.claims[state.claimCursor % state.claims.length];
  state.claimCursor++;

  els.mealTitle.textContent = `#${claim.id} — ${claim.title}`;
  spawnPacLetters(claim.title);
  if (claim.uri) {
    els.mealThumb.hidden = false;
    els.mealThumb.src = claim.uri;
    els.mealThumb.onerror = () => (els.mealThumb.hidden = true);
  } else {
    els.mealThumb.hidden = true;
  }

  await runPetThought(`${state.persona} ${claim.title}`, `Ate poidh #${claim.id} (${state.persona})`);
}

async function runPetThought(promptText, label) {
  if (state.isInferring) return;
  state.isInferring = true;
  setPill(els.l1Pill, "loading", "L1: Thinking...");
  els.feedNowBtn.disabled = true;

  try {
    const proof = await askChatEVM(promptText);
    state.currentSeed = proof.seed;
    state.lastProof = proof;
    state.eatenCount++;
    state.eatFlash = 10;
    state.hunger = Math.min(100, state.hunger + 14);
    state.chaos = (state.chaos + (parseInt(proof.seed.slice(2, 4), 16) % 25)) % 100;
    state.xp = Math.min(100, state.xp + 4);

    els.petSpeech.textContent = `“${proof.reply}”`;
    els.replayBtn.disabled = false;
    els.verifyMsg.textContent = "";

    updateBars();
    updateBountyPreview(proof);
    appendLog(label, proof);
    playSeedChirp(proof.seed);
    setPill(els.l1Pill, "", "L1: Connected");
  } catch (err) {
    setPill(els.l1Pill, "error", "L1: Error");
    els.petSpeech.textContent = `Brain hiccup: ${err.message}`;
  } finally {
    state.isInferring = false;
    els.feedNowBtn.disabled = false;
    state.countdown = 25;
  }
}

// ---------- Interactive Mini-Game: Snack Catch ----------
let catchTimer = null;
function startCatchGame() {
  if (state.mode === "catch") return;
  state.mode = "catch";
  state.catchScore = 0;
  state.catchLeft = 15;
  state.snacks = [];
  state.petX = 96;
  els.petSpeech.textContent = "Tap LEFT or RIGHT on the LCD screen to catch falling poidh snacks!";

  if (catchTimer) clearInterval(catchTimer);
  catchTimer = setInterval(async () => {
    state.catchLeft--;
    if (state.catchLeft <= 0) {
      clearInterval(catchTimer);
      state.mode = "idle";
      state.hunger = Math.min(100, state.hunger + state.catchScore * 5);
      updateBars();
      await runPetThought(`happy ${state.catchScore} snacks`, `Snack Catch: ${state.catchScore} pts`);
    }
  }, 1000);
}

// ---------- Interactive Mode: Gotchi Duel ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function animateStrike(side, dmg, seed) {
  const d = state.duelData;
  // 1. Lunge forward
  if (side === "A") d.xA = 46; else d.xB = 138;
  await sleep(160);

  // 2. Launch pixel fireball
  d.projActive = true;
  const startX = side === "A" ? 78 : 138;
  const endX = side === "A" ? 150 : 66;
  const steps = 6;
  for (let i = 0; i <= steps; i++) {
    d.projX = startX + ((endX - startX) * i) / steps;
    await sleep(45);
  }
  d.projActive = false;

  // 3. Impact + Shake + Flash + HP Drain
  if (side === "A") d.xA = 26; else d.xB = 158;
  d.shake = 6;
  if (side === "A") {
    d.flashB = 8;
    d.banner = `-${dmg}!`;
    d.bannerX = 160;
    const target = Math.max(0, d.hpB - dmg);
    while (d.hpB > target) { d.hpB = Math.max(target, d.hpB - 4); await sleep(35); }
  } else {
    d.flashA = 8;
    d.banner = `-${dmg}!`;
    d.bannerX = 32;
    const target = Math.max(0, d.hpA - dmg);
    while (d.hpA > target) { d.hpA = Math.max(target, d.hpA - 4); await sleep(35); }
  }
  playSeedChirp(seed);
  await sleep(550);
  d.banner = "";
}

async function startGotchiDuel() {
  if (state.claims.length < 2 || state.isInferring || state.mode === "duel") return;
  state.mode = "duel";
  els.duelBtn.disabled = true;

  const a = state.claims[Math.floor(Math.random() * state.claims.length)];
  let b = state.claims[Math.floor(Math.random() * state.claims.length)];
  if (b.id === a.id) b = state.claims[(state.claims.indexOf(a) + 1) % state.claims.length];

  state.duelData = {
    a, b, hpA: 100, hpB: 100,
    xA: 26, xB: 158,
    seedA: state.currentSeed, seedB: state.currentSeed,
    flashA: 0, flashB: 0, shake: 0,
    projActive: false, projX: 0,
    banner: "FIGHT!", bannerX: 96, ko: null,
  };
  els.petSpeech.textContent = `⚔️ DUEL: #${a.id} vs #${b.id} — Ready!`;
  await sleep(900);
  state.duelData.banner = "";

  try {
    // Round 1: Pet A attacks
    els.petSpeech.textContent = `🔥 #${a.id} charges L1 attack...`;
    const pA = await askChatEVM(`attack ${a.title}`);
    state.duelData.seedA = pA.seed;
    const dmgA = 25 + (parseInt(pA.seed.slice(2, 4), 16) % 35);
    els.petSpeech.textContent = `#${a.id}: “${pA.reply}” (-${dmgA} HP!)`;
    appendLog(`Duel R1: #${a.id} (-${dmgA} HP)`, pA);
    await animateStrike("A", dmgA, pA.seed);

    // Round 2: Pet B counter-attacks
    els.petSpeech.textContent = `⚡ #${b.id} counters on Ethereum L1...`;
    const pB = await askChatEVM(`attack ${b.title}`);
    state.duelData.seedB = pB.seed;
    const dmgB = 25 + (parseInt(pB.seed.slice(2, 4), 16) % 35);
    els.petSpeech.textContent = `#${b.id}: “${pB.reply}” (-${dmgB} HP!)`;
    appendLog(`Duel R2: #${b.id} (-${dmgB} HP)`, pB);
    await animateStrike("B", dmgB, pB.seed);

    // Round 3: Final Finisher!
    const finisherSide = state.duelData.hpA >= state.duelData.hpB ? "A" : "B";
    const finisherClaim = finisherSide === "A" ? a : b;
    els.petSpeech.textContent = `💥 FINAL STRIKE by #${finisherClaim.id}!`;
    await animateStrike(finisherSide, 45, finisherSide === "A" ? pA.seed : pB.seed);

    state.duelData.ko = state.duelData.hpA >= state.duelData.hpB ? "B" : "A";
    const winner = state.duelData.ko === "B" ? a : b;
    state.duelData.banner = "K.O.!";
    state.duelData.bannerX = 98;
    els.petSpeech.textContent = `🏆 K.O.! #${winner.id} (${winner.title}) WINS THE ARENA!`;
    state.xp = Math.min(100, state.xp + 15);
    updateBars();
    await sleep(4500);
  } catch (err) {
    els.petSpeech.textContent = `Duel error: ${err.message}`;
  } finally {
    state.mode = "idle";
    els.duelBtn.disabled = false;
  }
}

// ---------- EVM Wallet: Mint Craving as Base Bounty ----------
function encodeCreateSoloBounty(name, desc) {
  const s1 = utf8ToHex(name);
  const s2 = utf8ToHex(desc);
  const s1Pad = padRight32(s1);
  const s2Pad = padRight32(s2);
  const off1 = 64;
  const off2 = 64 + 32 + s1Pad.length / 2;
  return "0xd4ea4227" + pad32(off1.toString(16)) + pad32(off2.toString(16)) +
    pad32((s1.length / 2).toString(16)) + s1Pad +
    pad32((s2.length / 2).toString(16)) + s2Pad;
}

const eip6963Providers = [];
window.addEventListener("eip6963:announceProvider", (ev) => {
  if (ev.detail?.provider && !eip6963Providers.includes(ev.detail.provider)) {
    eip6963Providers.push(ev.detail.provider);
  }
});
window.dispatchEvent(new Event("eip6963:requestProvider"));

const PROOF_CHALLENGES = [
  { emoji: "🍕", badge: "🍕 Feed Gotchi", title: "Feed POIDH-GOTCHI a Snack", step1: "Take a photo of whatever snack, coffee, or meal you're having right now." },
  { emoji: "🎨", badge: "🎨 Gotchi Fanart", title: "Draw POIDH-GOTCHI", step1: "Draw a quick doodle or pixel art of POIDH-GOTCHI on paper or a screen and snap a pic." },
  { emoji: "👾", badge: "👾 Gotchi Twin", title: "Find a Gotchi Twin", step1: "Snap a photo of a pet, plushie, or cute gadget that looks like POIDH-GOTCHI." },
  { emoji: "⚔️", badge: "⚔️ Gotchi Meme", title: "Make a Gotchi Meme", step1: "Make a funny meme or reaction pic based on POIDH-GOTCHI's mood." },
  { emoji: "🌇", badge: "🌇 Sky & Clouds", title: "Gotchi Sky Watch", step1: "Look outside and take a cool photo of the sky, clouds, or sunset." },
  { emoji: "💻", badge: "💻 Desk Raid", title: "Show Your Setup", step1: "Snap a quick photo of your desk, keyboard, or workspace." },
  { emoji: "🚶", badge: "🚶 Street Snap", title: "Cool Street Find", step1: "Take a photo of an interesting street sign, neon light, or cool spot outside." },
  { emoji: "✍️", badge: "✍️ Paper Note", title: "Sticky Note Challenge", step1: "Write POIDH-GOTCHI's mood on a sticky note or piece of paper and photograph it somewhere fun." },
  { emoji: "🎨", badge: "🎨 Color Hunt", title: "Same-Color Trio", step1: "Put 3 everyday items of the exact same color together and take a photo." },
  { emoji: "🪞", badge: "🪞 Reflection", title: "Mirror & Shadow Pic", step1: "Take a cool photo with a reflection in glass/water or an interesting shadow." },
  { emoji: "🕹️", badge: "🕹️ Retro Tech", title: "Old-School Gadget Hunt", step1: "Snap a photo of any retro gadget, old console, cassette, or pixel screen you have." },
  { emoji: "📄", badge: "📄 Origami Craft", title: "Quick Paper Craft", step1: "Fold a tiny paper boat, crane, or pixel shape and take a photo of it." },
  { emoji: "☕", badge: "☕ Brew Ritual", title: "Coffee or Tea Check", step1: "Take a photo of your coffee, tea, or drink next to something fun on your table." },
  { emoji: "🔢", badge: "🔢 Number Hunt", title: "Spot 16 or 01 IRL", step1: "Find the numbers '16' or '01' on a receipt, clock, or street sign and snap a pic." },
  { emoji: "🌿", badge: "🌿 Tiny Nature", title: "Tiny Nature Find", step1: "Take a photo of a leaf, flower, or small plant growing in a cool spot." },
  { emoji: "🎭", badge: "🎭 Pareidolia", title: "Hidden Monster Face", step1: "Find an everyday object (like a plug, cloud, or cup) that accidentally looks like a cute monster face." },
];

const QUEST_TWISTS = [
  { label: "POIDH Note", step2: "Put a tiny handwritten 'POIDH' note somewhere in the photo.", rule: "Make sure the 'POIDH' note is easy to read." },
  { label: "Good Light", step2: "Try taking it near a window or in nice sunlight.", rule: "Shot should use natural light." },
  { label: "Thumbs Up", step2: "Give a thumbs-up or peace sign in the corner of the pic.", rule: "Your hand sign needs to be visible." },
  { label: "Round Shape", step2: "Include something round or boxy in the background.", rule: "Make sure the background item is easy to spot." },
  { label: "Rhyme Title", step2: "Give your post a short, funny rhyming title.", rule: "Your claim title needs to rhyme." },
  { label: "Cool Angle", step2: "Shoot it from a fun low or top-down angle.", rule: "Keep the main subject clear." },
  { label: "Green Vibe", step2: "Include something green in the shot (like Gotchi's screen).", rule: "Something green must be visible in the photo." },
  { label: "Mix Textures", step2: "Show two different textures together (like wood and metal).", rule: "Both textures should be clear in the pic." },
  { label: "Near Screen", step2: "Take the photo right next to your phone, laptop, or keyboard.", rule: "Your screen or keyboard should be in the background." },
  { label: "3-Word Title", step2: "Keep your claim title to exactly 3 words.", rule: "Your title must be 3 words long." },
  { label: "Moody Shadow", step2: "Play with cool shadows or cozy night lighting.", rule: "Keep the subject clear even with dim lighting." },
  { label: "Pocket Item", step2: "Hold a coin, key, or small pocket item in the photo.", rule: "The small item needs to be visible." },
];

const QUEST_BRIDGES = [
  "POIDH-GOTCHI is stuck in this mood right now—help shift its vibe with a real photo!",
  "Gotchi just dropped this mood onchain. Show it something real to cheer it up!",
  "Want to change POIDH-GOTCHI's mood? Complete this quick quest to feed it:",
  "Gotchi is feeling this exact vibe today—match it or snap it out of it!",
  "Help turn POIDH-GOTCHI's mood around with a quick snapshot from your day:",
];

function buildBountyDraft(proof) {
  const reply = (proof?.reply || "hungry for onchain snacks").replace(/\s+/g, " ").trim();
  const seed = proof?.seed || state.currentSeed;
  const b0 = parseInt(seed.slice(-2) || "00", 16);
  const b1 = parseInt(seed.slice(-4, -2) || "00", 16);
  const b2 = parseInt(seed.slice(-6, -4) || "00", 16);
  const ch = PROOF_CHALLENGES[b0 % PROOF_CHALLENGES.length];
  const twist = QUEST_TWISTS[b1 % QUEST_TWISTS.length];
  const bridge = QUEST_BRIDGES[b2 % QUEST_BRIDGES.length];

  const title = `${ch.title} (${twist.label}) ${ch.emoji}`;
  const desc = [
    `Gotchi Mood: "${reply}"`,
    ``,
    bridge,
    ``,
    `What to do:`,
    `${ch.step1} ${twist.step2}`,
    ``,
    `Quick rules:`,
    `- Use your own real photo (no AI or Google images).`,
    `- ${twist.rule}`,
    `- One entry per person.`,
    `- POIDH-GOTCHI will judge and pick the winning entry!`,
  ].join("\n");
  return { badge: ch.badge, title, desc };
}

function buildPoidhTxUrl(title, desc) {
  const q = new URLSearchParams({
    action: "create_bounty",
    chain: "base",
    type: "solo",
    title,
    description: desc,
    amountEth: "0.001",
  });
  return `https://poidh.xyz/tx?${q.toString()}`;
}

async function handleMintCraving() {
  const { title, desc } = buildBountyDraft(state.lastProof);

  const provider = eip6963Providers[0] || window.ethereum || null;
  if (!provider) {
    navigator.clipboard?.writeText(`${title}\n\n${desc}`);
    const txUrl = buildPoidhTxUrl(title, desc);
    const dappUrl = window.location.href.replace(/^https?:\/\//, "");
    els.verifyMsg.innerHTML = `<a href="${txUrl}" target="_blank" rel="noopener" style="color:#22c55e;text-decoration:underline;font-weight:700;">Review &amp; Create on poidh.xyz &nearr;</a> or <a href="https://metamask.app.link/dapp/${dappUrl}" target="_blank" rel="noopener" style="color:#f59e0b;text-decoration:underline;">Open in MetaMask App &nearr;</a>`;
    return;
  }

  try {
    els.verifyMsg.textContent = "Connecting wallet on Base (min 0.001 ETH)...";
    const [from] = await provider.request({ method: "eth_requestAccounts" });
    const chainId = await provider.request({ method: "eth_chainId" });
    if (chainId !== "0x2105") {
      try {
        await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0x2105" }] });
      } catch (swErr) {
        if (swErr?.code === 4902) {
          await provider.request({
            method: "wallet_addEthereumChain",
            params: [{
              chainId: "0x2105", chainName: "Base",
              nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
              rpcUrls: ["https://mainnet.base.org"],
              blockExplorerUrls: ["https://basescan.org"],
            }],
          });
        } else throw swErr;
      }
    }

    const data = encodeCreateSoloBounty(title, desc);
    const value = "0x38d7ea4c68000"; // 0.001 ETH (poidh Base minimum)

    // Dry-run on Base before prompting wallet signature
    const simRes = await fetch("https://mainnet.base.org", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_estimateGas", params: [{ from, to: POIDH_BASE, value, data }] }),
    }).then((r) => r.json());
    if (simRes.error) throw new Error(`Base dry-run failed: ${simRes.error.message}`);

    els.verifyMsg.textContent = "Confirm 0.001 ETH bounty in your wallet...";
    const txHash = await provider.request({
      method: "eth_sendTransaction",
      params: [{ from, to: POIDH_BASE, value, data }],
    });
    els.verifyMsg.innerHTML = `✓ Bounty minted on Base! <a href="https://basescan.org/tx/${txHash}" target="_blank" style="color:#166534;text-decoration:underline;">View Tx &nearr;</a>`;
  } catch (err) {
    els.verifyMsg.textContent = err?.code === 4001 ? "Cancelled in wallet." : `Wallet error: ${err.message}`;
  }
}

async function handleVerifyReplay() {
  if (!state.lastProof) return;
  els.verifyMsg.textContent = "Verifying via replay() on Ethereum L1...";
  try {
    const { result } = await ethCall(encodeReplayCall(state.lastProof.prompt, state.lastProof.seed));
    const decoded = decodeChatResponse(result);
    els.verifyMsg.textContent = decoded.reply === state.lastProof.reply
      ? `✓ L1 VERIFIED: replay("${state.lastProof.prompt}", ${state.lastProof.seed.slice(0, 10)}...) matched!`
      : `Replay returned: ${decoded.reply}`;
  } catch (err) {
    els.verifyMsg.textContent = `Verify error: ${err.message}`;
  }
}

// ---------- Timers & Events ----------
setInterval(drawPet, 90);

setInterval(() => {
  if (!state.autoMode || state.mode !== "idle") {
    els.petCountdown.textContent = state.mode === "idle" ? "AUTO-FEED: PAUSED" : "GAME ACTIVE";
    return;
  }
  state.countdown--;
  els.petCountdown.textContent = `NEXT AUTO-FEED: ${state.countdown}s`;
  if (state.countdown <= 0) {
    state.hunger = Math.max(10, state.hunger - 8);
    updateBars();
    feedNextClaimAuto();
  }
}, 1000);

// Tap Canvas: Pet in Idle mode, Move Left/Right in Catch mode
els.petCanvas.addEventListener("click", (e) => {
  const rect = els.petCanvas.getBoundingClientRect();
  const relX = (e.clientX - rect.left) / rect.width;
  if (state.mode === "catch") {
    state.petX = relX < 0.5 ? Math.max(4, state.petX - 28) : Math.min(188, state.petX + 28);
  } else {
    state.loveFlash = 10;
    state.xp = Math.min(100, state.xp + 2);
    updateBars();
    playSeedChirp(state.currentSeed);
  }
});

document.addEventListener("keydown", (e) => {
  if (state.mode !== "catch") return;
  if (e.key === "ArrowLeft") state.petX = Math.max(4, state.petX - 24);
  if (e.key === "ArrowRight") state.petX = Math.min(188, state.petX + 24);
});

document.querySelectorAll(".persona-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".persona-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    state.persona = btn.dataset.prefix;
    els.verifyMsg.textContent = `Brain persona switched to: ${btn.textContent} ("${state.persona} ...")`;
  });
});

els.autoToggleBtn.addEventListener("click", () => {
  state.autoMode = !state.autoMode;
  els.autoToggleBtn.textContent = state.autoMode ? "AUTO: ON" : "AUTO: OFF";
  els.autoToggleBtn.classList.toggle("active", state.autoMode);
});

els.soundToggleBtn.addEventListener("click", () => {
  state.soundOn = !state.soundOn;
  els.soundToggleBtn.textContent = state.soundOn ? "SFX: ON" : "SFX: OFF";
  els.soundToggleBtn.classList.toggle("active", state.soundOn);
  if (state.soundOn) {
    ensureAudioCtx();
    playTone(523.25, 0.08, "square", 0.18, 0);
    playTone(659.25, 0.08, "square", 0.18, 0.08);
    playTone(783.99, 0.14, "square", 0.18, 0.16);
    startBgm();
  } else {
    stopBgm();
  }
});

function updateBountyPreview(proof) {
  const { badge, title, desc } = buildBountyDraft(proof);
  els.previewModeBadge.textContent = badge;
  els.previewTitle.textContent = title;
  els.previewDesc.textContent = desc;
  const link = document.getElementById("preview-poidh-link");
  if (link) link.href = buildPoidhTxUrl(title, desc);
}

els.feedNowBtn.addEventListener("click", () => { state.mode = "idle"; feedNextClaimAuto(); });
els.catchBtn.addEventListener("click", startCatchGame);
els.duelBtn.addEventListener("click", startGotchiDuel);
els.replayBtn.addEventListener("click", handleVerifyReplay);
els.previewMintBtn.addEventListener("click", handleMintCraving);
document.getElementById("preview-poidh-link")?.addEventListener("click", () => {
  navigator.clipboard?.writeText(`${els.previewTitle.textContent}\n\n${els.previewDesc.textContent}`);
});
els.previewCopyBtn.addEventListener("click", () => {
  navigator.clipboard?.writeText(`${els.previewTitle.textContent}\n${els.previewDesc.textContent}`);
  els.previewCopyBtn.textContent = "Copied!";
  setTimeout(() => (els.previewCopyBtn.textContent = "Copy Idea"), 1800);
});

els.instructForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const txt = els.instructInput.value.trim();
  if (!txt) return;
  els.instructInput.value = "";
  state.mode = "idle";
  runPetThought(txt, "User EVM Instruction");
});

els.sourceForm.addEventListener("submit", (e) => {
  e.preventDefault();
  loadPoidhFeed(els.chainSelect.value, els.bountyInput.value);
});

document.querySelectorAll(".chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    els.chainSelect.value = chip.dataset.chain;
    els.bountyInput.value = chip.dataset.id;
    loadPoidhFeed(chip.dataset.chain, chip.dataset.id);
  });
});

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return "0x" + Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

function extractTargetQuote(title, desc) {
  const m = (desc || "").match(/"([^"]{4,120})"/);
  if (m) return m[1].trim();
  const t = (title || "").match(/"([^"]{4,120})"/);
  return (t ? t[1] : title || "").trim();
}

function textSimilarity(a, b) {
  const norm = (s) => s.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const sa = norm(a);
  const sb = norm(b);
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
  const ba = bigrams(sa);
  const bb = bigrams(sb);
  let biHit = 0;
  for (const g of ba) if (bb.has(g)) biHit++;
  const bigramSim = (2 * biHit) / Math.max(ba.size + bb.size, 1);

  return Math.min(1, 0.6 * wordSim + 0.4 * bigramSim);
}

function isGotchiBounty(title, desc) {
  const txt = `${title || ""} ${desc || ""}`.toLowerCase();
  return txt.includes("poidh-gotchi") || txt.includes("chatevm replay(") || txt.includes("0x3165ad535cfde975687fcb1999a7b6f8e9b1c6d0");
}

async function judgeBountyClaims() {
  const resultsEl = els.judgeResults || document.getElementById("judge-results");
  const btnEl = els.judgeBtn || document.getElementById("judge-btn");
  const quickBtnEl = document.getElementById("quick-judge-btn");
  if (!resultsEl) {
    els.petSpeech.textContent = "UI #judge-results not found.";
    return;
  }
  if (!state.claims || state.claims.length === 0) {
    resultsEl.hidden = false;
    resultsEl.innerHTML = `<div class="judge-verdict">No claims found on bounty #${state.bountyId} yet (or feed is still loading).</div>`;
    els.petSpeech.textContent = `No claims available to judge on #${state.bountyId}.`;
    return;
  }

  try {
    if (btnEl) { btnEl.disabled = true; btnEl.textContent = "Judging via Server + L1..."; }
    if (quickBtnEl) { quickBtnEl.disabled = true; quickBtnEl.textContent = "Judging..."; }
    resultsEl.hidden = false;
    const bTitle = state.bountyInfo?.title || `Bounty #${state.bountyId}`;
    const bDesc = state.bountyInfo?.description || "";
    resultsEl.innerHTML = `<div class="judge-verdict">Evaluating (${state.claims.length}) claims via sealed Vercel Judge + ChatEVM L1...</div>`;
    els.petSpeech.textContent = `⚖️ Judging ${state.claims.length} claims on #${state.bountyId} via sealed L1 oracle...`;

    const jRes = await fetch("/api/judge", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chain: state.chain,
        bountyId: state.bountyId,
        bountyTitle: bTitle,
        bountyDesc: bDesc,
        claims: state.claims,
      }),
    });
    if (!jRes.ok) throw new Error(`Judge API HTTP ${jRes.status}`);
    const data = await jRes.json();
    const scored = data.scored || [];
    if (scored.length === 0) throw new Error("No claims returned by judge");

    const bannerHtml = data.verifiedGotchi
      ? `<div class="judge-banner verified">✓ Verified POIDH-GOTCHI Bounty — Sealed ChatEVM L1 Hash-Match (75%) + Requirement (25%) active.</div>`
      : `<div class="judge-banner warn">⚠️ Warning: Bounty #${state.bountyId} was NOT created via POIDH-GOTCHI. Scores below are for fun only — final winner depends on the bounty creator.</div>`;

    resultsEl.innerHTML = bannerHtml + scored
      .map((item, idx) => {
        const c = item.claim;
        const badge = idx === 0 ? "🏆 #1 BEST MATCH" : `#${idx + 1}`;
        const thumbHtml = c.uri
          ? `<img class="judge-thumb" src="${c.uri}" alt="" onerror="this.style.display='none'" />`
          : "";
        const hashLabel = item.claimHashPrefix || (item.claimHash || "").slice(0, 12);
        return `
          <div class="judge-row ${idx === 0 ? "winner" : ""}">
            ${thumbHtml}
            <div class="judge-info">
              <div class="judge-top">
                <span>${badge} • Claim #${c.id} (${c.author || "anon"})</span>
                <span class="judge-score">${item.total}/100</span>
              </div>
              <div class="judge-title">${c.title}</div>
              <div class="judge-verdict">Hash ${hashLabel}… • Hash-Match ${item.hashScore}/75 + Req ${item.reqScore}/25 — ${item.verdict}</div>
            </div>
          </div>
        `;
      })
      .join("");

    const top = scored[0];
    els.petSpeech.textContent = `🏆 Gotchi picks Claim #${top.claim.id} (${top.total}/100): ${top.verdict}`;
  } catch (err) {
    resultsEl.hidden = false;
    resultsEl.innerHTML = `<div class="judge-verdict">Judge error: ${err.message}</div>`;
    els.petSpeech.textContent = `Judge error: ${err.message}`;
  } finally {
    if (btnEl) { btnEl.disabled = false; btnEl.textContent = "🏆 Judge & Rank Claims"; }
    if (quickBtnEl) { quickBtnEl.disabled = false; quickBtnEl.textContent = "🏆 Judge"; }
  }
}

document.getElementById("judge-btn")?.addEventListener("click", judgeBountyClaims);
document.getElementById("quick-judge-btn")?.addEventListener("click", () => {
  const resultsEl = els.judgeResults || document.getElementById("judge-results");
  resultsEl?.scrollIntoView({ behavior: "smooth", block: "center" });
  judgeBountyClaims();
});

function buildShareText() {
  const stage = els.petStage?.textContent || "POIDH-GOTCHI";
  const quote = (state.lastProof?.reply || "Nomming live poidh claims on Ethereum L1!").replace(/\s+/g, " ").trim();
  const shortQuote = quote.length > 90 ? quote.slice(0, 87) + "..." : quote;
  return `👾 My POIDH-GOTCHI (${stage}) just ran on Ethereum L1 via @chatevm:\n\n“${shortQuote}”\n\nEating @poidhxyz bounty #${state.bountyId} claims & judging winners onchain! Try it live 👇`;
}

document.getElementById("share-farcaster-btn")?.addEventListener("click", () => {
  const appUrl = "https://poidh-gotchi.vercel.app";
  const text = encodeURIComponent(buildShareText());
  const embed = encodeURIComponent(appUrl);
  window.open(`https://warpcast.com/~/compose?text=${text}&embeds[]=${embed}`, "_blank", "noopener,noreferrer");
});

document.getElementById("share-x-btn")?.addEventListener("click", () => {
  const appUrl = "https://poidh-gotchi.vercel.app/?v=3";
  const text = encodeURIComponent(buildShareText());
  const url = encodeURIComponent(appUrl);
  window.open(`https://twitter.com/intent/tweet?text=${text}&url=${url}`, "_blank", "noopener,noreferrer");
});

// Boot automatically!
updateBars();
loadPoidhFeed("base", 1601);

import("https://esm.sh/@farcaster/miniapp-sdk").then(({ sdk }) => sdk?.actions?.ready?.()).catch(() => {});
