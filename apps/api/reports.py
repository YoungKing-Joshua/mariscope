"""Period summary, comparison, CSV and PDF. Everything comes from the same real GFW data as the map."""
import io, csv, datetime as dt
from collections import Counter

CREDIT = "Powered by Global Fishing Watch (globalfishingwatch.org). EEZ: Marine Regions (CC-BY). Habitat: NOAA CoastWatch ERDDAP."
LIMITS = [
    "Not an enforcement system. Flags are indicators to review, never accusations.",
    "'Apparent fishing' is a Global Fishing Watch algorithm estimate from AIS, not confirmed fishing.",
    "AIS misses most canoes and small boats, so artisanal fishing is largely invisible here.",
    "GFW data lags about 72 hours: this is recent activity, not live tracking.",
    "Vessel positions are the last fishing-event positions, not live positions.",
    "MPA: only the published extent (bounding box) is used; the legal polygon was not available as GIS data.",
    "Radar (SAR) scenes do not cover every place and day; unmatched detections have many innocent causes.",
]

def previous(start, end):
    s, e = dt.date.fromisoformat(start), dt.date.fromisoformat(end)
    n = (e - s).days
    pe = s - dt.timedelta(days=1)
    return (pe - dt.timedelta(days=n)).isoformat(), pe.isoformat()

def summary(start, end, fns):
    cells = fns["effort_cells"](start, end)
    gear = Counter()
    for c in cells:
        gear[c["gear"]] += c["hours"]
    ves = fns["vessels"](start, end)["vessels"]
    ports = fns["ports"](start, end)["ports"]
    fl = fns["flags"](start, end)["flags"]
    det = fns["detections"](start, end)
    kinds = Counter(f["kind"] for f in fl)
    return {"period": [start, end], "fishing_hours": round(sum(gear.values())), "fishing_hours_by_gear": {k: round(v) for k, v in gear.most_common()},
            "vessels_with_fishing_events": len(ves), "port_visits": sum(p["visits"] for p in ports if p["kind"] == "port"),
            "offshore_anchorage_visits": sum(p["visits"] for p in ports if p["kind"] == "offshore"),
            "flags": {k: kinds.get(k, 0) for k in ("gap", "loitering", "encounter", "edge")},
            "unmatched_radar_detections": det["unmatched_total"], "matched_radar_detections": det["matched_total"]}

def rows(cur, prev):
    def d(a, b):
        return "" if not b else f"{(a - b) / b * 100:+.0f}%"
    out = [("Apparent fishing hours", cur["fishing_hours"], prev["fishing_hours"]), ("Vessels with fishing events", cur["vessels_with_fishing_events"], prev["vessels_with_fishing_events"]),
           ("Port visits (ports)", cur["port_visits"], prev["port_visits"]), ("Offshore anchorage visits", cur["offshore_anchorage_visits"], prev["offshore_anchorage_visits"]),
           ("Indicator: AIS gaps", cur["flags"]["gap"], prev["flags"]["gap"]), ("Indicator: loitering", cur["flags"]["loitering"], prev["flags"]["loitering"]),
           ("Indicator: encounters", cur["flags"]["encounter"], prev["flags"]["encounter"]), ("Radar detections with no AIS match (to review)", cur["unmatched_radar_detections"], prev["unmatched_radar_detections"])]
    for g in sorted(set(cur["fishing_hours_by_gear"]) | set(prev["fishing_hours_by_gear"])):
        out.append((f"Fishing hours: {g.replace('_', ' ')}", cur["fishing_hours_by_gear"].get(g, 0), prev["fishing_hours_by_gear"].get(g, 0)))
    return [(m, a, b, d(a, b)) for m, a, b in out]

def to_csv(cur, prev):
    buf = io.StringIO(); w = csv.writer(buf)
    w.writerow(["MARISCOPE summary - Ghana EEZ"]); w.writerow(["Current period", *cur["period"]]); w.writerow(["Previous period", *prev["period"]])
    w.writerow([]); w.writerow(["Metric", "Current", "Previous", "Change"])
    w.writerows(rows(cur, prev)); w.writerow([])
    w.writerow(["Credit", CREDIT])
    for l in LIMITS:
        w.writerow(["Limit", l])
    return buf.getvalue()

def to_pdf(cur, prev):
    from reportlab.lib.pagesizes import A4
    from reportlab.lib import colors
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle
    st = getSampleStyleSheet(); buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, title="MARISCOPE summary", leftMargin=40, rightMargin=40, topMargin=40, bottomMargin=40)
    el = [Paragraph("MARISCOPE: Ghana maritime summary", st["Title"]),
          Paragraph(f"Period {cur['period'][0]} to {cur['period'][1]} compared with {prev['period'][0]} to {prev['period'][1]}. Generated {dt.date.today().isoformat()}.", st["Normal"]), Spacer(1, 12)]
    t = Table([["Metric", "Current", "Previous", "Change"]] + [[m, f"{a:,}", f"{b:,}", c] for m, a, b, c in rows(cur, prev)], colWidths=[250, 80, 80, 70])
    t.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0b1f3a")), ("TEXTCOLOR", (0, 0), (-1, 0), colors.white), ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#94a3b8")),
                           ("ALIGN", (1, 0), (-1, -1), "RIGHT"), ("FONTSIZE", (0, 0), (-1, -1), 9), ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#eef6fb")])]))
    el += [t, Spacer(1, 14), Paragraph("Sources", st["Heading3"]), Paragraph(CREDIT, st["Normal"]), Spacer(1, 8), Paragraph("Limits", st["Heading3"])]
    el += [Paragraph("• " + l, st["Normal"]) for l in LIMITS]
    doc.build(el)
    return buf.getvalue()
