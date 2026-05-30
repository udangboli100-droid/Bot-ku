const mineflayer = require('mineflayer');
const { pathfinder, Movements, goals } = require('mineflayer-pathfinder');

const HOST = 'Zeenfp-F0V1.aternos.me';
const PORT = 62067;
const MAX_BOTS = 70;
const JOIN_DELAY = 4000;
const ROTATION_INTERVAL_DAYS = 3;
const ROTATION_INTERVAL_MS = ROTATION_INTERVAL_DAYS * 24 * 60 * 60 * 1000;
// Test mode: uncomment baris bawah buat rotation tiap 1 menit
// const ROTATION_INTERVAL_MS = 60 * 1000;

// =====================
// NAME GENERATOR
// =====================
const prefixes = ['Dark','Neon','Iron','Wild','Ash','Grim','Blaze','Frost','Storm','Viper',
                  'Echo','Void','Nova','Zeon','Dusk','Dawn','Flux','Raze','Hyper','Apex'];
const names    = ['Wolf','Blade','Fox','Ninja','Ghost','Eagle','Hawk','Tiger','Bear','Snake',
                  'Rider','Slayer','Hunter','Scout','Rogue','Sniper','Tank','Mage','Brawler','Lancer'];
const suffixes = ['X','Z','99','404','777','Pro','GG','ID','01','XD','Jr','SR','Max','Ultra','Plus'];

const usedNames = new Set();

function generateName() {
  let name, attempts = 0;
  do {
    const p = prefixes[Math.floor(Math.random() * prefixes.length)];
    const n = names[Math.floor(Math.random() * names.length)];
    const s = suffixes[Math.floor(Math.random() * suffixes.length)];
    name = `${p}${n}${s}`;
    attempts++;
    if (attempts > 100) name = `Bot${Date.now().toString(36)}`;
  } while (usedNames.has(name));
  usedNames.add(name);
  return name;
}

function freeName(name) {
  usedNames.delete(name);
}

// =====================
// UTILS
// =====================
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
function rnd(min, max) { return Math.floor(Math.random() * (max - min + 1)) + min; }
function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

// =====================
// BOT MANAGER
// =====================
const activeBots = new Map(); // username -> bot instance

// =====================
// BEHAVIOURS
// =====================

async function bhvWander(bot) {
  const pos = bot.entity.position;
  const goal = new goals.GoalXZ(pos.x + rnd(-25,25), pos.z + rnd(-25,25));
  bot.pathfinder.setGoal(goal);
  await sleep(rnd(5000, 10000));
  bot.pathfinder.setGoal(null);
}

async function bhvChopWood(bot) {
  const log = bot.findBlock({
    matching: b => b.name.includes('log') || b.name.includes('wood'),
    maxDistance: 25,
  });
  if (log) {
    bot.pathfinder.setGoal(new goals.GoalBlock(log.position.x, log.position.y, log.position.z));
    await sleep(3000);
    try { await bot.dig(log); } catch {}
    bot.pathfinder.setGoal(null);
  } else {
    await bhvWander(bot);
  }
}

async function bhvFindFood(bot) {
  const foods = ['apple','bread','carrot','potato','beef','chicken','pork','mutton','salmon','cod','cookie','cake'];
  const food = bot.findBlock({
    matching: b => foods.some(f => b.name.includes(f)),
    maxDistance: 30,
  });
  if (food) {
    bot.pathfinder.setGoal(new goals.GoalBlock(food.position.x, food.position.y, food.position.z));
    await sleep(4000);
    bot.pathfinder.setGoal(null);
  } else {
    await bhvWander(bot);
  }
}

async function bhvEat(bot) {
  const foodItem = bot.inventory.items().find(i =>
    ['apple','bread','carrot','cooked_beef','cooked_chicken','cooked_porkchop','cookie'].includes(i.name)
  );
  if (foodItem) {
    try {
      await bot.equip(foodItem, 'hand');
      bot.activateItem();
      await sleep(2000);
    } catch {}
  } else {
    await bhvIdle(bot);
  }
}

async function bhvIdle(bot) {
  bot.pathfinder.setGoal(null);
  await sleep(rnd(3000, 8000));
}

async function bhvJump(bot) {
  for (let i = 0; i < rnd(3,8); i++) {
    bot.setControlState('jump', true);
    await sleep(300);
    bot.setControlState('jump', false);
    await sleep(rnd(200, 600));
  }
}

async function bhvLook(bot) {
  for (let i = 0; i < rnd(3,7); i++) {
    bot.look(Math.random() * Math.PI * 2, (Math.random() - 0.5) * Math.PI * 0.8, true);
    await sleep(rnd(400, 1200));
  }
}

