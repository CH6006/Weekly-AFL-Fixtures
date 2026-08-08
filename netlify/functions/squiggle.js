// Server-side proxy for the Squiggle AFL API.
//
// Squiggle's terms (https://api.squiggle.com.au/) require that bots identify
// themselves with a User-Agent containing a contact email, and that you fetch
// data yourself rather than have visitors' browsers hit the API directly.
// A browser can't set a custom User-Agent (it's a forbidden header), which is
// why this needs to run server-side. This function is that server side.
//
// >>> REPLACE THE EMAIL BELOW WITH YOUR REAL CONTACT EMAIL BEFORE DEPLOYING <<<
// Squiggle is now actively blocking non-compliant bot traffic, so skipping
// this step will likely just reproduce the reliability problems you started with.
const USER_AGENT = "AFL Fixture TV Display (contact: mick_131@hotmail.com)";

const UPSTREAM = "https://api.squiggle.com.au/";

// Small best-effort in-memory cache. Persists only while this function's
// container stays warm, but that's enough to stop us hammering Squiggle
// when the TV polls every 20-60s, and to serve slightly-stale data instead
// of an outright error if a single upstream request fails.
const cache = new Map();

const CACHE_MS = {
  teams: 60 * 60 * 1000, // logos/team info basically never change
  games: 15 * 1000,      // Squiggle itself only refreshes "games" every ~60s anyway
};

exports.handler = async (event) => {
  const params = event.queryStringParameters || {};

  if (!params.q) {
    return {
      statusCode: 400,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ error: "missing required q parameter" }),
    };
  }

  const search = new URLSearchParams(params).toString();
  const ttl = CACHE_MS[params.q] || 20 * 1000;
  const cached = cache.get(search);

  if (cached && Date.now() - cached.time < ttl) {
    return jsonResponse(cached.body);
  }

  try {
    const res = await fetch(`${UPSTREAM}?${search}`, {
      headers: { "User-Agent": USER_AGENT },
    });

    if (!res.ok) {
      throw new Error(`Squiggle responded with ${res.status}`);
    }

    const body = await res.text();
    cache.set(search, { time: Date.now(), body });
    return jsonResponse(body);
  } catch (err) {
    // Upstream hiccup - serve the last good copy rather than fail outright.
    if (cached) {
      return jsonResponse(cached.body);
    }
    return {
      statusCode: 502,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ error: String(err) }),
    };
  }
};

function jsonResponse(body) {
  return {
    statusCode: 200,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    body,
  };
}
