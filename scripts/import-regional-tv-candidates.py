#!/usr/bin/env python3
"""Discover local IPTV feeds across West, Central, East and Southern Africa into an unapproved intake queue."""
import json, re, time
from pathlib import Path
from urllib.request import Request, urlopen

SOURCES = [
 # East Africa
 ("iptv-org Kenya country playlist","https://iptv-org.github.io/iptv/countries/ke.m3u","KE"),
 ("iptv-org Tanzania country playlist","https://iptv-org.github.io/iptv/countries/tz.m3u","TZ"),
 ("iptv-org Uganda country playlist","https://iptv-org.github.io/iptv/countries/ug.m3u","UG"),
 ("iptv-org Rwanda country playlist","https://iptv-org.github.io/iptv/countries/rw.m3u","RW"),
 ("iptv-org Burundi country playlist","https://iptv-org.github.io/iptv/countries/bi.m3u","BI"),
 ("iptv-org DR Congo country playlist","https://iptv-org.github.io/iptv/countries/cd.m3u","CD"),
 ("iptv-org South Sudan country playlist","https://iptv-org.github.io/iptv/countries/ss.m3u","SS"),
 ("iptv-org Ethiopia country playlist","https://iptv-org.github.io/iptv/countries/et.m3u","ET"),
 ("iptv-org Somalia country playlist","https://iptv-org.github.io/iptv/countries/so.m3u","SO"),
 ("iptv-org Djibouti country playlist","https://iptv-org.github.io/iptv/countries/dj.m3u","DJ"),
 ("iptv-org Eritrea country playlist","https://iptv-org.github.io/iptv/countries/er.m3u","ER"),
 ("iptv-org Comoros country playlist","https://iptv-org.github.io/iptv/countries/km.m3u","KM"),
 ("iptv-org Madagascar country playlist","https://iptv-org.github.io/iptv/countries/mg.m3u","MG"),
 ("iptv-org Mauritius country playlist","https://iptv-org.github.io/iptv/countries/mu.m3u","MU"),
 ("iptv-org Seychelles country playlist","https://iptv-org.github.io/iptv/countries/sc.m3u","SC"),
 # Southern Africa
 ("iptv-org South Africa country playlist","https://iptv-org.github.io/iptv/countries/za.m3u","ZA"),
 ("iptv-org Botswana country playlist","https://iptv-org.github.io/iptv/countries/bw.m3u","BW"),
 ("iptv-org Malawi country playlist","https://iptv-org.github.io/iptv/countries/mw.m3u","MW"),
 ("iptv-org Mozambique country playlist","https://iptv-org.github.io/iptv/countries/mz.m3u","MZ"),
 ("iptv-org Zambia country playlist","https://iptv-org.github.io/iptv/countries/zm.m3u","ZM"),
 ("iptv-org Zimbabwe country playlist","https://iptv-org.github.io/iptv/countries/zw.m3u","ZW"),
 ("iptv-org Namibia country playlist","https://iptv-org.github.io/iptv/countries/na.m3u","NA"),
 ("iptv-org Lesotho country playlist","https://iptv-org.github.io/iptv/countries/ls.m3u","LS"),
 ("iptv-org Eswatini country playlist","https://iptv-org.github.io/iptv/countries/sz.m3u","SZ"),
 ("iptv-org Angola country playlist","https://iptv-org.github.io/iptv/countries/ao.m3u","AO"),
 # West Africa
 ("iptv-org Nigeria country playlist","https://iptv-org.github.io/iptv/countries/ng.m3u","NG"),
 ("iptv-org Ghana country playlist","https://iptv-org.github.io/iptv/countries/gh.m3u","GH"),
 ("iptv-org Côte d’Ivoire country playlist","https://iptv-org.github.io/iptv/countries/ci.m3u","CI"),
 ("iptv-org Senegal country playlist","https://iptv-org.github.io/iptv/countries/sn.m3u","SN"),
 ("iptv-org Sierra Leone country playlist","https://iptv-org.github.io/iptv/countries/sl.m3u","SL"),
 ("iptv-org Liberia country playlist","https://iptv-org.github.io/iptv/countries/lr.m3u","LR"),
 ("iptv-org Gambia country playlist","https://iptv-org.github.io/iptv/countries/gm.m3u","GM"),
 ("iptv-org Guinea country playlist","https://iptv-org.github.io/iptv/countries/gn.m3u","GN"),
 ("iptv-org Guinea-Bissau country playlist","https://iptv-org.github.io/iptv/countries/gw.m3u","GW"),
 ("iptv-org Burkina Faso country playlist","https://iptv-org.github.io/iptv/countries/bf.m3u","BF"),
 ("iptv-org Benin country playlist","https://iptv-org.github.io/iptv/countries/bj.m3u","BJ"),
 ("iptv-org Togo country playlist","https://iptv-org.github.io/iptv/countries/tg.m3u","TG"),
 ("iptv-org Niger country playlist","https://iptv-org.github.io/iptv/countries/ne.m3u","NE"),
 ("iptv-org Mali country playlist","https://iptv-org.github.io/iptv/countries/ml.m3u","ML"),
 ("iptv-org Mauritania country playlist","https://iptv-org.github.io/iptv/countries/mr.m3u","MR"),
 ("iptv-org Cabo Verde country playlist","https://iptv-org.github.io/iptv/countries/cv.m3u","CV"),
 # Central Africa
 ("iptv-org Cameroon country playlist","https://iptv-org.github.io/iptv/countries/cm.m3u","CM"),
 ("iptv-org Republic of the Congo country playlist","https://iptv-org.github.io/iptv/countries/cg.m3u","CG"),
 ("iptv-org Gabon country playlist","https://iptv-org.github.io/iptv/countries/ga.m3u","GA"),
 ("iptv-org Equatorial Guinea country playlist","https://iptv-org.github.io/iptv/countries/gq.m3u","GQ"),
 ("iptv-org Central African Republic country playlist","https://iptv-org.github.io/iptv/countries/cf.m3u","CF"),
 ("iptv-org Chad country playlist","https://iptv-org.github.io/iptv/countries/td.m3u","TD"),
 ("iptv-org São Tomé and Príncipe country playlist","https://iptv-org.github.io/iptv/countries/st.m3u","ST"),
 ("iptv-org Swahili language playlist","https://iptv-org.github.io/iptv/languages/swa.m3u","")
]
HEADERS={"User-Agent":"HI5TZ-TV-regional-source-discovery/1.0","Accept":"*/*"}
CATEGORY={"sports":"sports","sport":"sports","movies":"movies","movie":"movies","music":"music","news":"news","kids":"kids","children":"kids","documentary":"documentary","entertainment":"entertainment"}

