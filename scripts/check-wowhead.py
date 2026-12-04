"""Check uncertain guide records against Wowhead's public Forever tooltips.

Run with --cache DIRECTORY to reuse a particular set of downloaded responses.
The CSV is an evidence report. This tool does not change the route database.
"""
import argparse
import csv
import json
import os
import re
import tempfile
import time
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from html import unescape
from pathlib import Path
from threading import Event
from urllib.error import HTTPError, URLError
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "public/data/forever"
CHECKS = {"mixed_npc_drop_evidence", "no_mapped_objective_source", "no_mapped_start", "no_mapped_end"}
API = "https://nether.wowhead.com/forever/tooltip/"


def download(key, cache, *, api=API):
    kind, identity = key
    file = cache / f"{kind}-{identity}.json"
    if file.exists():
        return json.loads(file.read_bytes())
    for attempt in range(3):
        try:
            time.sleep(0.22)
            with urlopen(f"{api}{kind}/{identity}", timeout=14) as response:
                data = json.load(response)
            break
        except HTTPError as error:
            if error.code == 404:
                data = {"error": "HTTP 404"}
                break
            if error.code in {401, 403, 429}:
                raise RuntimeError(f"Wowhead requested that this run stop (HTTP {error.code}). Resume later using the same cache.") from error
            if attempt == 2:
                return {"error": f"HTTP {error.code}"}
            time.sleep(2 ** attempt)
        except (URLError, TimeoutError) as error:
            if attempt == 2:
                return {"error": str(error.reason if isinstance(error, URLError) else error)}
            time.sleep(2 ** attempt)
    temporary = file.with_suffix(f".{os.getpid()}.tmp")
    temporary.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    temporary.replace(file)
    return data


def plain(value):
    return " ".join(unescape(re.sub(r"<[^>]+>", " ", value)).split())


def field(data, name):
    match = re.search(r'class="[^"]*\bwhtt-' + name + r'\b[^"]*"[^>]*>(.*?)</div>', data.get("tooltip", ""), re.S)
    return plain(match[1]).partition(":")[2].strip() if match else ""


def map_summary(data):
    m = data.get("map") or {}
    groups = m.get("coords") or {}
    if not isinstance(groups, dict) or not m.get("zone"):
        return ""
    floors = []
    for floor, coords in groups.items():
        points = [p for p in coords if isinstance(p, list) and len(p) >= 2 and p[:2] != [0, 0] and
                  all(isinstance(n, (int, float)) and 0 <= n <= 100 for n in p[:2])]
        if points:
            label = "pin" if len(points) == 1 else "pins"
            floors.append(f"area {m['zone']} floor {floor} ({len(points)} {label}, example {points[0][0]:g}/{points[0][1]:g})")
    return ", ".join(floors)


def status(data, expected):
    if not data.get("name"):
        return data.get("error") or "unavailable"
    return "matched" if data["name"] == expected else "title differs"


def catalog(name):
    return json.loads((DATA / f"{name}.json").read_bytes())


