// Lazy offline loader for MIT/CC0 mediastorm character art assets (0 KB loaded on portal landing!)
export const art = {};
const ART_NAMES = ["articulation","contacts","crew","crown","dermis","ensemble","fibres","hairline","levels","nuances","perimeter","pigment","textiles","wrists"];
let loadPromise = null;
export function loadMediastormArt(base = './art') {
  if (!loadPromise) {
    loadPromise = Promise.all(
      ART_NAMES.map(async (name) => {
        const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = ctrl ? setTimeout(() => ctrl.abort(), 15000) : null;
        try {
          const res = await fetch(`${base}/${name}.json`, ctrl ? { signal: ctrl.signal } : undefined);
          if (!res.ok) throw new Error(`Failed to load ${base}/${name}.json: ${res.status}`);
          art[name] = await res.json();
        } finally {
          if (timer !== null) clearTimeout(timer);
        }
      })
    )
      .then(() => art)
      .catch((err) => {
        // Release rejected singleton so retries can recover after transient network failures
        loadPromise = null;
        throw err;
      });
  }
  return loadPromise;
}
