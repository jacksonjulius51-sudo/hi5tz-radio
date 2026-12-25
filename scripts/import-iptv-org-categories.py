#!/usr/bin/env python3
"""Import global IPTV-org category feeds, including international channels; probe HTTPS HLS reachability."""
import concurrent.futures, hashlib, json, re, time
from urllib.request import Request, urlopen
from urllib.parse import urljoin
from urllib.error import HTTPError

BASE="https://iptv-org.github.io/iptv/categories/{}.m3u"
CATEGORIES=["sports","news","movies","documentary","music","kids","entertainment","animation","auto","business","classic","comedy","cooking","culture","education","family","general","legislative","lifestyle","outdoor","public","relax","religious","science","series","shop","travel","weather","undefined"]
TERRITORIES=["*"]
TIMEOUT=8
HEADERS={"User-Agent":"HI5TZ-TV-public-directory-import/1.0","Accept":"*/*"}

def get(url, limit=65536):
    req=Request(url,headers=HEADERS)
    with urlopen(req,timeout=TIMEOUT) as r:
        return r.status,r.read(limit).decode("utf-8","replace"),r.geturl()

def parse_playlist(body):
    current=None
    for line in body.splitlines():
        line=line.strip()
        if line.startswith("#EXTINF"):
            current=line
        elif line.startswith("https://") and current:
            name=current.rsplit(",",1)[-1].strip() or "TV channel"
            tvg=re.search(r'tvg-id="([^"]+)"',current)
            yield name,tvg.group(1) if tvg else "",line
            current=None
        elif line and not line.startswith("#"):
            current=None

def parse_master_playlist(body):
    current=None
    for line in body.splitlines():
        line=line.strip()
        if line.startswith("#EXTINF"):
            current=line
        elif line.startswith("https://") and current:
            name=current.rsplit(",",1)[-1].strip() or "TV channel"
            tvg=re.search(r'tvg-id="([^"]+)"',current)
            group=re.search(r'group-title="([^"]+)"',current,re.I)
            category=slug(group.group(1)) if group else "undefined"
            if category not in CATEGORIES: category="undefined"
            yield name,tvg.group(1) if tvg else "",category,line
            current=None
        elif line and not line.startswith("#"):
            current=None

def is_us(tvg,name):
    code=re.search(r'\.([a-z]{2})(?:@|$)',tvg.lower())
    return bool(code and code.group(1)=="us") or bool(re.search(r'\b(usa|united states)\b',name,re.I))

def probe(item):
    url=item["streamUrl"]
    try:
        status,body,final=get(url)
        if not 200<=status<300 or "#EXTM3U" not in body[:4096]:
            return None
        current,base=body,final
        for _ in range(2):
            refs=[x.strip() for x in current.splitlines() if x.strip() and not x.lstrip().startswith("#")]
            if not refs: break
            child=urljoin(base,refs[0])
            if not child.startswith("https://"): return None
            cs,cb,cf=get(child,16384)
            if not 200<=cs<300: return None
            if "#EXTM3U" in cb[:4096]:
                current,base=cb,cf
                continue
            return item
        match=re.search(r'#EXT-X-MAP:[^\n]*URI="([^"]+)"',current)
        refs=[x.strip() for x in current.splitlines() if x.strip() and not x.lstrip().startswith("#")]
        media=match.group(1) if match else (refs[0] if refs else None)
        if not media: return None
        target=urljoin(base,media)
        if not target.startswith("https://"): return None
        ms,_,_=get(target,16384)
        return item if 200<=ms<300 else None
    except Exception:
        return None

def slug(s):
    s=re.sub(r'[^a-z0-9]+','-',s.lower()).strip('-')
    return s[:64] or "channel"

