# AIR PIANO 10 — 10 Fingers, 10 Keys

A real-time two-hand **10-finger air piano** powered by MediaPipe HandLandmarker and Web Audio. Works directly in any desktop or mobile browser (zero installation).

## Features

- **10 Fingers = 10 Keys:**
  - **Left Hand (`L5 → L1`):** Pinky, Ring, Middle, Index, Thumb → Keys 1–5
  - **Right Hand (`R1 → R5`):** Thumb, Index, Middle, Ring, Pinky → Keys 6–10
  - Curl/dip any finger down to trigger its note (polyphonic—play chords with all 10 fingers!).
- **Move Anywhere on the Keyboard:**
  - Use **−1 Oct / −1 / +1 / +1 Oct** buttons, the **range slider**, **Left/Right arrow keys**, or **click any key on the full C2–C7 keyboard strip** to shift your 10-key window.
- **Scales & Sounds:**
  - Switch between **White Keys (C Major)**, **Chromatic (with sharps)**, **C Pentatonic**, and **A Natural Minor**.
  - Choose from **Warm Piano**, **Electric Piano**, **Bright Synth**, and **Soft Organ**.
- **Phone & Desktop Ready:**
  - Responsive portrait layout, **Flip Camera** button, tap-to-play keys, and **Add to Home Screen** support.

## Publish Free on GitHub Pages

```bash
cd "Desktop/AIR PIANO 10"
gh repo create air-piano-10 --public --source=. --remote=origin --push
```

Then open **Settings → Pages** on GitHub, set **Source** to **Deploy from a branch** (`main` / `/ (root)`), and click **Save**.
