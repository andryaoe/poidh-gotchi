# POIDH-GOTCHI

**An autonomous 8-bit onchain Tamagotchi whose brain lives on Ethereum L1 ([ChatEVM](https://chatevm.abxfs.app)) and whose food is live [poidh](https://poidh.xyz) bounty claims.**

Built for **[poidh Bounty #1601](https://poidh.xyz/base/bounty/1601)** (*"Build the coolest thing using ChatEVM x poidh"*).

---

## Features

- **Autonomous L1 Brain (ChatEVM):** Every thought, mood reaction, duel taunt, and bounty craving is generated via read-only `eth_call` to ChatEVM on Ethereum Mainnet (`0x3165Ad535cFde975687fcB1999a7b6F8E9b1C6D0`) with multi-RPC fallback and automatic BPE 12-token word trimming.
- **Live poidh Bounty Food Stream:** Fetches real bounty metadata & claims directly from `poidh.xyz/<chain>/bounty/<id>/data` across **Base**, **Arbitrum**, and **Ethereum**.
- **Persona Switcher:** Switch the Gotchi's personality (`roast`, `deep`, `art`, `yolo`) to change how it prompts ChatEVM and reacts to claims.
- **Interactive Modes:**
  - **Tap-to-Pet & Web Audio 8-bit Synth**
  - **Snack Catch Mini-Game (15s)**
  - **Animated 3-Round Gotchi Duel:** Challenge any two poidh claims head-to-head with pixel fireball projectiles, hit-flash, screen shake, smooth HP drain, and ChatEVM-judged winner.
- **Auto-Bounty Idea Preview & Mint Craving (Base):** Generates a fresh bounty title & description from ChatEVM's craving, runs a live Base `eth_estimateGas` dry-run, and lets you mint a real solo bounty directly on **PoidhV3 Base** (`0x5555Fa783936C260f77385b4E153B9725feF1719`, `0.001 ETH` minimum) using EIP-6963 / `window.ethereum`.

---

## Onchain Contracts & Endpoints

- **ChatEVM (Ethereum Mainnet):** [`0x3165Ad535cFde975687fcB1999a7b6F8E9b1C6D0`](https://etherscan.io/address/0x3165Ad535cFde975687fcB1999a7b6F8E9b1C6D0)
- **PoidhV3 (Base):** [`0x5555Fa783936C260f77385b4E153B9725feF1719`](https://basescan.org/address/0x5555Fa783936C260f77385b4E153B9725feF1719) (`createSoloBounty(string,string)`)
- **poidh Data API:** `https://poidh.xyz/<chain>/bounty/<id>/data`

---

## Run Locally

Zero build step — pure static HTML/CSS/ES Modules:

```bash
git clone https://github.com/andryaoe/poidh-gotchi.git
cd poidh-gotchi
python3 -m http.server 8080
```

Open `http://127.0.0.1:8080` in your browser (for wallet minting on mobile, deploy to HTTPS / Vercel and open inside MetaMask Mobile Browser).

---

## Credits

- **[ChatEVM](https://chatevm.abxfs.app)** by **[@RyleyOh](https://x.com/RyleyOh)** — 100% onchain LLM on Ethereum L1
- **[poidh](https://poidh.xyz)** — Permissionless onchain bounties on Base, Arbitrum, and Ethereum
- **License:** MIT
