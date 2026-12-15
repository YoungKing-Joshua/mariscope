"""Save API data as static JSON so the site can run without a server (no deploy happens here).

Usage (from apps/api):  python export_static.py [START END]
Default window: the 90 days up to the last day GFW covers. Output: apps/web/public/data/static/
Then build the site in static mode:  cd apps/web && VITE_STATIC=1 npm run build
"""
import datetime as dt, json, os, sys
import gfw, main, reports

OUT = os.path.join(os.path.dirname(__file__), "..", "web", "public", "data", "static")

def dump(name, obj):
    with open(os.path.join(OUT, name + ".json"), "w", encoding="utf8") as f:
        json.dump(obj, f, separators=(",", ":"))
    print("wrote", name)

def run(start=None, end=None):
    os.makedirs(OUT, exist_ok=True)
    end = end or gfw.data_end()
    start = start or (dt.date.fromisoformat(end) - dt.timedelta(days=90)).isoformat()
    m = main.meta(); m["period"] = [start, end]; m["generated"] = dt.date.today().isoformat(); m["static"] = True
    dump("meta", m)
    dump("effort", main.effort(start, end)); dump("effort-monthly", main.effort_monthly(start, end))
    dump("vessels", main.vessels(start, end)); dump("ports", main.ports(start, end))
    dump("flags", main.flags_ep(start, end)); dump("detections", main.detections(start, end))
    dump("habitat", main.habitat_ep(start, end))
    s = main.summary_ep(start, end); dump("summary", s)
    open(os.path.join(OUT, "report.csv"), "w", encoding="utf8").write(reports.to_csv(s["current"], s["previous"]))
    open(os.path.join(OUT, "report.pdf"), "wb").write(reports.to_pdf(s["current"], s["previous"]))
    print("done", start, end)

if __name__ == "__main__":
    run(*sys.argv[1:3])
