#!/usr/bin/env python3
"""Regenerate the checked-in Forever training catalog. See docs/forever-training.md."""
import argparse
import csv
import json
import os
import sqlite3
import tempfile
import urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BUILD = "1.60.1.71139"
REV = "0b2a341c4e28f2a8a1e1bced558f52327f9ed82c"
BUILDS = "70790 70840 70862 70888 70938 70959 71037 71091 71139".split()
TABLES = "SkillLineAbility SpellReagents SpellTotems TotemCategory ItemSparse ItemEffect ItemXItemEffect SpellCastingRequirements SpellFocusObject SpellCooldowns".split()
CLASSES = {1: "Warrior", 2: "Paladin", 3: "Hunter", 4: "Rogue", 5: "Priest", 7: "Shaman", 8: "Mage", 9: "Warlock", 11: "Druid"}
PROFS = {129:"First Aid",164:"Blacksmithing",165:"Leatherworking",171:"Alchemy",182:"Herbalism",185:"Cooking",
         186:"Mining",197:"Tailoring",202:"Engineering",333:"Enchanting",356:"Fishing",393:"Skinning"}
RANKS = {129:(3273,3274,7924,10846),164:(2018,3100,3538,9785),165:(2108,3104,3811,10662),
         171:(2259,3101,3464,11611),182:(2366,2368,3570,11993),185:(2550,3102,3413,18260),
         186:(2575,2576,3564,10248),197:(3908,3909,3910,12180),202:(4036,4037,4038,12656),
         333:(7411,7412,7413,13920),356:(7620,7731,7732,18248),393:(8613,8617,8618,10768)}
BOOKS = {129:(16084,[2805,13476]),185:(16072,[3955,12033]),356:(16083,[2626])}
QUESTS = {129:[6622,6624],185:[6610],356:[6607]}
BANDAGES = {10841:240,18629:260,18630:290}
# Tradeable drop plans recommended by the Forever Blacksmithing and Tailoring
# leveling guides. These can be suggested even when no seller has live stock.
# https://www.wow-professions.com/forever/blacksmithing-leveling-guide
# https://www.wow-professions.com/forever/tailoring-leveling-guide
AUCTION_PLANS = {12684, 12697, 12713, 14504, 14505}
HOME_SIDE = {1:1,12:1,38:1,40:1,141:1,148:1,1537:1,1519:1,1657:1,
             14:2,17:2,85:2,130:2,215:2,1637:2,1638:2,1497:2}


def source_inputs(cache):
    urls = {name+".csv": f"https://wago.tools/db2/{name}/csv?build={BUILD}" for name in TABLES}
    for b in BUILDS:
        base = f"https://raw.githubusercontent.com/JIVESCORP/eg-link-output-wowf/{REV}/data/wowf/1.60.1.{b}/"
        urls[b+"-trainers.json"] = base+"trainers.json"
        urls[b+"-vendors.json"] = base+"vendors.json"
    urls["71139-rules.json"] = base+"game_rules.json"
    def fetch(entry):
        name, url = entry
        path = cache/name
        if not path.exists():
            with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"Mozilla/5.0"}),timeout=60) as response:
                data = response.read()
            tmp = path.with_suffix(".tmp")
            tmp.write_bytes(data)
            tmp.replace(path)
    with ThreadPoolExecutor(max_workers=6) as pool:
        list(pool.map(fetch, urls.items()))


def table(cache, name):
    with (cache/(name+".csv")).open(encoding="utf-8-sig", newline="") as file:
        yield from csv.DictReader(file)


def observed(cache):
    by_spell, by_npc = defaultdict(dict), defaultdict(set)
    for build in BUILDS:
        records = json.loads((cache/(build+"-trainers.json")).read_bytes())
        for npc, data in records["trainers"].items():
            for service in data.get("services", {}).values():
                spell = service.get("spellId")
                if spell:
                    by_spell[spell][int(npc)] = service
                    by_npc[int(npc)].add(spell)
    return by_spell, by_npc


