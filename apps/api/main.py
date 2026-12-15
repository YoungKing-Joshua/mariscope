"""MARISCOPE API: proxies and caches Global Fishing Watch. The token never leaves the server."""
import datetime as dt
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
import gfw
from gfw import B, EEZ, DS, cached, check, ok, request, events, hours

from contextlib import asynccontextmanager

@asynccontextmanager
async def lifespan(_app):
    import threading
    threading.Thread(target=warm, daemon=True).start()  # precompute the preset ranges in the background
    yield

app = FastAPI(title="MARISCOPE API", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"], allow_methods=["GET"])

@app.get("/api/meta")
def meta():
    return {"data_end": gfw.data_end(), "lag_note": "GFW data lags ~72 hours; recent activity, not live tracking.",
            "credit": "Powered by Global Fishing Watch."}

def report(group_hi, start, end):
    p = {"spatial-resolution": "HIGH" if group_hi else "LOW", "temporal-resolution": "ENTIRE" if group_hi else "MONTHLY",
         "group-by": "GEARTYPE", "datasets[0]": DS["effort"], "date-range": f"{start},{end}", "format": "JSON"}
    if not group_hi:
        p["spatial-aggregation"] = "true"
    d = ok(request("POST", "/4wings/report", params=p, json={"region": {"dataset": EEZ["dataset"], "id": int(EEZ["id"])}}))
    entries = d.get("entries") or [{}]
    return next(iter(entries[0].values()), [])

def effort_cells(start, end):
    return cached(("effort", start, end), lambda: [{"lat": x["lat"], "lon": x["lon"], "gear": x["geartype"], "hours": round(x["hours"], 2)} for x in report(True, start, end)], disk=True)

@app.get("/api/effort")
def effort(start: str, end: str):
    """Apparent fishing hours per 0.01 deg cell and gear. Real GFW data."""
    check(start, end)
    return {"cells": effort_cells(start, end)}

@app.get("/api/effort/monthly")
def effort_monthly(start: str, end: str):
    check(start, end)
    return {"rows": cached(("monthly", start, end), lambda: [{"month": x["date"], "gear": x["geartype"], "hours": round(x["hours"], 1)} for x in report(False, start, end)], disk=True)}

@app.get("/api/vessels")
def vessels(start: str, end: str):
    """Vessels seen in fishing events: last event position per vessel (not live)."""
    check(start, end)
    def go():
        ev = events("fishing", start, end)
        by = {}
        for e in ev:
            v = e["vessel"]
            cur = by.get(v["id"])
            if not cur:
                cur = by[v["id"]] = {"id": v["id"], "name": v.get("name") or "Unnamed", "flag": v.get("flag"), "type": v.get("type"),
                                     "ssvid": v.get("ssvid"), "events": 0, "hours": 0.0, "last": ""}
            cur["events"] += 1
            cur["hours"] += hours(e)
            if e["end"] > cur["last"]:
                cur.update(last=e["end"], lat=e["position"]["lat"], lon=e["position"]["lon"],
                           shore_km=(e.get("distances") or {}).get("endDistanceFromShoreKm"))
        g = gfw.gear_of(by.keys())
        for v in by.values():
            v["hours"] = round(v["hours"], 1)
            v["gear"] = g.get(v["id"])
        return {"vessels": list(by.values()), "events_used": len(ev)}
    return cached(("vessels", start, end), go, disk=True)

OFFSHORE = ("FIELD", "FPSO", "PLATFORM", "OFFSHORE")

def port_kind(name):
    n = (name or "").upper().strip()
    if not n or n == "GHANA" or any(w in n for w in OFFSHORE):
        return "offshore"
    return "port"

@app.get("/api/ports")
def ports(start: str, end: str):
    """Anchorages seen in port-visit events. Generic or oil-field names are marked offshore, not ports."""
    check(start, end)
    def go():
        p = {}
        for e in events("ports", start, end):
            pv = e.get("port_visit") or {}
            a = pv.get("intermediateAnchorage") or pv.get("startAnchorage") or {}
            if not a.get("id"):
                continue
            nm = a.get("name") or a.get("topDestination") or ""
            kind = port_kind(nm)
            label = nm.title() if kind == "port" else ("Offshore anchorage" + (f" ({nm.title()})" if nm and nm.upper() != "GHANA" else ""))
            x = p.setdefault(a["id"], {"name": label, "kind": kind, "lat": a.get("lat"), "lon": a.get("lon"), "visits": 0})
            x["visits"] += 1
        return {"ports": [v for v in p.values() if v["lat"] is not None]}
    return cached(("ports", start, end), go, disk=True)

@app.get("/api/flags")
def flags_ep(start: str, end: str):
    """Watch flags: indicators to review, never accusations."""
    check(start, end)
    import flags as fl
    def go():
        fs = fl.build(start, end, effort_cells(start, end), ports(start, end)["ports"])
        return {"flags": fs, "mpa_extent": {"lat": fl.MPA_BOX["lat"], "lon": fl.MPA_BOX["lon"]},
                "mpa_note": "Published extent only (bounding box). No official GIS polygon found; the legal boundary is not drawn.",
                "moving_together": "Not available: needs vessel tracks, which this token cannot read."}
    return cached(("flags", start, end), go, disk=True)

@app.get("/api/habitat")
def habitat_ep(start: str, end: str):
    """SST and chlorophyll habitat indicators (NOAA ERDDAP) plus a fishing-effort comparison. Not fish locations."""
    check(start, end)
    import habitat as hb
    h = hb.habitat(start, end)
    comparison = hb.compare(h, effort_cells(start, end))  # on the coarse cells
    return {**hb.refine(h), "comparison": comparison}

def sar(start, end, matched):
    p = {"spatial-resolution": "HIGH", "temporal-resolution": "ENTIRE", "datasets[0]": "public-global-sar-presence:latest",
         "date-range": f"{start},{end}", "format": "JSON", "group-by": "FLAG", "filters[0]": f"matched='{'true' if matched else 'false'}'"}
    d = ok(request("POST", "/4wings/report", params=p, json={"region": {"dataset": EEZ["dataset"], "id": int(EEZ["id"])}}))
    entries = d.get("entries") or [{}]
    return next(iter(entries[0].values()), [])

@app.get("/api/detections")
def detections(start: str, end: str):
    """GFW SAR (radar) vessel detections. Unmatched = no AIS match: a list to review, not a finding."""
    check(start, end)
    def go():
        import math
        off = [p for p in ports(start, end)["ports"] if p["kind"] == "offshore"]
        un = []
        for x in sar(start, end, False):
            near = any(math.hypot((x["lat"] - o["lat"]) * 111, (x["lon"] - o["lon"]) * 111 * math.cos(math.radians(x["lat"]))) < 6 for o in off)
            un.append({"lat": x["lat"], "lon": x["lon"], "detections": x["detections"], "near_offshore": near})
        ma = sar(start, end, True)
        return {"unmatched": un, "unmatched_total": sum(u["detections"] for u in un), "matched_total": sum(x["detections"] for x in ma),
                "note": "SAR scenes do not cover every place and day, and small wooden boats are often not detected. Unmatched means no AIS match was found, which has many innocent causes (AIS off, platforms, weak signal). Items to review only."}
    return cached(("det", start, end), go, disk=True)

def _fns():
    import flags as fl
    return {"effort_cells": effort_cells, "vessels": vessels, "ports": ports, "flags": flags_ep, "detections": detections}

@app.get("/api/summary")
def summary_ep(start: str, end: str):
    """Selected period vs the equal-length period before it."""
    check(start, end)
    import reports as rp
    ps, pe = rp.previous(start, end)
    def go():
        from concurrent.futures import ThreadPoolExecutor
        with ThreadPoolExecutor(2) as ex:  # the two periods are independent
            a, b = ex.submit(rp.summary, start, end, _fns()), ex.submit(rp.summary, ps, pe, _fns())
            return a.result(), b.result()
    cur, prev = cached(("summary", start, end), go, disk=True)
    return {"current": cur, "previous": prev, "rows": [{"metric": m, "current": a, "previous": b, "change": c} for m, a, b, c in rp.rows(cur, prev)], "limits": rp.LIMITS, "credit": rp.CREDIT}

@app.get("/api/report.csv")
def report_csv(start: str, end: str):
    from fastapi.responses import Response
    s = summary_ep(start, end)
    import reports as rp
    return Response(rp.to_csv(s["current"], s["previous"]), media_type="text/csv", headers={"Content-Disposition": f"attachment; filename=mariscope_{start}_{end}.csv"})

@app.get("/api/report.pdf")
def report_pdf(start: str, end: str):
    from fastapi.responses import Response
    s = summary_ep(start, end)
    import reports as rp
    return Response(rp.to_pdf(s["current"], s["previous"]), media_type="application/pdf", headers={"Content-Disposition": f"attachment; filename=mariscope_{start}_{end}.pdf"})


# ---- warm-up: precompute the preset ranges in the background so the first visit is fast -----------------
PRESETS = (90, 30, 180)

def preset_ranges(data_end):
    e = dt.date.fromisoformat(data_end)
    return [((e - dt.timedelta(days=d)).isoformat(), data_end) for d in PRESETS]

def warm():
    import habitat as hb
    try:
        for s, e in preset_ranges(gfw.data_end()):
            for name, fn in (("effort", lambda: effort_cells(s, e)), ("vessels", lambda: vessels(s, e)), ("ports", lambda: ports(s, e)),
                             ("detections", lambda: detections(s, e)), ("flags", lambda: flags_ep(s, e)), ("monthly", lambda: effort_monthly(s, e)),
                             ("habitat", lambda: hb.habitat(s, e)), ("summary", lambda: summary_ep(s, e))):
                try:
                    fn()
                except Exception as ex:  # a failed warm-up must never stop the server
                    print("warm-up skipped", name, s, e, type(ex).__name__)
            print("warmed", s, e)
    except Exception as ex:
        print("warm-up failed", type(ex).__name__)

@app.get("/api/presets")
def presets():
    return {"ranges": [{"days": d, "start": s, "end": e} for d, (s, e) in zip(PRESETS, preset_ranges(gfw.data_end()))]}