def attrs(line):
 return {k.lower():v for k,v in re.findall(r'([\w-]+)="([^"]*)"',line)}
def parse(body):
 info=None
 for raw in body.splitlines():
  line=raw.strip()
  if line.startswith("#EXTINF"): info=(line,attrs(line))
  elif line and not line.startswith("#") and info:
   meta,a=info
   yield (meta.rsplit(",",1)[-1].strip() or a.get("tvg-name") or "Unknown channel"),a,line
   info=None
def slug(s):
 return re.sub(r"[^a-z0-9]+","-",s.lower()).strip("-")[:64] or "channel"
def main():
 path=Path("public/tv-candidates.json")
 doc=json.loads(path.read_text(encoding="utf-8"))
 candidates=doc.setdefault("candidates",[])
 known={x.get("streamUrl"):x for x in candidates if x.get("streamUrl")}
 added=0; counts={}
 for source,url,country in SOURCES:
  try:
   req=Request(url,headers=HEADERS)
   with urlopen(req,timeout=25) as r: body=r.read(8_000_000).decode("utf-8","replace")
  except Exception as e:
   print("SOURCE_ERROR",source,str(e)[:160]); continue
  n=0
  for name,meta,stream in parse(body):
   if not stream.startswith(("https://","http://")): continue
   countries=[x.strip().upper() for x in re.split(r"[;,|]",meta.get("tvg-country","")) if x.strip()]
   languages=[x.strip().lower() for x in re.split(r"[;,|]",meta.get("tvg-language","")) if x.strip()]
   countries=countries or ([country] if country else [])
   if country and country not in countries: continue
   if not country and "swa" not in languages: continue
   if stream in known:
    sources=known[stream].setdefault("discoverySources",[])
    if source not in sources: sources.append(source)
    continue
   group=(meta.get("group-title") or "").split(";")[0].strip().lower()
   item={"id":slug(name)+"-"+(country.lower() or "swa"),"name":name,"category":CATEGORY.get(group,"african"),
    "territories":countries or ["*"],"streamUrl":stream,"source":source,"discoverySources":[source],
    "sourceCountry":country or None,"languages":languages,"rightsStatus":"unconfirmed",
    "playbackStatus":"untested","intakeStatus":"candidate-only","discoveredAt":time.strftime("%Y-%m-%d",time.gmtime()),
    "note":"Third-party directory discovery only. Not playable until tested in HI5TZ TV from Tanzania."}
   candidates.append(item); known[stream]=item; n+=1; added+=1
  counts[source]=n
 doc["coverageRegions"]=["West Africa","Central Africa","East Africa","Southern Africa"]
 doc["coverageCountries"]=["KE","TZ","UG","RW","BI","CD","SS","ET","SO","DJ","ER","KM","MG","MU","SC","ZA","BW","MW","MZ","ZM","ZW","NA","LS","SZ","AO","NG","GH","CI","SN","SL","LR","GM","GN","GW","BF","BJ","TG","NE","ML","MR","CV","CM","CG","GA","GQ","CF","TD","ST"]
 doc["updatedAt"]=time.strftime("%Y-%m-%d",time.gmtime())
 doc["purpose"]="Third-party channel intake inventory. Imported entries are candidates only, never approved for public playback automatically."
 doc["publicationRule"]="Do not copy a candidate into tv-catalog.json until HI5TZ Android in-app playback is tested from Tanzania at the claimed resolution and channel distribution status is reviewed."
 path.write_text(json.dumps(doc,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
 print(json.dumps({"newCandidates":added,"totalCandidates":len(candidates),"sourceCounts":counts},indent=2))
if __name__=="__main__": main()
