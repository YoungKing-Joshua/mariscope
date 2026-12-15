"""Watch flags: indicators to review, never accusations. Built only from real GFW data.

Not built: "moving together" (needs vessel tracks, which this token cannot read).
"""
import json, math, os, datetime as dt
import numpy as np
import gfw

EEZ_FILE = os.path.join(os.path.dirname(__file__), "..", "web", "public", "data", "ghana_eez.geojson")
# Published EXTENT of the Greater Cape Three Points MPA (declared 14 Apr 2026), from the official management framework:
# 4°38'19.15"-4°51'24.07" N, 1°47'49.25"-2°18'48.35" W. This is a bounding box only. The legal boundary is a schedule of
# survey coordinates that we could not find as GIS data, so the real polygon is NOT drawn.
MPA_BOX = {"lat": (4 + 38 / 60 + 19.15 / 3600, 4 + 51 / 60 + 24.07 / 3600), "lon": (-(2 + 18 / 60 + 48.35 / 3600), -(1 + 47 / 60 + 49.25 / 3600))}
MOVING = {"fishing", "carrier", "support", "bunker"}
EDGE_KM = 10.0
_segs = None

def edge_segments():
    """Long straight segments of the EEZ ring = maritime limits. Short dense ones = coastline, ignored."""
    global _segs
    if _segs is None:
        g = json.load(open(EEZ_FILE))
        out = []
        for f in g["features"]:
            polys = f["geometry"]["coordinates"] if f["geometry"]["type"] == "MultiPolygon" else [f["geometry"]["coordinates"]]
            for poly in polys:
                for ring in poly:
                    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
                        L = math.hypot((x2 - x1) * 111 * math.cos(math.radians((y1 + y2) / 2)), (y2 - y1) * 111)
                        if L > 8:
                            out.append((x1, y1, x2, y2))
        _segs = np.array(out)
    return _segs

def edge_km(lat, lon):
    s = edge_segments()
    k = 111 * math.cos(math.radians(lat))
    ax, ay, bx, by = (s[:, 0] - lon) * k, (s[:, 1] - lat) * 111, (s[:, 2] - lon) * k, (s[:, 3] - lat) * 111
    dx, dy = bx - ax, by - ay
    t = np.clip(-(ax * dx + ay * dy) / np.maximum(dx * dx + dy * dy, 1e-9), 0, 1)
    return float(np.min(np.hypot(ax + t * dx, ay + t * dy)))

def f(s): return dt.datetime.fromisoformat(s.replace("Z", "+00:00"))

def clip_hours(e, start, end):
    a, b = max(f(e["start"]), f(start + "T00:00:00+00:00")), min(f(e["end"]), f(end + "T23:59:59+00:00"))
    return max((b - a).total_seconds() / 3600, 0)

