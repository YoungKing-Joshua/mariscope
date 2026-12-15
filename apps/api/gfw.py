"""Small GFW client: token stays server-side, retries, 1h cache, full event paging."""
import os, json, time, hashlib, threading, datetime as dt
import httpx
from dotenv import load_dotenv
from fastapi import HTTPException

load_dotenv(os.path.join(os.path.dirname(__file__), "..", "..", ".env"))
TOKEN = os.environ.get("GFW_API_TOKEN", "")
B = "https://gateway.api.globalfishingwatch.org/v3"
EEZ = {"dataset": "public-eez-areas", "id": "8400"}  # Ghana, verified
DS = {"fishing": "public-global-fishing-events:latest", "encounters": "public-global-encounters-events:latest",
      "loitering": "public-global-loitering-events:latest", "gaps": "public-global-gaps-events:latest",
      "ports": "public-global-port-visits-events:latest", "effort": "public-global-fishing-effort:latest",
      "identity": "public-global-vessel-identity:latest"}
_cache: dict = {}

CACHE_VERSION = 2  # bump when the shape or wording of cached results changes
DISK = os.path.join(os.path.dirname(__file__), ".cache")
_lock = threading.Lock()

def cached(key, fn, ttl=3600, disk=False):
    """In-memory cache; with disk=True results also persist in .cache/ (git-ignored) so restarts stay fast."""
    hit = _cache.get(key)
    if hit and time.time() - hit[0] < ttl:
        return hit[1]
    path = None
    if disk:
        path = os.path.join(DISK, hashlib.sha1(repr((CACHE_VERSION, key)).encode()).hexdigest()[:20] + ".json")
        if os.path.exists(path) and time.time() - os.path.getmtime(path) < max(ttl, 12 * 3600):
            try:
                val = json.load(open(path, encoding="utf8"))
                _cache[key] = (time.time(), val)
                return val
            except (OSError, ValueError):
                pass
    val = fn()
    _cache[key] = (time.time(), val)
    if path:
        with _lock:
            os.makedirs(DISK, exist_ok=True)
            json.dump(val, open(path, "w", encoding="utf8"))
    return val

def request(method, path, **kw):
    if not TOKEN:
        raise HTTPException(503, "GFW_API_TOKEN missing on server")
    last = None
    for i in range(3):
        try:
            r = httpx.request(method, B + path, headers={"Authorization": f"Bearer {TOKEN}"}, timeout=120, **kw)
            if r.status_code < 500 and r.status_code != 429:
                return r
            last = r.status_code
        except httpx.HTTPError as e:
            last = type(e).__name__
        time.sleep(1.5 * (i + 1))
    raise HTTPException(502, f"GFW unavailable ({last})")

def ok(r):
    if r.status_code not in (200, 201):
        raise HTTPException(502, f"GFW {r.status_code}")
    return r.json()

def check(s, e):
    try:
        a, b = dt.date.fromisoformat(s), dt.date.fromisoformat(e)
    except ValueError:
        raise HTTPException(400, "dates must be YYYY-MM-DD")
    if a > b or (b - a).days > 400:
        raise HTTPException(400, "invalid range (max 400 days)")

def data_end() -> str:
    """Last date GFW says its datasets cover (true freshness)."""
    def go():
        d = ok(request("GET", "/datasets/" + DS["fishing"]))
        return (d.get("endDate") or "")[:10]
    return cached("data_end", go, 1800)

def events(kind, start, end, cap=20000, extra=None):
    """All events in the Ghana EEZ, fully paged (results arrive oldest first)."""
    def go():
        out, off = [], 0
        while len(out) < cap:
            body = {"datasets": [DS[kind]], "startDate": start, "endDate": end, "regions": [EEZ]}
            body.update(extra or {})
            d = ok(request("POST", "/events", params={"limit": 200, "offset": off}, json=body))
            out += d["entries"]
            if not d.get("nextOffset"):
                break
            off = d["nextOffset"]
        return out
    return cached(("ev", kind, start, end, str(extra)), go, disk=True)

def hours(e):
    f = lambda s: dt.datetime.fromisoformat(s.replace("Z", "+00:00"))
    return (f(e["end"]) - f(e["start"])).total_seconds() / 3600

def gear_of(ids):
    """vessel id -> gear type (GFW identity, batched, cached for a day)."""
    out, ids = {}, sorted(set(ids))
    for i in range(0, len(ids), 40):
        chunk = ids[i:i + 40]
        def go(chunk=chunk):
            p = {"datasets[0]": DS["identity"]}
            p.update({f"ids[{j}]": v for j, v in enumerate(chunk)})
            return ok(request("GET", "/vessels", params=p)).get("entries", [])
        res = {}
        for ent in cached(("gear", tuple(chunk)), go, 86400):
            vid = {c["vesselId"] for c in ent.get("combinedSourcesInfo", [])} | {s["id"] for s in ent.get("selfReportedInfo", [])}
            gt = [g["name"].lower() for c in ent.get("combinedSourcesInfo", []) for g in c.get("geartypes", [])]
            for v in vid:
                res[v] = gt[-1] if gt else None
        for v in chunk:
            out[v] = res.get(v)
    return out
