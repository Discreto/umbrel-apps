// Makes the Umbrel dashboard installable on a phone. umbrelOS serves /site.webmanifest with an empty name and no
// start address, so Chrome on Android refuses to install it. This Worker runs for that one address only: it
// asks the Umbrel for its file as usual and fills in what is missing. Anything unexpected goes back untouched,
// and once umbrelOS fills these in itself, its own values are kept.
const MISSING = { id: "/", name: "Umbrel", short_name: "Umbrel", start_url: "/", scope: "/" };

export default {
  async fetch(request) {
    const answer = await fetch(request);
    if (request.method !== "GET" || !answer.ok) return answer;
    const original = answer.clone();
    try {
      const manifest = await answer.json();
      if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) return original;
      for (const [key, value] of Object.entries(MISSING)) manifest[key] ||= value;
      const headers = new Headers(answer.headers);
      for (const h of ["content-length", "content-encoding", "etag", "last-modified"]) headers.delete(h);
      headers.set("content-type", "application/manifest+json");
      return new Response(JSON.stringify(manifest), { status: 200, headers });
    } catch {
      return original;
    }
  },
};