def main():
    with open("public/tv-catalog.json",encoding="utf-8") as f: doc=json.load(f)
    buckets={c["id"]:c for c in doc.get("categories",[])}
    buckets.setdefault("sports",{"id":"sports","label":"Sports & Football","channels":[]})
    buckets["sports"]["label"]="Sports & Football"
    for cat in CATEGORIES:
        buckets.setdefault(cat,{"id":cat,"label":"Sports & Football" if cat=="sports" else cat.title(),"channels":[]})
    existing={x.get("streamUrl") for c in buckets.values() for x in c.get("channels",[])}
    jobs=[]
    for cat in CATEGORIES:
        try:
            status,body,_=get(BASE.format(cat),2_000_000)
            if not 200<=status<300: continue
            for name,tvg,url in parse_playlist(body):
                if url in existing: continue
                jobs.append({"id":slug(name)+"-"+cat+"-"+hashlib.sha256(url.encode()).hexdigest()[:8],"name":name,"category":cat,"streamUrl":url,
                    "territories":TERRITORIES,"source":"iptv-org/iptv global public "+cat+" category playlist",
                    "sourceScope":"international-global","discoveryRegion":"worldwide",
                    "listingType":"public-directory","technicalStatus":"pending",
                    "languages":[],"note":"Worldwide third-party directory candidate; includes international channels. Availability varies by country and device."})
        except Exception as e:
            print("Playlist error",cat,str(e)[:160])
    # Also ingest unique feeds from the supplied master index. These remain
    # unverified candidates until HD decoding, WebView CORS and app playback pass.
    try:
        status,body,_=get("https://iptv-org.github.io/iptv/index.m3u",64_000_000)
        if 200<=status<300 and "#EXTM3U" in body[:4096]:
            for name,tvg,category,url in parse_master_playlist(body):
                if url in existing: continue
                jobs.append({"id":slug(name)+"-"+category+"-"+hashlib.sha256(url.encode()).hexdigest()[:8],"name":name,"category":category,"streamUrl":url,
                    "territories":TERRITORIES,"source":"iptv-org/iptv master index playlist",
                    "sourceScope":"international-global","discoveryRegion":"worldwide",
                    "listingType":"public-directory","technicalStatus":"pending",
                    "languages":[],"note":"Additional feed discovered in the master index. Requires separate HD decode, Android WebView CORS, regional and in-app playback verification."})
        else:
            print("Master index unavailable or invalid; category imports continue")
    except Exception as e:
        print("Master index import error",str(e)[:160])
    print("Candidates to probe:",len(jobs))
    with concurrent.futures.ThreadPoolExecutor(max_workers=32) as pool:
        passed=[x for x in pool.map(probe,jobs) if x]
    added=0
    for x in passed:
        if x["streamUrl"] in existing: continue
        x["technicalStatus"]="manifest-reachable"
        x["note"]="HTTPS HLS playlist and a referenced media object responded to automated checks. In-app decoding and regional playback are not yet confirmed."
        buckets[x["category"]]["channels"].append(x)
        existing.add(x["streamUrl"]); added+=1
    # Ensure every card has a unique key even when providers reuse channel names.
    seen_ids=set()
    for category_id, group in buckets.items():
        for channel in group.get("channels", []):
            channel_id=str(channel.get("id") or slug(channel.get("name", "channel"))+"-"+category_id)
            if channel_id in seen_ids:
                channel_id=slug(channel.get("name", "channel"))+"-"+category_id+"-"+hashlib.sha256(str(channel.get("streamUrl", channel_id)).encode()).hexdigest()[:8]
            while channel_id in seen_ids:
                channel_id += "x"
            channel["id"]=channel_id
            seen_ids.add(channel_id)
    doc["categories"]=[buckets[k] for k in ["sports","movies","music","african","entertainment","news","kids","documentary","animation","auto","business","classic","comedy","cooking","culture","education","family","general","legislative","lifestyle","outdoor","public","relax","religious","science","series","shop","travel","weather","undefined"] if k in buckets]
    doc["updatedAt"]=time.strftime("%Y-%m-%d",time.gmtime())
    doc["policy"]["listingMode"]="public-third-party-directory"
    doc["policy"]["targetChannels"]=3020
    doc["policy"]["sourceScope"]="Africa-wide catalogue target of 3,020+ channel entries across West, Central, East and Southern Africa; worldwide public directories may be used for discovery, but country and territory availability must be recorded and respected."
    doc["policy"]["coverageRegions"]=["West Africa","Central Africa","East Africa","Southern Africa"]
    doc["policy"]["publishRule"]="Directory and HTTPS HLS reachability checks create candidate catalogue entries only. Do not label a channel verified or playable until HD sample decoding, Android WebView CORS, regional availability and actual in-app playback are confirmed. Never bypass DRM, authentication, paywalls or geo-restrictions."
    with open("public/tv-catalog.json","w",encoding="utf-8") as f: json.dump(doc,f,ensure_ascii=False,indent=2); f.write("\n")
    print(json.dumps({"newCandidates":len(jobs),"passedHlsChecks":len(passed),"added":added,
      "categoryCounts":{k:len(v["channels"]) for k,v in buckets.items()}},indent=2))
if __name__=="__main__": main()