def recipient_leads(data, names_by_word):
    # A name after an explicit delivery or conversation instruction is a
    # candidate for human review. Hand-off chains can mention several NPCs.
    body = data.get("tooltip", "").partition("</table>")[2]
    prose = plain(body).partition("Requirements:")[0].casefold()
    cues = r"\b(?:return|deliver|bring|take|speak|talk|report|give|show|hand)\b[^.!?;]{0,125}?\b(?:to|with)\s+"
    found = {}
    for match in re.finditer(cues, prose):
        tail = prose[match.end():]
        word = re.match(r"[\w'-]+", tail)
        if word:
            for name, key in names_by_word.get(word[0], []):
                if tail.startswith(name) and not tail[len(name):len(name) + 1].isalnum():
                    found[key] = name
                    break
    return found


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=Path(tempfile.gettempdir()) / "questrelay-wowhead-loot")
    parser.add_argument("--out", type=Path, default=ROOT / "docs/wowhead-map-check.csv")
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    quests = {q["id"]: q for q in catalog("quests")}
    items, npcs, objects = catalog("items"), catalog("npcs"), catalog("objects")
    names = defaultdict(list)
    for identity, npc in npcs.items():
        if npc.get("name"):
            names[npc["name"].casefold()].append(("npc", int(identity)))
    names_by_word = defaultdict(list)
    for name, keys in sorted(names.items(), key=lambda pair: -len(pair[0])):
        word = re.match(r"[\w'-]+", name)
        if word and len(keys) == 1:
            names_by_word[word[0]].append((name, keys[0]))
    with (ROOT / "docs/forever-data-findings.csv").open(encoding="utf-8", newline="") as src:
        findings = [row for row in csv.DictReader(src) if row["finding"] in CHECKS]
    work = []
    requests = set()
    for row in findings:
        issue, qid = row["finding"], int(row["id"])
        quest = quests[qid]
        iid = idx = None
        candidates = set()
        if issue in {"no_mapped_start", "no_mapped_end"}:
            ref = quest[issue.rsplit("_", 1)[1]]
            if ref and ref["type"] in {"npc", "object"}:
                candidates.add((ref["type"], ref["id"]))
            elif ref and ref["type"] == "item":
                iid = ref["id"]
        else:
            idx = int(row["detail"].partition(":")[0])
            obj = next(o for o in quest["objectives"] if o["i"] == idx)
            if obj["type"] == "item":
                iid = obj["target"]
                if issue == "no_mapped_objective_source":
                    for s in items.get(str(iid), {}).get("sources", []):
                        if s["type"] in {"object", "npc", "vendor"}:
                            candidates.add(("npc" if s["type"] == "vendor" else s["type"], s["id"]))
            elif obj["target"] and obj["type"] in {"object", "creature", "killcredit", "talk"}:
                candidates.add(("object" if obj["type"] == "object" else "npc", obj["target"]))
        requests.add(("quest", qid))
        if iid:
            requests.add(("item", iid))
        requests.update(candidates)
        work.append((row, qid, idx, iid, candidates))

    stopped = Event()
    def fetch(key):
        if stopped.is_set():
            raise RuntimeError("Wowhead check stopped")
        try:
            return key, download(key, args.cache)
        except RuntimeError:
            stopped.set()
            raise

    handoffs = {}
    with ThreadPoolExecutor(max_workers=3) as pool:
        responses = dict(pool.map(fetch, sorted(requests)))
        extra = set()
        for (kind, identity), data in responses.items():
            if kind == "item" and data.get("name") == items.get(str(identity), {}).get("name"):
                matches = names[field(data, "droppedby").casefold()]
                if len(matches) == 1:
                    extra.update(matches)
        for row, qid, _, _, _ in work:
            if row["finding"] == "no_mapped_end" and responses["quest", qid].get("name") == row["name"]:
                handoffs[qid] = recipient_leads(responses["quest", qid], names_by_word)
                extra.update(handoffs[qid])
        responses.update(pool.map(fetch, sorted(extra - requests)))
    print("Public records checked:", dict(Counter(k for k, _ in responses)), flush=True)
    print("Responses without names:", dict(Counter(k for (k, _), d in responses.items() if not d.get("name"))), flush=True)

    columns = ["finding", "quest_id", "quest_name", "objective_index", "subject", "quest_page", "quest_tooltip",
               "wowhead_quest_name_if_different", "item_page", "item_tooltip", "wowhead_item_name_if_different",
               "named_drop", "published_rate", "handoff_names_in_quest_text",
               "map_entities_checked", "mapped_entity_facts", "map_tooltips"]
    with args.out.open("w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(columns)
        for row, qid, idx, iid, candidates in work:
            qdata = responses["quest", qid]
            idata = responses.get(("item", iid), {})
            item_match = bool(iid and idata.get("name") and idata["name"] == items.get(str(iid), {}).get("name"))
            drop = field(idata, "droppedby") if item_match else ""
            maps = []
            leads = handoffs.get(qid, {}) if row["finding"] == "no_mapped_end" else {}
            map_keys = candidates | set(leads)
            if drop and len(names[drop.casefold()]) == 1:
                map_keys.update(names[drop.casefold()])
            for key in sorted(map_keys):
                rec = responses[key]
                expected = (npcs if key[0] == "npc" else objects).get(str(key[1]), {}).get("name")
                summary = map_summary(rec) if expected and rec.get("name") == expected else ""
                if summary:
                    maps.append((f"{rec['name']}: {summary}", f"{API}{key[0]}/{key[1]}"))
            writer.writerow([row["finding"], qid, row["name"], idx, row["detail"],
                             f"https://www.wowhead.com/forever/quest={qid}", status(qdata, row["name"]),
                             qdata.get("name", "") if qdata.get("name") != row["name"] else "",
                             f"https://www.wowhead.com/forever/item={iid}" if iid else "",
                             status(idata, items.get(str(iid), {}).get("name")) if iid else "",
                             idata.get("name", "") if not item_match else "",
                             drop, field(idata, "dropchance") if drop else "",
                             " | ".join(npcs[str(key[1])]["name"] for key in sorted(leads)),
                             " | ".join(f"{k}/{i}" for k, i in sorted(map_keys)),
                             " | ".join(m for m, _ in maps), " | ".join(url for _, url in maps)])


if __name__ == "__main__":
    main()
