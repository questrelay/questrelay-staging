import { expect, it } from "vitest";
import { decodeGuide, encodeGuide, guideToLua } from "./addon";
import { prepareAddonGuides } from "./addonWalks";
import type { Dataset, Guide, MobReputation } from "./types";

it("enriches a saved kill farm with actual local spawns and a reachable equivalent camp in both exports", async () => {
  const mob = (id: number, xs: number[], amount: number): MobReputation => ({
    outdoor: true, creatureId: id, name: "Mob " + id, minLevel: 43, locations: [], respawnSeconds: 60,
    spawnPoints: xs.map(x => ({zone: 33, x, y: 50})), awards: [{faction: 369, amount, maxRank: 7}],
  });
  const dataset = {zoneById: new Map([[33,{map:{id:1434,bounds:{minX:0,maxX:3000,minY:0,maxY:3000}}}]]),
    npcs:{}, mobReputation:[mob(1,[10,11,50,51,52],5), mob(2,[12,53],5), mob(3,[13,54],0)]} as unknown as Dataset;
  const guide = {id:"test",name:"Test", summary:{startLevel:44,targetLevel:60}, character:{level:44,name:"Walker"},
    preferences:{reputationGoals:[{factionId:21,target:"exalted"}]},
    steps:[{id:"a",title:"Farm",zoneName:"Stranglethorn Vale",zone:33,x:10,y:50,kind:"reputation",killGroups:[{npcIds:[1],repPerKill:5}],
      reputationFarm:{faction:369,gain:100,seconds:600},reputationTarget:{faction:369,name:"Gadgetzan",points:500},
      level:44, killTarget:20,npcId:1}]} as Guide;
  const [prepared] = await prepareAddonGuides([guide],dataset);
  const info=prepared.steps[0].farmInfo;
  expect(info).toBeTruthy();
  const [map, factions, rate, points, alternative] = info!.split("/");
  expect([map,factions,rate]).toEqual(["1434","369,21","600"]);
  expect(points.split(";").sort()).toEqual(["1000,5000","1100,5000","1200,5000"]);
  expect(alternative.split(",").map(Number)[2]).toBeGreaterThan(100);
  expect(decodeGuide(encodeGuide(prepared)).steps[0].farmInfo).toBe(info);
  expect(guideToLua([prepared],null)).toContain('farmInfo="'+info+'"');
  expect(guide.steps[0].farmInfo).toBeUndefined();
});
