// Is the sky dark on THIS screen? (owner request 2026-12-02: the bench offers stargazing at dusk and night.) The sky is
// cosmetic and personal (render/daynight.js: the shared cycle, always day, or the local clock), so the rules never read
// it; the renderer's own night factor decides what this farmer is offered. Pure until the controller sets a probe.
let probe = () => 0;

/** Give the probe: () -> the sky's night factor now, 0 (day) .. 1 (night). */
export function setSkyProbe(fn) { probe = typeof fn === 'function' ? fn : () => 0; }

/** True when the stars are out on this screen. */
export function skyIsDark() {
  try { return Number(probe()) >= 0.3; } catch { return false; }
}
