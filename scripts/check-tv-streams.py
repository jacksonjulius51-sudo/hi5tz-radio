#!/usr/bin/env python3
"""Probe public HLS candidate manifests. This is a network reachability check, not a rights or in-player certification."""
import concurrent.futures, json, re, sys, time
from urllib.parse import urljoin
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError

with open("public/tv-candidates.json", encoding="utf-8") as f:
    doc=json.load(f)

items=[]
seen=set()
for c in doc.get("candidates", []):
    urls=[c.get("streamUrl")] + (c.get("alternateStreams") or [])
    for url in urls:
        if not url or url in seen or not url.startswith("https://"):
            continue
        seen.add(url)
        items.append({"id":c.get("id"),"name":c.get("name"),"territories":c.get("territories",[]),"url":url})

def probe(item):
    result={**item,"status":"failed","httpStatus":None,"contentType":None,"reason":None,"checkedAt":int(time.time())}
    try:
        req=Request(item["url"],headers={"User-Agent":"HI5TZ-TV-Stream-Checker/1.0","Range":"bytes=0-65535","Accept":"*/*"})
        with urlopen(req,timeout=12) as r:
            body=r.read(65536)
            result["httpStatus"]=r.status
            result["contentType"]=r.headers.get("Content-Type","")
        text=body.decode("utf-8","replace")
        if not (200 <= result["httpStatus"] < 300):
            result["reason"]="HTTP response not successful"
        elif "#EXTM3U" not in text[:4096]:
            result["reason"]="Response is not an HLS playlist"
        else:
            result["status"]="manifest-reachable"
            result["reason"]="HLS manifest responded; playback and territory still require in-app verification"
            m=re.search(r"(?m)^(?!#)(.+)$",text)
            if m:
                child=urljoin(item["url"],m.group(1).strip())
                if child.startswith("https://") and child != item["url"]:
                    try:
                        q=Request(child,headers={"User-Agent":"HI5TZ-TV-Stream-Checker/1.0","Range":"bytes=0-4095"})
                        with urlopen(q,timeout=8) as cr:
                            cb=cr.read(4096).decode("utf-8","replace")
                        if "#EXTM3U" in cb[:2048]:
                            result["childPlaylist"]="reachable"
                        else:
                            result["childPlaylist"]="not-an-hls-playlist"
                    except Exception as e:
                        result["childPlaylist"]="unreachable: "+str(e)[:100]
    except HTTPError as e:
        result["httpStatus"]=e.code
        result["reason"]="HTTP "+str(e.code)
    except Exception as e:
        result["reason"]=str(e)[:220]
    return result

with concurrent.futures.ThreadPoolExecutor(max_workers=12) as pool:
    results=list(pool.map(probe,items))
report={"generatedAt":int(time.time()),"total":len(results),"manifestReachable":sum(x["status"]=="manifest-reachable" for x in results),"results":results,
        "warning":"Manifest reachability is not proof of actual video playback in Tanzania, redistribution rights, or uninterrupted service."}
with open("tv-stream-check-results.json","w",encoding="utf-8") as f:
    json.dump(report,f,ensure_ascii=False,indent=2)
print(json.dumps({k:v for k,v in report.items() if k!="results"},indent=2))
for x in results:
    print(x["status"],x["name"],x["territories"],x["httpStatus"],x["reason"])