async function bhvMine(bot) {
  const ores = ['stone','coal_ore','iron_ore','gold_ore','diamond_ore','gravel','sand','dirt'];
  const block = bot.findBlock({
    matching: b => ores.some(o => b.name.includes(o)),
    maxDistance: 10,
  });
  if (block) {
    bot.pathfinder.setGoal(new goals.GoalBlock(block.position.x, block.position.y, block.position.z));
    await sleep(2000);
    try { await bot.dig(block); } catch {}
    bot.pathfinder.setGoal(null);
  } else {
    await bhvWander(bot);
  }
}

async function bhvBuild(bot) {
  // Pura-pura build: jalan dikit lalu sneak
  bot.setControlState('sneak', true);
  await sleep(rnd(1000, 3000));
  bot.setControlState('sneak', false);
  await bhvLook(bot);
}

async function bhvSprint(bot) {
  const pos = bot.entity.position;
  bot.setControlState('sprint', true);
  bot.pathfinder.setGoal(new goals.GoalXZ(pos.x + rnd(-30,30), pos.z + rnd(-30,30)));
  await sleep(rnd(3000, 6000));
  bot.setControlState('sprint', false);
  bot.pathfinder.setGoal(null);
}

// =====================
// PVP - Serang player lain
// =====================
async function bhvAttackPlayer(bot) {
  // Cari player terdekat (bukan diri sendiri & bukan bot lain di list)
  let target = null;
  let minDist = Infinity;

  for (const [id, entity] of Object.entries(bot.entities)) {
    if (entity.type !== 'player') continue;
    if (entity.username === bot.username) continue;
    const dist = bot.entity.position.distanceTo(entity.position);
    if (dist < 20 && dist < minDist) {
      minDist = dist;
      target = entity;
    }
  }

  if (target) {
    console.log(`[${bot.username}] ⚔️ Nyerang player: ${target.username}`);
    bot.pathfinder.setGoal(new goals.GoalFollow(target, 1));
    await sleep(1500);
    try { bot.attack(target); } catch {}
    await sleep(rnd(2000, 5000));
    bot.pathfinder.setGoal(null);
  } else {
    await bhvWander(bot);
  }
}

// PvP antar bot — serang bot lain dari daftar activeBots
async function bhvAttackOtherBot(bot) {
  const otherBots = [...activeBots.values()].filter(b => b.username !== bot.username);
  if (otherBots.length === 0) { await bhvWander(bot); return; }

  const targetBot = pick(otherBots);
  const targetEntity = Object.values(bot.entities).find(e => e.username === targetBot.username);

  if (targetEntity) {
    console.log(`[${bot.username}] 🤜 Nge-PVP bot: ${targetBot.username}`);
    bot.pathfinder.setGoal(new goals.GoalFollow(targetEntity, 1));
    await sleep(1500);
    try { bot.attack(targetEntity); } catch {}
    await sleep(rnd(2000, 4000));
    bot.pathfinder.setGoal(null);
  } else {
    await bhvWander(bot);
  }
}

// Serang mob (zombie, skeleton, spider, dll)
async function bhvAttackMob(bot) {
  const hostileMobs = ['zombie','skeleton','spider','creeper','enderman','witch','pillager',
                       'vindicator','phantom','slime','magma_cube','blaze','ghast','drowned',
                       'husk','stray','cave_spider','silverfish'];
  let target = null;
  let minDist = Infinity;

  for (const entity of Object.values(bot.entities)) {
    if (entity.type !== 'mob') continue;
    if (!hostileMobs.some(m => entity.name && entity.name.includes(m))) continue;
    const dist = bot.entity.position.distanceTo(entity.position);
    if (dist < 20 && dist < minDist) {
      minDist = dist;
      target = entity;
    }
  }

  if (target) {
    console.log(`[${bot.username}] 🗡️ Nyerang mob: ${target.name}`);
    bot.pathfinder.setGoal(new goals.GoalFollow(target, 1));
    await sleep(1500);
    try { bot.attack(target); } catch {}
    await sleep(rnd(2000, 5000));
    bot.pathfinder.setGoal(null);
  } else {
    await bhvWander(bot);
  }
}