def guide_contacts(npcs):
    ranks, recipes, vendors = defaultdict(set), defaultdict(dict), defaultdict(set)
    rank_spells = {spell for spells in RANKS.values() for spell in spells}
    path = ROOT / "scripts/forever-training-guide-contacts.csv"
    with path.open(encoding="utf-8-sig", newline="") as file:
        for line, row in enumerate(csv.DictReader(file), start=2):
            kind, target, npc = row["kind"], int(row["id"]), int(row["npc"])
            if npc not in npcs or not row["source"].startswith("https://"):
                raise ValueError(f"{path.name}:{line}: unknown NPC or missing guide source")
            if kind == "rank" and target in rank_spells:
                ranks[target].add(npc)
            elif kind == "vendor":
                vendors[target].add(npc)
            elif kind == "recipe" and 1 <= int(row["skill"]) <= 300:
                recipes[target][npc] = {"skillRank": int(row["skill"])}
            else:
                raise ValueError(f"{path.name}:{line}: invalid contact or skill")
    return ranks, recipes, vendors


def build(db, cache):
    zones = {z["id"] for z in json.loads((ROOT/"public/data/forever/zones.json").read_bytes()) if z.get("map")}
    trainers = {}
    npcs = {n:(name,title,side,level,maximum,rank) for n,name,title,side,level,maximum,rank in db.execute(
        "SELECT id,name,subname,friendly_to,min_level,max_level,rank FROM m_npc")}
    places = defaultdict(dict)
    for kind,n,zone,x,y,z in db.execute("""SELECT entity_type,entity_id,zone_id,x,y,z FROM m_spawn
            WHERE x>0 AND x<100 AND y>0 AND y<100 ORDER BY seen DESC, sources, zone_id,x,y"""):
        if zone in zones and zone not in places[kind,n]:
            places[kind,n][zone] = {"zone":zone,"x":x,"y":y,**({"z":z} if z is not None else {})}
    primary_zone = dict(db.execute("SELECT id,zone_id FROM m_npc"))
    reputation = dict(db.execute("""SELECT n.id,f.ID FROM m_npc n
        JOIN client_factiontemplate t ON t.ID=n.faction_id
        JOIN client_faction f ON f.ID=t.Faction WHERE f.ReputationIndex>=0"""))
    for n,(name,title,side,*_) in npcs.items():
        location = places["npc",n].get(primary_zone[n])
        # Melanie's Forever spawn is mapped but has no faction field in Factoruide.
        # https://www.warcrafttavern.com/forever/guides/profession-trainers/#enchanting
        if n == 259287 and side is None and primary_zone[n] == 16591:
            side = "A"
        if location and side in ("A","H","AH"):
            mask = {"A":1,"H":2,"AH":3}[side] & HOME_SIDE.get(location["zone"],3)
            if mask:
                trainers[n] = {"id":n,"name":name,"factionMask":mask,**location,
                               **({"reputationFaction":reputation[n]} if n in reputation else {})}

    # Wowhead Forever's Enchanting trainer guide describes the final approach
    # to both Expert instructors. Their outdoor coordinates alone omit it.
    for npc, directions in {
        11072: "Climb to the top floor of the Tower of Azora in Elwynn Forest.",
        11074: "Take the hidden path on the northeast side of Sun Rock Retreat in Stonetalon Mountains.",
    }.items():
        if npc in trainers:
            trainers[npc]["directions"] = directions

    def contacts(ids):
        return [trainers[n] for n in sorted(set(ids)) if n in trainers]

    offers, taught = observed(cache)
    guide_ranks, guide_recipes, guide_vendors = guide_contacts(npcs)
    # Derotain's one-time exchanges have recorded turn-ins in forever-direct-exchanges.csv.
    # Use the native reward item, so the quest planner can check each exchange's
    # prerequisite, gate and actual payment when that plan isn't in the player's bags.
    imperial_plans = dict(db.execute("""SELECT item_id,quest_id FROM m_quest_reward
        WHERE quest_id BETWEEN 7653 AND 7659 AND count=1 AND choice=0"""))
    if set(imperial_plans.values()) != set(range(7653, 7660)):
        raise ValueError("Review the Forever Imperial Plate exchange rewards")
    # Only real offered inventory or an identified vendor stock relation supplies a seller.
    # A finite/contended stock is a manual purchase conditional on availability.
    vendors = defaultdict(set)
    for item,npc in db.execute("SELECT item_id,npc_id FROM m_vendor_stock"):
        vendors[item].add(npc)
    for b in BUILDS:
        for npc,menu in json.loads((cache/(b+"-vendors.json")).read_bytes())["vendors"].items():
            for item in menu.get("entries",{}).values():
                if item.get("itemId") and item.get("costs"):
                    vendors[item["itemId"]].add(int(npc))
    for book in (16112,16113):  # Both factional First Aid suppliers sell these manuals.
        vendors[book].update((2805,13476))
    for book, ids in guide_vendors.items():
        vendors[book].update(ids)
    skill_rows = list(table(cache,"SkillLineAbility"))
    race_restricted = {int(r["Spell"]) for r in skill_rows if int(r["RaceMasks_0"]) not in (0,-1) or int(r["RaceMasks_1"]) not in (0,-1)}
    classes = []
    for cls,name in CLASSES.items():
        teachers = [p for n,p in trainers.items() if npcs[n][1] == name+" Trainer"]
        lessons = []
        for sid,sname,rank,level in db.execute("SELECT spell_id,name,rank,level FROM m_class_spell WHERE class_id=? ORDER BY level,spell_id",(cls,)):
            if level > 1 and sid not in race_restricted and any(t["id"] in offers[sid] for t in teachers):
                lessons.append({"spellId":sid,"name":sname,"rank":rank,"level":level})
        ids = {l["spellId"] for l in lessons}
        rows = []
        for teacher in sorted(teachers,key=lambda t:t["id"]):
            spells = sorted(taught[teacher["id"]] & ids)
            if taught[teacher["id"]] and not spells:
                continue  # A captured starter instructor cannot promise later training.
            rows.append({**teacher,**({"spells":spells} if spells else {})})
        classes.append({"id":cls,"name":name,"lessons":lessons,"trainers":rows})

    sparse = {int(r["ID"]):r for r in table(cache,"ItemSparse")}
    learned = {int(r["ID"]):int(r["SpellID"]) for r in table(cache,"ItemEffect") if r["TriggerType"]=="6" and r["PlayerConditionID"]=="0"}
    scrolls = defaultdict(list)
    for r in table(cache,"ItemXItemEffect"):
        item = sparse.get(int(r["ItemID"]))
        sid = learned.get(int(r["ItemEffectID"]))
        if (item and sid and int(item["RequiredSkillRank"])>0
                and not any(int(item[k]) for k in ("RequiredAbility","RequiredHoliday","MinFactionID","RequiredPVPRank"))
                and all(int(item[k]) in (0,-1) for k in ("AllowableClass","AllowableRace_0","AllowableRace_1"))):
            scrolls[sid].append(item)

    spell_names = dict(db.execute("SELECT ID,Name_lang FROM client_spellname"))
    recipe_costs = {int(r["SpellID"]):[(int(r["Reagent_"+str(i)]),int(r["ReagentCount_"+str(i)])) for i in range(8)
                    if int(r["Reagent_"+str(i)])>0] for r in table(cache,"SpellReagents")}
    category = {int(r["ID"]):r["Name_lang"] for r in table(cache,"TotemCategory")}
    focus = {int(r["ID"]):r["Name_lang"] for r in table(cache,"SpellFocusObject")}
    tools = defaultdict(list)
    for r in table(cache,"SpellTotems"):
        for i in range(2):
            if cat := int(r["RequiredTotemCategoryID_"+str(i)]):
                tools[int(r["SpellID"])].append(category[cat])
            if item := int(r["Totem_"+str(i)]):
                tools[int(r["SpellID"])].append(sparse.get(item,{}).get("Display_lang") or f"Item {item}")
    restricted_spells = set()
    # Practice checkpoints ask for consecutive crafts. Every repeat cooldown on
    # a profession craft in this build is at least ten minutes. Cast duration and
    # global cooldown (StartRecoveryTime) are separate and do not exclude a recipe.
    cooldown_crafts = {int(r["SpellID"]) for r in table(cache, "SpellCooldowns")
                       if r["DifficultyID"] == "0" and max(int(r["RecoveryTime"]), int(r["CategoryRecoveryTime"])) >= 600_000}
    for r in table(cache,"SpellCastingRequirements"):
        if any(int(r[k]) for k in ("MinFactionID","RequiredAreasID","RequiredAuraVision")):
            restricted_spells.add(int(r["SpellID"]))
        if int(r["RequiresSpellFocus"]) in focus:
            tools[int(r["SpellID"])].append(focus[int(r["RequiresSpellFocus"])])
    professions = []
    caps = json.loads((cache/"71139-rules.json").read_bytes())["professionCaps"]
    assert set(map(int,caps)) == set(PROFS)
    for pid,name in PROFS.items():
        tiers = []
        all_trainers = set()
        for idx,sid in enumerate(RANKS[pid]):
            native = offers[sid]
            # A 0 in a character's trainer window can mean the player already meets the condition.
            # Use the established rank gates; higher observed prerequisites take precedence.
            level = 1 if pid in (182,186,393,185,129) else (1,10,20,35)[idx]
            gate = [0,50,125,200][idx]
            tier = {"cap":(idx+1)*75,"requiredSkill":gate,"minLevel":level,"kind":"trainer"}
            ids = set(native) | guide_ranks[sid]
            if pid in BOOKS and idx==2:
                item,ids = BOOKS[pid]
                tier.update(kind="book",itemId=item,itemName=sparse[item]["Display_lang"],minLevel=max(1,int(sparse[item]["RequiredLevel"])),
                            detail=f"Read {sparse[item]['Display_lang']} to learn Expert {name}.")
            elif pid in QUESTS and idx==3:
                rows = [{"questId":q,"npcId":r[0]} for q in QUESTS[pid] for r in db.execute(
                    "SELECT entity_id FROM m_quest_relation WHERE quest_id=? AND role='start' AND entity_type='npc'",(q,))]
                ids = [entry["npcId"] for entry in rows]
                tier.update(kind="quest",requiredSkill=225,minLevel=35,questIds=QUESTS[pid],questContacts=rows,
                            detail="Complete the Artisan quest from the instructor for your faction.")
            elif pid==333 and idx==3:
                ids=[]
                tier.update(kind="dungeon",dungeonId=1337,
                            detail="Find Annora between the Map Chamber and Temple Hall in Uldaman. Clear the scorpids in her chamber to make her appear, then learn Artisan Enchanting.")
            elif pid==202 and idx in (2,3):
                ids |= {5174,11017} if idx==2 else {8736}
            elif pid==197 and idx in (2,3):
                ids |= {1346} if idx==2 else {11052}
            elif pid==333 and idx==1:
                ids |= {1317,5157}
            elif pid==333 and idx==2:
                ids |= {11072,11074}
            if tier["kind"]=="trainer":
                # Respect any higher gate explicitly shown on a captured trainer's window.
                tier["minLevel"] = max([tier["minLevel"]]+[s.get("level",0) for s in native.values()])
                tier["requiredSkill"] = max([tier["requiredSkill"]]+[s.get("skillRank",0) for s in native.values()])
            tier["trainers"] = contacts(ids)
            all_trainers.update(t["id"] for t in tier["trainers"])
            tiers.append(tier)
        actions = []
        for row in skill_rows:
            if int(row["SkillLine"]) != pid or not int(row["NumSkillUps"]) or not int(row["TradeSkillCategoryID"]):
                continue
            sid = int(row["Spell"])
            yellow,grey = int(row["TrivialSkillLineRankLow"]),int(row["TrivialSkillLineRankHigh"])
            if sid in restricted_spells or sid in race_restricted or sid in cooldown_crafts:
                continue
            reagents = recipe_costs.get(sid)
            if not reagents or any(i not in sparse or c<=0 for i,c in reagents) or not yellow or not grey:
                continue
            eligible = {n:s for n,s in offers[sid].items() if s.get("skill")==name and n in trainers and not s.get("abilities")}
            # Kitta's current Forever service list and Hgarth's recorded menu both offer this enchant at 210.
            if pid==333 and sid==13822: eligible = {i:{"skillRank":210} for i in (11072,11074) if i in trainers}
            # Explicit source for post-Triage doctor-taught bandages (a gossip lesson, not a native trainer sale).
            if pid==129 and sid in BANDAGES: eligible = {i:{"skillRank":BANDAGES[sid]} for i in (12920,12939) if i in trainers}
            for npc, lesson in guide_recipes.get(sid, {}).items():
                if npc in eligible:
                    eligible[npc] = {"skillRank": max(lesson["skillRank"], eligible[npc]["skillRank"])}
                elif npc in trainers and npc not in offers[sid]:
                    eligible[npc] = lesson
            base = int(row["MinSkillLineRank"])
            ingredients = [{"id":i,"name":sparse[i]["Display_lang"],"count":c} for i,c in reagents]
            action = {"kind":"craft","name":spell_names.get(sid),"spellId":sid,"yellowSkill":yellow,"greySkill":grey,"materials":ingredients}
            if not action["name"]: continue
            if row["AcquireMethod"]=="1":
                learn = base
            elif eligible:
                learn = max(base, max(s["skillRank"] for s in eligible.values()))
                action["trainers"] = sorted(eligible)
            else:
                valid = [i for i in scrolls[sid] if int(i["RequiredSkillRank"])<=yellow and int(i["RequiredSkill"]) in (pid,int(row["SkillupSkillLineID"]))]
                if not valid: continue
                i = min(valid,key=lambda v:(int(v["RequiredSkillRank"]),int(v["ID"])))
                learn = max(base,int(i["RequiredSkillRank"]))
                book_id = int(i["ID"])
                action["recipeItem"] = {"id":book_id,"name":i["Display_lang"]}
                if book_id in AUCTION_PLANS and int(i["Bonding"]) == 0:
                    action["recipeItem"]["auction"] = True
                if book_id in imperial_plans:
                    action["recipeItem"]["questId"] = imperial_plans[book_id]
                if sellers := contacts(vendors[book_id]):
                    action["recipeItem"]["vendors"] = sellers
                if int(i["RequiredLevel"])>1: action["minLevel"] = int(i["RequiredLevel"])
            if grey<=learn or learn>=300 or yellow<learn: continue
            action["minSkill"] = max(1,learn)
            if tools[sid]: action["tools"] = sorted(set(tools[sid]))
            actions.append(action)
        # Keep practical alternatives by ingredient count and guaranteed-use band at each skill.
        # Prefer a starting recipe, then an observed trainer, then a recipe item to acquire.
        chosen = set()
        for side in (1,2):
            def access(a):
                if "recipeItem" in a:
                    return 2 if any(t["factionMask"]&side for t in a["recipeItem"].get("vendors",[])) else 3
                if "trainers" in a:
                    return 1 if any(trainers[n]["factionMask"]&side for n in a["trainers"]) else 4
                return 0
            availability = {a["spellId"]:access(a) for a in actions}
            for skill in range(1,300):
                choices = [a for a in actions if a["minSkill"]<=skill<a["greySkill"]]
                def order(a):
                    source = availability[a["spellId"]]
                    return (source>=3, skill>=a["yellowSkill"],source,len(a["materials"]),
                            sum(m["count"] for m in a["materials"]),-a["minSkill"],a["spellId"])
                chosen.update(a["spellId"] for a in sorted(choices,key=order)[:3])
        chosen.update({1244431,7418})
        chosen.update(a["spellId"] for a in actions if a.get("recipeItem", {}).get("questId")
                      or a.get("recipeItem", {}).get("auction") or a["spellId"] in guide_recipes
                      or a.get("recipeItem", {}).get("id") in guide_vendors)
        actions = [a for a in actions if a["spellId"] in chosen]
        for a in actions: all_trainers.update(a.get("trainers",[]))
        actions.extend(gathering(pid,npcs,places,trainers))
        professions.append({"id":pid,"name":name,"primary":pid not in (185,129,356),"tiers":tiers,"trainers":contacts(all_trainers),
                            "actions":sorted(actions,key=lambda a:(a["minSkill"],a["name"]))})
    return {"classes":classes,"professions":professions}