def build(start, end, cells, ports):
    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(3) as ex:  # fetch the three event types in parallel; results are cached
        list(ex.map(lambda k: gfw.events(k, start, end), ("gaps", "loitering", "encounters")))
    flags = []
    def add(kind, title, e, detail, lat, lon, when, v=None):
        flags.append({"id": f"{kind}-{len(flags)}", "kind": kind, "title": title, "detail": detail, "lat": lat, "lon": lon, "when": when[:10],
                      "vessel": (v or {}).get("name"), "ssvid": (v or {}).get("ssvid"), "flag": (v or {}).get("flag")})
    # AIS gaps (GFW gap events whose start falls in the window; skip gear/buoy records)
    for e in gfw.events("gaps", start, end):
        v = e["vessel"]; g = e.get("gap") or {}
        if v.get("type") not in MOVING or not (start <= e["start"][:10] <= end):
            continue
        dur = float(g.get("durationHours") or 0)
        if dur < 12 or dur > 24 * 60:
            continue
        add("gap", "AIS signal gap", e, f"No AIS signal received for {dur:.0f} h" + (" (GFW's model rates this gap as possibly intentional, which is only a statistical guess)" if g.get("intentionalDisabling") else "") + f"; began {(e.get('distances') or {}).get('startDistanceFromShoreKm', '?')} km from shore. Indicator to review: most gaps have ordinary causes such as weak satellite coverage, equipment or low power.",
            (g.get("offPosition") or e["position"])["lat"], (g.get("offPosition") or e["position"])["lon"], e["start"], v)
    # Loitering (clip to window, drop static platforms and non-moving types)
    for e in gfw.events("loitering", start, end):
        v = e["vessel"]; l = e.get("loitering") or {}
        if v.get("type") not in MOVING or float(l.get("averageSpeedKnots") or 0) < 0.05:
            continue
        h = clip_hours(e, start, end)
        if h < 24:
            continue
        add("loitering", "Extended loitering", e, f"Slow, local movement for about {h:.0f} h in the window (avg {float(l['averageSpeedKnots']):.1f} kn). Often just fishing, waiting or anchoring. Indicator to review.",
            e["position"]["lat"], e["position"]["lon"], e["end"], v)
    # Encounters (rare here: 22 in two years)
    seen = set()
    for e in gfw.events("encounters", start, end):
        if not (start <= e["start"][:10] <= end) or e["id"].split(".")[0] in seen:
            continue  # each meeting is listed once, not once per vessel
        seen.add(e["id"].split(".")[0])
        o = (e.get("encounter") or {}).get("vessel") or {}
        add("encounter", "Vessel encounter", e, f"Stayed close to {o.get('name') or 'another vessel'} ({o.get('type') or 'type n/a'}) for ~{clip_hours(e, start, end):.0f} h. Such meetings are common and often routine. Indicator to review.",
            e["position"]["lat"], e["position"]["lon"], e["start"], e["vessel"])
    # Fishing near EEZ edge / inside the published MPA extent (effort cells, so no vessel identity)
    top = sorted(cells, key=lambda c: -c["hours"])
    edge, mpa = {}, []
    for c in cells:
        if c["hours"] < 1:
            continue
        if MPA_BOX["lat"][0] <= c["lat"] <= MPA_BOX["lat"][1] and MPA_BOX["lon"][0] <= c["lon"] <= MPA_BOX["lon"][1]:
            mpa.append(c)
    # edge: bin to 0.1 deg to keep it cheap
    bins = {}
    for c in cells:
        k = (round(c["lat"], 1), round(c["lon"], 1)); b = bins.setdefault(k, {"lat": k[0], "lon": k[1], "hours": 0.0}); b["hours"] += c["hours"]
    for b in bins.values():
        if b["hours"] >= 3:
            d = edge_km(b["lat"], b["lon"])
            if d <= EDGE_KM:
                edge[(b["lat"], b["lon"])] = (b["hours"], d)
    for (la, lo), (h, d) in sorted(edge.items(), key=lambda x: -x[1][0])[:40]:
        flags.append({"id": f"edge-{la}-{lo}", "kind": "edge", "title": "Fishing effort near EEZ edge", "detail": f"About {h:.0f} apparent fishing hours within ~{d:.0f} km of the EEZ limit (0.1° cell). Effort cells carry no vessel identity. Indicator to review.", "lat": la, "lon": lo, "when": end, "vessel": None, "ssvid": None, "flag": None})
    if mpa:
        h = sum(c["hours"] for c in mpa)
        flags.append({"id": "mpa-box", "kind": "mpa", "title": "Fishing effort inside published MPA extent (approximate)", "detail": f"{h:.0f} apparent fishing hours in {len(mpa)} cells fall inside the bounding box of the Greater Cape Three Points MPA. The box is NOT the legal boundary (the polygon was not published as GIS data), so part of this may lie outside the MPA. Indicator to review.", "lat": float(np.mean([c['lat'] for c in mpa])), "lon": float(np.mean([c['lon'] for c in mpa])), "when": end, "vessel": None, "ssvid": None, "flag": None})
    # Port activity
    for p in sorted(ports, key=lambda p: -p["visits"])[:5]:
        flags.append({"id": f"port-{p['name']}", "kind": "port", "title": "Port activity" if p["kind"] == "port" else "Offshore anchorage activity", "detail": f"{p['visits']} port-visit events in the window at {p['name']}. Context on traffic levels, not a finding.", "lat": p["lat"], "lon": p["lon"], "when": end, "vessel": None, "ssvid": None, "flag": None})
    return flags
