const HEART = "M12 20s-8-4.9-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 9c0 6.1-8 11-8 11z";
const HEART_MS = 1000;

/**
 * The heart a double tap draws where the finger was (decision-0018): it pops, settles, then rises
 * and fades, by transform and opacity only. `box` holds it and clips nothing it does not already.
 */
export function burstHeart(box: HTMLElement, clientX: number, clientY: number) {
  const rect = box.getBoundingClientRect();
  const heart = document.createElement("span");
  heart.className = "tap-heart";
  heart.setAttribute("aria-hidden", "true");
  heart.style.left = `${clientX - rect.left}px`;
  heart.style.top = `${clientY - rect.top}px`;
  // A small tilt either way, as Instagram's.
  heart.style.setProperty("--tilt", `${Math.round(Math.random() * 30 - 15)}deg`);
  heart.innerHTML = `<svg viewBox="0 0 24 24"><path d="${HEART}"/></svg>`;
  box.append(heart);
  setTimeout(() => heart.remove(), HEART_MS + 50);
}