def gathering(pid,npcs,places,trainers):
    # For gathering 'greySkill' bounds our recommended practice band, which can end earlier
    # than the last possible skill-up. Never forecast a skill-up from one interaction.
    def action(kind,name,low,high,points,tool=None,level=None):
        return {"kind":kind,"name":name,"minSkill":low,"greySkill":high,
                "materials":[],"locations":points,**({"tools":[tool]} if tool else {}),**({"minLevel":level} if level else {})}
    def locations(kind,entity):
        return [{**p,**({"factionMask":HOME_SIDE[z]} if z in HOME_SIDE else {})}
                for z,p in sorted(places[kind,entity].items())]
    out=[]
    if pid in (182,186):
        with (ROOT/"scripts/forever-gathering-nodes.csv").open(encoding="utf-8") as f: rows=list(csv.DictReader(f))
        resources=defaultdict(dict)
        for r in rows:
            # Quest materials have a skill gate but are not ordinary practice stops.
            if int(r["profession_id"])!=pid or not r["practice_until"]: continue
            for p in locations("object",int(r["object_id"])):
                resources[(r["name"],int(r["rank"]),int(r["practice_until"]))].setdefault(p["zone"],p)
        for (name,rank,until),nodes in resources.items():
            out.append(action("gather",name,max(1,rank),until,list(nodes.values()),"Mining Pick" if pid==186 else None))
    if pid==393:
        with (ROOT/"scripts/forever-skinning.csv").open(encoding="utf-8") as f:
            ids=sorted({int(r["npc"]) for r in csv.DictReader(f)})
        bands=defaultdict(list)
        for n in ids:
            if n not in npcs: continue
            name,_,side,lo,hi,rank=npcs[n]
            if rank!=0 or side or not lo or not hi or lo<5 or hi>60 or hi-lo>3: continue
            points=locations("npc",n)
            if not points: continue
            def required(lvl):
                return max(1,(lvl-10)*10 if lvl<20 else lvl*5)
            for p in points:
                category=(required(hi)//25,p["zone"])
                bands[category].append((hi,n,action("skin",name,required(hi),required(lo)+65,[p],"Skinning Knife",hi)))
        selected = {}
        for options in bands.values():
            _,n,a=min(options,key=lambda o:(o[0],o[1]))
            if n in selected: selected[n]["locations"].extend(a["locations"])
            else: selected[n]=a
        out.extend(selected.values())
    if pid==356:
        # A bank is a fishing destination even when the character's existing skill is high.
        # Higher skill changes how many catches are typically needed, never the cap of this water.
        banks={
            1651: "Crystal Lake near Lee Brown",
            1700: "Iceflow Lake near Paxton Ganter",
            3607: "Rut'theran Village shore near Androl Oakhand",
            5690: "Brightwater Lake near Clyde Kellen",
            5938: "Stonebull Lake near Uthan Stillwater",
            5941: "Sen'jin Village shore near Lau'Tiki",
            3028: "Thunder Bluff pond near Kah Mistrunner",
            3332: "Valley of Honor pond near Lumak",
            4156: "Temple Gardens dock near Astaia",
            4573: "Magic Quarter pier near Armand Cromwell",
            5493: "Stormwind canals near Arnold Leland",
        }
        sites=[{k:v for k,v in {**trainers[n],"name":name}.items() if k!="id"} for n,name in banks.items() if n in trainers]
        out.append(action("fish","Fish from the bank and keep catching until your skill increases",1,301,sites,"Fishing Pole"))
    return out


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database",type=Path,default=Path(os.getenv("FG_DATA_DIR",ROOT.parent/"factoruide"/"data"))/"forever.sqlite")
    parser.add_argument("--cache",type=Path,default=Path(tempfile.gettempdir())/"quest-relay-training-71139")
    parser.add_argument("--out",type=Path,default=ROOT/"src/core/foreverTraining.json")
    args=parser.parse_args()
    args.cache.mkdir(exist_ok=True,parents=True)
    source_inputs(args.cache)
    with sqlite3.connect(args.database.resolve().as_uri()+"?mode=ro",uri=True) as db:
        catalog=build(db,args.cache)
    args.out.write_text(json.dumps(catalog,separators=(",",":"),ensure_ascii=False)+"\n",encoding="utf-8")
    print(f"Wrote {len(catalog['classes'])} classes and {len(catalog['professions'])} professions to {args.out}")


if __name__ == "__main__":
    main()
