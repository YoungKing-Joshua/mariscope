"""MARISCOPE API: proxies and caches Global Fishing Watch. The token never leaves the server."""
import os, time, datetime as dt
import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware

load_dotenv(os.path.join(os.path.dirname(__file__), "..", "..", ".env"))
TOKEN = os.environ.get("GFW_API_TOKEN", "")
B = "https://gateway.api.globalfishingwatch.org/v3"
EEZ = {"dataset": "public-eez-areas", "id": "8400"}  # Ghana, verified
app = FastAPI(title="MARISCOPE API")
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"], allow_methods=["GET"])
_cache: dict = {}
TTL = 3600

def cached(key, fn):
    hit = _cache.get(key)
    if hit and time.time() - hit[0] < TTL:
        return hit[1]
    val = fn()
    _cache[key] = (time.time(), val)
    return val

def client():
    if not TOKEN:
        raise HTTPException(503, "GFW_API_TOKEN missing on server")
    return httpx.Client(headers={"Authorization": f"Bearer {TOKEN}"}, timeout=120)

def check(s, e):
    try:
        a, b = dt.date.fromisoformat(s), dt.date.fromisoformat(e)
    except ValueError:
        raise HTTPException(400, "dates must be YYYY-MM-DD")
    if a > b or (b - a).days > 366:
        raise HTTPException(400, "invalid range (max 366 days)")

@app.get("/api/meta")
def meta():
    end = dt.date.today() - dt.timedelta(days=3)
    return {"latest_expected": end.isoformat(), "lag_note": "GFW data lags ~72 hours; recent activity, not live tracking.",
            "credit": "Powered by Global Fishing Watch."}

@app.get("/api/effort")
def effort(start: str, end: str):
    """Apparent fishing hours per 0.01 deg cell and gear. Real GFW data."""
    check(start, end)
    def go():
        with client() as c:
            r = c.post(B + "/4wings/report", params={"spatial-resolution": "HIGH", "temporal-resolution": "ENTIRE",
                "group-by": "GEARTYPE", "datasets[0]": "public-global-fishing-effort:latest",
                "date-range": f"{start},{end}", "format": "JSON"}, json={"region": {"dataset": EEZ["dataset"], "id": int(EEZ["id"])}})
        if r.status_code != 200:
            raise HTTPException(502, f"GFW {r.status_code}")
        entries = r.json().get("entries") or [{}]
        rows = next(iter(entries[0].values()), [])
        return {"cells": [{"lat": x["lat"], "lon": x["lon"], "gear": x["geartype"], "hours": round(x["hours"], 2)} for x in rows]}
    return cached(("effort", start, end), go)

@app.get("/api/effort/monthly")
def effort_monthly(start: str, end: str):
    check(start, end)
    def go():
        with client() as c:
            r = c.post(B + "/4wings/report", params={"spatial-resolution": "LOW", "temporal-resolution": "MONTHLY",
                "group-by": "GEARTYPE", "datasets[0]": "public-global-fishing-effort:latest",
                "date-range": f"{start},{end}", "spatial-aggregation": "true", "format": "JSON"}, json={"region": {"dataset": EEZ["dataset"], "id": int(EEZ["id"])}})
        if r.status_code != 200:
            raise HTTPException(502, f"GFW {r.status_code}")
        entries = r.json().get("entries") or [{}]
        rows = next(iter(entries[0].values()), [])
        return {"rows": [{"month": x["date"], "gear": x["geartype"], "hours": round(x["hours"], 1)} for x in rows]}
    return cached(("monthly", start, end), go)

def events(dataset, start, end, cap=1000):
    out, off = [], 0
    with client() as c:
        while len(out) < cap:
            r = c.post(B + "/events", params={"limit": 200, "offset": off}, json={"datasets": [dataset], "startDate": start, "endDate": end, "regions": [EEZ]})
            if r.status_code not in (200, 201):
                raise HTTPException(502, f"GFW {r.status_code}")
            d = r.json(); out += d["entries"]
            if not d.get("nextOffset"):
                break
            off = d["nextOffset"]
    return out

@app.get("/api/vessels")
def vessels(start: str, end: str):
    """Vessels seen in fishing events (last event position per vessel). Not live positions."""
    check(start, end)
    def go():
        ev = events("public-global-fishing-events:latest", start, end)
        by = {}
        for e in ev:
            v = e["vessel"]; cur = by.get(v["id"])
            if not cur:
                cur = by[v["id"]] = {"id": v["id"], "name": v.get("name") or "Unnamed", "flag": v.get("flag"), "type": v.get("type"),
                    "ssvid": v.get("ssvid"), "events": 0, "hours": 0.0}
            cur["events"] += 1
            cur["hours"] += (dt.datetime.fromisoformat(e["end"].replace("Z", "+00:00")) - dt.datetime.fromisoformat(e["start"].replace("Z", "+00:00"))).total_seconds() / 3600
            if "last" not in cur or e["end"] > cur["last"]:
                cur.update(last=e["end"], lat=e["position"]["lat"], lon=e["position"]["lon"],
                           shore_km=(e.get("distances") or {}).get("endDistanceFromShoreKm"))
        for v in by.values():
            v["hours"] = round(v["hours"], 1)
        return {"vessels": list(by.values()), "events_used": len(ev), "truncated": len(ev) >= 1000}
    return cached(("vessels", start, end), go)

@app.get("/api/ports")
def ports(start: str, end: str):
    """Ports seen in port-visit events (names from GFW anchorages)."""
    check(start, end)
    def go():
        ev = events("public-global-port-visits-events:latest", start, end, cap=1000)
        p = {}
        for e in ev:
            a = (e.get("port_visit") or {}).get("intermediateAnchorage") or (e.get("port_visit") or {}).get("startAnchorage") or {}
            if not a.get("id"): continue
            x = p.setdefault(a["id"], {"name": a.get("name") or a.get("topDestination") or "Anchorage", "lat": a.get("lat"), "lon": a.get("lon"), "visits": 0})
            x["visits"] += 1
        return {"ports": [v for v in p.values() if v["lat"] is not None]}
    return cached(("ports", start, end), go)