// =====================
// BEHAVIOUR PICKER
// =====================
const behaviourList = [
  { fn: bhvWander,         weight: 20, name: 'wander' },
  { fn: bhvChopWood,       weight: 12, name: 'chop_wood' },
  { fn: bhvFindFood,       weight: 10, name: 'find_food' },
  { fn: bhvEat,            weight: 8,  name: 'eat' },
  { fn: bhvIdle,           weight: 10, name: 'idle' },
  { fn: bhvJump,           weight: 6,  name: 'jump' },
  { fn: bhvLook,           weight: 6,  name: 'look' },
  { fn: bhvMine,           weight: 10, name: 'mine' },
  { fn: bhvBuild,          weight: 5,  name: 'build' },
  { fn: bhvSprint,         weight: 8,  name: 'sprint' },
  { fn: bhvAttackPlayer,   weight: 8,  name: 'attack_player' },
  { fn: bhvAttackOtherBot, weight: 8,  name: 'pvp_bot' },
  { fn: bhvAttackMob,      weight: 15, name: 'attack_mob' },
];

const totalWeight = behaviourList.reduce((s, b) => s + b.weight, 0);

function pickBehaviour() {
  let r = Math.random() * totalWeight;
  for (const b of behaviourList) {
    r -= b.weight;
    if (r <= 0) return b;
  }
  return behaviourList[0];
}

// =====================
// BOT LOOP
// =====================
async function botLoop(bot) {
  while (activeBots.has(bot.username)) {
    const bhv = pickBehaviour();
    await sleep(rnd(500, 2500));
    try {
      await bhv.fn(bot);
    } catch {}
  }
}

// =====================
// SPAWN BOT
// =====================
function spawnBot() {
  const username = generateName();
  console.log(`\n[+] Spawning: ${username}`);

  const bot = mineflayer.createBot({
    host: HOST,
    port: PORT,
    username,
    version: '1.20.1',
    auth: 'offline',
    hideErrors: true,
  });

  bot.loadPlugin(pathfinder);
  activeBots.set(username, bot);

  bot.once('spawn', async () => {
    console.log(`[✓] ${username} joined (total: ${activeBots.size})`);
    const move = new Movements(bot);
    move.canDig = true;
    move.allow1by1towers = true;
    bot.pathfinder.setMovements(move);
    botLoop(bot);
  });

  bot.on('health', () => {
    if (bot.health < 5) {
      // Flee kalo darah dikit
      try {
        const pos = bot.entity.position;
        bot.pathfinder.setGoal(new goals.GoalXZ(pos.x + rnd(-15,15), pos.z + rnd(-15,15)));
      } catch {}
    }
  });

  bot.on('death', () => {
    console.log(`[☠] ${username} mati, respawn...`);
  });

  bot.on('kicked', reason => {
    console.log(`[!] ${username} kicked: ${reason}`);
    cleanup(username);
  });

  bot.on('error', err => {
    console.log(`[ERR] ${username}: ${err.message}`);
    cleanup(username);
  });

  bot.on('end', () => {
    console.log(`[-] ${username} disconnected`);
    cleanup(username);
  });

  return bot;
}

function cleanup(username) {
  activeBots.delete(username);
  freeName(username);
}

function removeBot(username) {
  const bot = activeBots.get(username);
  if (bot) {
    console.log(`[ROTATE OUT] ${username} keluar`);
    try { bot.quit('Rotating out'); } catch {}
    cleanup(username);
  }
}

// =====================
// ROTATION SYSTEM (tiap 3 hari)
// =====================
function startRotation() {
  setInterval(() => {
    const botNames = [...activeBots.keys()];
    if (botNames.length === 0) return;

    // Keluarin 20-30% bot secara random
    const countOut = Math.max(1, Math.floor(botNames.length * (0.2 + Math.random() * 0.1)));
    const toRemove = botNames.sort(() => Math.random() - 0.5).slice(0, countOut);

    console.log(`\n[ROTATION] Keluar ${toRemove.length} bot, masuk ${toRemove.length} bot baru`);

    toRemove.forEach(name => removeBot(name));

    // Spawn bot baru dengan delay
    (async () => {
      for (let i = 0; i < toRemove.length; i++) {
        await sleep(JOIN_DELAY);
        if (activeBots.size < MAX_BOTS) spawnBot();
      }
    })();

  }, ROTATION_INTERVAL_MS);
}

// =====================
// MAIN
// =====================
async function main() {
  console.log('============================');
  console.log('  MC BOT ARMY - ZEEN EDITION');
  console.log('============================');
  console.log(`Server : ${HOST}:${PORT}`);
  console.log(`Max bot: ${MAX_BOTS}`);
  console.log(`Rotasi : tiap ${ROTATION_INTERVAL_DAYS} hari\n`);

  for (let i = 0; i < MAX_BOTS; i++) {
    spawnBot();
    console.log(`[WAIT] Delay ${JOIN_DELAY/1000}s...`);
    await sleep(JOIN_DELAY);
  }

  console.log('\n[✓] Semua bot aktif! Rotation dimulai...');
  startRotation();
}

main();
