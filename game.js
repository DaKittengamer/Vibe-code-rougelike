"use strict";

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const W = canvas.width;
const H = canvas.height;

const ui = {
  start: document.getElementById("start-screen"),
  upgrades: document.getElementById("upgrade-screen"),
  upgradeOptions: document.getElementById("upgrade-options"),
  gameOver: document.getElementById("game-over"),
  pause: document.getElementById("pause-label"),
  health: document.getElementById("health-bar"),
  healthText: document.getElementById("health-text"),
  score: document.getElementById("score"),
  depth: document.getElementById("depth"),
  wave: document.getElementById("wave"),
  threat: document.getElementById("threat"),
  weapon: document.getElementById("weapon-name"),
  runCounter: document.getElementById("run-counter"),
  tokenCount: document.getElementById("token-count"),
  shopTokenCount: document.getElementById("shop-token-count"),
  permanentShop: document.getElementById("permanent-shop-screen"),
  permanentOptions: document.getElementById("permanent-upgrade-options"),
};

const keys = {};
const mouse = { x: W / 2, y: H / 2 };
let state = "menu";
let lastTime = 0;
let elapsed = 0;
let shake = 0;
let score = 0;
let wave = 1;
let depth = 1;
let animationRunning=false;

let player;
let bullets = [];
let enemyBullets = [];
let enemies = [];
let particles = [];
let pickups = [];

const rand = (a, b) => a + Math.random() * (b - a);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const BASE_FIRE_RATE = 0.18;
const BASE_AUTO_FIRE_INTERVAL = 2.5;
const SAVE_COOKIE = "neonDescentSave";

const permanentUpgrades = [
  { id:"vitality", name:"REINFORCED HULL", desc:"+25 starting integrity per level", baseCost:3, apply:p=>p.maxHealth+=25*p.level },
  { id:"power", name:"PRESTIGE OVERCHARGE", desc:"+9 starting projectile damage per level", baseCost:3, apply:p=>p.damage+=9*p.level },
  { id:"velocity", name:"KINETIC TUNING", desc:"+18 starting movement speed per level", baseCost:2, apply:p=>p.speed+=18*p.level },
  { id:"overclock", name:"PRESTIGE OVERCLOCK", desc:"5% faster fire interval per level", baseCost:4, apply:p=>p.fireRate*=Math.pow(.95,p.level) },
  { id:"rail", name:"RAIL CALIBRATION", desc:"+10% starting projectile speed per level", baseCost:3, apply:p=>p.bulletSpeed*=Math.pow(1.1,p.level) },
  { id:"shield", name:"PHASE SHIELD", desc:"+25 starting shield per level", baseCost:3, apply:p=>p.shieldMax+=25*p.level },
  { id:"reduction", name:"ABLATIVE PLATING", desc:"+5% damage reduction per level", baseCost:4, apply:p=>p.damageReduction+=.05*p.level },
  { id:"regen", name:"SELF-REPAIR", desc:"+1 health regen/sec per level", baseCost:3, apply:p=>p.healthRegen+=p.level },
];

function defaultSave() {
  return { tokens:0, runs:0, permanent:{ vitality:0,power:0,velocity:0,overclock:0,rail:0,shield:0,reduction:0,regen:0 } };
}

function loadSave() {
  const cookie=document.cookie.split("; ").find(row=>row.startsWith(`${SAVE_COOKIE}=`));
  if (!cookie) return defaultSave();
  try {
    const saved=JSON.parse(decodeURIComponent(cookie.slice(cookie.indexOf("=")+1)));
    const defaults=defaultSave();
    return {
      tokens:Number.isFinite(saved.tokens)?Math.max(0,saved.tokens):0,
      runs:Number.isFinite(saved.runs)?Math.max(0,saved.runs):0,
      permanent:{ ...defaults.permanent, ...(saved.permanent||{}) },
    };
  } catch {
    return defaultSave();
  }
}

let saveData=loadSave();

function saveProgress() {
  document.cookie=`${SAVE_COOKIE}=${encodeURIComponent(JSON.stringify(saveData))}; max-age=31536000; path=/; SameSite=Lax`;
  updatePersistentUi();
}

function updatePersistentUi() {
  const run=saveData.runs||1;
  ui.runCounter.textContent=`Bullet Hell // Run ${String(run).padStart(2,"0")}`;
  ui.tokenCount.textContent=saveData.tokens;
  ui.shopTokenCount.textContent=saveData.tokens;
}

function isValidSave(data) {
  return data && Number.isFinite(data.tokens) && data.tokens>=0 &&
    Number.isFinite(data.runs) && data.runs>=0 &&
    data.permanent && typeof data.permanent==="object";
}

function permanentCost(upgrade) {
  return upgrade.baseCost*(1+(saveData.permanent[upgrade.id]||0));
}

function renderPermanentShop() {
  ui.permanentOptions.innerHTML="";
  permanentUpgrades.forEach(upgrade=>{
    const level=saveData.permanent[upgrade.id]||0;
    const cost=permanentCost(upgrade);
    const button=document.createElement("button");
    button.className="upgrade-card permanent-card";
    button.innerHTML=`<small>LEVEL ${level}</small><strong>${upgrade.name}</strong><span>${upgrade.desc}</span><b>${cost} TOKEN${cost===1?"":"S"}</b>`;
    button.disabled=saveData.tokens<cost;
    button.onclick=()=>{
      if(saveData.tokens<cost) return;
      saveData.tokens-=cost;
      saveData.permanent[upgrade.id]=level+1;
      saveProgress();
      renderPermanentShop();
    };
    ui.permanentOptions.appendChild(button);
  });
}

function openPermanentShop() {
  renderPermanentShop();
  ui.permanentShop.classList.remove("hidden");
  ui.start.classList.add("hidden");
}

function closePermanentShop() {
  ui.permanentShop.classList.add("hidden");
  ui.start.classList.remove("hidden");
}

function exportSave() {
  const blob=new Blob([JSON.stringify(saveData,null,2)],{type:"application/json"});
  const url=URL.createObjectURL(blob);
  const link=document.createElement("a");
  link.href=url;
  link.download="neon-descent-save.json";
  link.click();
  URL.revokeObjectURL(url);
}

function importSave(file) {
  const reader=new FileReader();
  reader.onload=()=>{
    try {
      const imported=JSON.parse(reader.result);
      if(!isValidSave(imported)) throw new Error("Invalid save");
      saveData={
        tokens:Math.max(0,imported.tokens),
        runs:Math.max(0,imported.runs),
        permanent:{ ...defaultSave().permanent, ...(imported.permanent||{}) },
      };
      saveProgress();
    } catch {
      window.alert("That save file is invalid.");
    }
  };
  reader.readAsText(file);
}

function autoFireInterval() {
  return BASE_AUTO_FIRE_INTERVAL * (player.fireRate / BASE_FIRE_RATE);
}

function resetGame() {
  score = 0;
  wave = 1;
  depth = 1;
  bullets = [];
  enemyBullets = [];
  enemies = [];
  particles = [];
  pickups = [];
  const permanent=saveData.permanent;
  const maxHealth=100+25*(permanent.vitality||0);
  const shieldMax=25*(permanent.shield||0);
  player = {
    x: W / 2, y: H / 2, r: 10, speed: 230+18*(permanent.velocity||0),
    health:maxHealth, maxHealth,
    fireRate:BASE_FIRE_RATE*Math.pow(.95,permanent.overclock||0),
    fireTimer:BASE_AUTO_FIRE_INTERVAL, damage:24+9*(permanent.power||0), bulletSpeed:560*Math.pow(1.1,permanent.rail||0),
    multishot: 1, invincible: 0, trailClock: 0,
    shieldMax, shield:shieldMax, damageReduction:1-Math.pow(.95,permanent.reduction||0),
    healthRegen:permanent.regen||0,
  };
  player.fireTimer=autoFireInterval();
  spawnWave();
  updateHud();
}

function spawnWave() {
  bullets = [];
  enemyBullets = [];
  pickups = [];
  const count = Math.min(3 + wave * 2, 16);
  for (let i = 0; i < count; i++) {
    const side = i % 4;
    let x = rand(40, W - 40);
    let y = rand(40, H - 40);
    if (side === 0) y = 35;
    if (side === 1) y = H - 35;
    if (side === 2) x = 35;
    if (side === 3) x = W - 35;
    const roll = Math.random();
    enemies.push({
      x, y, r: roll > .82 ? 18 : 13, health: (roll > .82 ? 85 : 45) + wave * 7,
      maxHealth: (roll > .82 ? 85 : 45) + wave * 7,
      speed: rand(35, 65) + wave * 2,
      kind: roll > .82 ? "brute" : roll > .58 ? "shooter" : "drifter",
      shootTimer: rand(.3, 1.5), angle: rand(0, Math.PI * 2),
      contactTimer: 0,
    });
  }
  if (wave % 10 === 0) {
    enemies.push({ x: W / 2, y: 55, r: 30, health: 400 + wave * 18,
      maxHealth: 400 + wave * 18, speed: 55, kind: "guardian", shootTimer: 1, angle: 0, contactTimer: 0 });
  }
  ui.threat.textContent = wave % 10 === 0 ? "THREAT: CRITICAL" : wave >= 3 ? "THREAT: HIGH" : "THREAT: LOW";
  updateHud();
}

function startGame() {
  saveData.runs=(saveData.runs||0)+1;
  saveProgress();
  resetGame();
  state = "playing";
  ui.start.classList.add("hidden");
  ui.gameOver.classList.add("hidden");
  ui.upgrades.classList.add("hidden");
  lastTime = performance.now();
  if(!animationRunning) requestAnimationFrame(loop);
}

function update(dt) {
  elapsed += dt;
  player.invincible = Math.max(0, player.invincible - dt);
  player.fireTimer -= dt;
  if (player.healthRegen>0) player.health=Math.min(player.maxHealth,player.health+player.healthRegen*dt);

  let dx = (keys.d || keys.arrowright ? 1 : 0) - (keys.a || keys.arrowleft ? 1 : 0);
  let dy = (keys.s || keys.arrowdown ? 1 : 0) - (keys.w || keys.arrowup ? 1 : 0);
  if (dx && dy) { dx *= Math.SQRT1_2; dy *= Math.SQRT1_2; }
  player.x = Math.max(18, Math.min(W - 18, player.x + dx * player.speed * dt));
  player.y = Math.max(18, Math.min(H - 18, player.y + dy * player.speed * dt));

  if (player.fireTimer <= 0) {
    shootPlayer();
  }

  enemies.forEach(enemy => updateEnemy(enemy, dt));
  updateBullets(dt);
  updateParticles(dt);
  updatePickups(dt);

  if (enemies.length === 0 && state === "playing") completeWave();
  if (shake > 0) shake -= dt;
}

function nearestEnemy() {
  let nearest = null;
  let nearestDistance = Infinity;
  enemies.forEach(enemy=>{
    const enemyDistance = dist(enemy, player);
    if (enemyDistance < nearestDistance) {
      nearest = enemy;
      nearestDistance = enemyDistance;
    }
  });
  return nearest;
}

function shootPlayer() {
  const target = nearestEnemy();
  if (!target) {
    player.fireTimer = autoFireInterval();
    return;
  }
  const angle = Math.atan2(target.y - player.y, target.x - player.x);
  const count = player.multishot;
  for (let i = 0; i < count; i++) {
    const spread = count === 1 ? 0 : (i - (count - 1) / 2) * .16;
    const a = angle + spread;
    bullets.push({ x: player.x + Math.cos(a) * 14, y: player.y + Math.sin(a) * 14,
      vx: Math.cos(a) * player.bulletSpeed, vy: Math.sin(a) * player.bulletSpeed,
      r: 3, damage: player.damage, life: 1.5 });
  }
  player.fireTimer = autoFireInterval();
}

function updateEnemy(e, dt) {
  const angle = Math.atan2(player.y - e.y, player.x - e.x);
  e.angle = angle;
  if (e.kind === "brute") {
    e.x += Math.cos(angle) * e.speed * .55 * dt;
    e.y += Math.sin(angle) * e.speed * .55 * dt;
  } else if (e.kind === "guardian") {
    e.x += Math.cos(elapsed * .7) * e.speed * .25 * dt;
    e.y += Math.cos(elapsed * .7) * 12 * dt;
  } else {
    e.x += Math.cos(angle) * e.speed * (e.kind === "shooter" ? .35 : .75) * dt;
    e.y += Math.sin(angle) * e.speed * (e.kind === "shooter" ? .35 : .75) * dt;
  }
  e.shootTimer -= dt;
  if (e.shootTimer <= 0) {
    const interval = e.kind === "guardian" ? .42 : e.kind === "shooter" ? rand(1.1, 1.7) : rand(2.2, 3.2);
    enemyShoot(e);
    e.shootTimer = interval;
  }
  if (dist(e, player) < e.r + player.r && e.contactTimer <= 0) {
    damagePlayer(e.kind === "brute" ? 24 : 16);
    e.contactTimer = .8;
  }
  e.contactTimer -= dt;
}

function enemyShoot(e) {
  if (e.kind === "guardian") {
    for (let i = 0; i < 16; i++) {
      const a = elapsed * 1.8 + i * Math.PI * 2 / 16;
      enemyBullets.push({ x:e.x, y:e.y, vx:Math.cos(a)*155, vy:Math.sin(a)*155, r:5, life:5 });
    }
  } else if (e.kind === "brute") {
    for (let i = -2; i <= 2; i++) {
      const a = e.angle + i * .16;
      enemyBullets.push({ x:e.x, y:e.y, vx:Math.cos(a)*190, vy:Math.sin(a)*190, r:5, life:5 });
    }
  } else if (e.kind === "shooter") {
    const a = e.angle;
    enemyBullets.push({ x:e.x, y:e.y, vx:Math.cos(a)*220, vy:Math.sin(a)*220, r:4, life:5 });
  } else {
    for (let i = 0; i < 3; i++) {
      const a = e.angle + (i - 1) * .22;
      enemyBullets.push({ x:e.x, y:e.y, vx:Math.cos(a)*150, vy:Math.sin(a)*150, r:4, life:5 });
    }
  }
}

function updateBullets(dt) {
  bullets.forEach(b => { b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt; });
  enemyBullets.forEach(b => { b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt; });
  bullets = bullets.filter(b => b.life > 0 && b.x > -20 && b.x < W + 20 && b.y > -20 && b.y < H + 20);
  enemyBullets = enemyBullets.filter(b => b.life > 0 && b.x > -30 && b.x < W + 30 && b.y > -30 && b.y < H + 30);

  for (let bi = bullets.length - 1; bi >= 0; bi--) {
    const b = bullets[bi];
    for (let ei = enemies.length - 1; ei >= 0; ei--) {
      const e = enemies[ei];
      if (Math.hypot(b.x-e.x,b.y-e.y) < b.r + e.r) {
        e.health -= b.damage;
        bullets.splice(bi,1);
        burst(b.x,b.y,"#62f7ff",5);
        if (e.health <= 0) killEnemy(ei);
        break;
      }
    }
  }

  for (let i = enemyBullets.length - 1; i >= 0; i--) {
    const b = enemyBullets[i];
    if (Math.hypot(b.x-player.x,b.y-player.y) < b.r + player.r) {
      enemyBullets.splice(i,1);
      damagePlayer(12);
    }
  }
}

function killEnemy(index) {
  const e = enemies[index];
  burst(e.x,e.y,e.kind === "guardian" ? "#ff3da8" : "#62f7ff",e.kind === "guardian" ? 35 : 15);
  score += e.kind === "guardian" ? 5000 : e.kind === "brute" ? 800 : 400;
  if (Math.random() < .12) pickups.push({ x:e.x,y:e.y,r:7,type:Math.random()<.7?"health":"energy",life:12 });
  enemies.splice(index,1);
  shake = .12;
  updateHud();
}

function damagePlayer(amount) {
  if (player.invincible > 0) return;
  const reducedAmount=Math.max(0,amount*(1-player.damageReduction));
  const shieldDamage=Math.min(player.shield,reducedAmount);
  player.shield-=shieldDamage;
  player.health-=reducedAmount-shieldDamage;
  player.invincible = .65;
  shake = .18;
  burst(player.x,player.y,"#ff3da8",12);
  updateHud();
  if (player.health <= 0) endGame();
}

function burst(x,y,color,count) {
  for (let i=0;i<count;i++) {
    const a=rand(0,Math.PI*2), speed=rand(30,160);
    particles.push({x,y,vx:Math.cos(a)*speed,vy:Math.sin(a)*speed,life:rand(.2,.65),maxLife:.65,color,size:rand(1,3)});
  }
}

function updateParticles(dt) {
  particles.forEach(p=>{p.x+=p.vx*dt;p.y+=p.vy*dt;p.life-=dt;p.vx*=.97;p.vy*=.97;});
  particles=particles.filter(p=>p.life>0);
}

function updatePickups(dt) {
  pickups.forEach(p=>p.life-=dt);
  for(let i=pickups.length-1;i>=0;i--) {
    const p=pickups[i];
    if(dist(p,player)<22) {
      if(p.type==="health") player.health=Math.min(player.maxHealth,player.health+25);
      else score+=500;
      pickups.splice(i,1); updateHud();
    } else if(p.life<=0) pickups.splice(i,1);
  }
}

function completeWave() {
  state = "upgrade";
  saveData.tokens+=(wave%10===0?5:1);
  saveProgress();
  wave++;
  depth = wave;
  score += 1000 * wave;
  updateHud();
  showUpgrades();
}

const rarityConfig = {
  Common: { level: 1, weight: 50, scale: 1, color: "#b8c5cc" },
  Uncommon: { level: 2, weight: 25, scale: 1.25, color: "#62f7a8" },
  Rare: { level: 3, weight: 15, scale: 1.5, color: "#62aaff" },
  Epic: { level: 4, weight: 7, scale: 2, color: "#b86cff" },
  Legendary: { level: 5, weight: 3, scale: 2.5, color: "#ffbd3d" },
};

const upgradePool = [
  {
    name:"RAPID PULSE",
    offer:(rarity)=>{
      const percent=5*rarity.level;
      return { desc:`-${percent}% fire interval`, apply:p=>p.fireRate*=1-percent/100 };
    },
  },
  {
    name:"KINETIC BOOST",
    offer:(rarity)=>{
      const amount=Math.round(18*rarity.scale);
      return { desc:`+${amount} movement speed`, apply:p=>p.speed+=amount };
    },
  },
  {
    name:"TWIN ARRAY",
    offer:(rarity)=>{
      const amount=rarity.level>=5?3:rarity.level>=3?2:1;
      return { desc:`+${amount} projectile${amount>1?"s":""}`, apply:p=>p.multishot=Math.min(p.multishot+amount,4) };
    },
  },
  {
    name:"OVERCHARGED",
    offer:(rarity)=>{
      const amount=Math.round(9*rarity.scale);
      return { desc:`+${amount} projectile damage`, apply:p=>p.damage+=amount };
    },
  },
  {
    name:"HULL PLATING",
    offer:(rarity)=>{
      const amount=Math.round(25*rarity.scale);
      return { desc:`+${amount} max integrity`, apply:p=>{p.maxHealth+=amount;p.health=Math.min(p.maxHealth,p.health+amount);} };
    },
  },
  {
    name:"RAIL VELOCITY",
    offer:(rarity)=>{
      const percent=Math.round(18*rarity.scale);
      return { desc:`+${percent}% projectile speed`, apply:p=>p.bulletSpeed*=1+percent/100 };
    },
  },
  {
    name:"PHASE SHIELD",
    offer:(rarity)=>{
      const amount=Math.round(25*rarity.scale);
      return { desc:`+${amount} shield capacity`, apply:p=>{p.shieldMax+=amount;p.shield+=amount;} };
    },
  },
  {
    name:"ABLATIVE PLATING",
    offer:(rarity)=>{
      const percent=Math.round(5*rarity.scale);
      return { desc:`+${percent}% damage reduction`, apply:p=>p.damageReduction=1-(1-p.damageReduction)*(1-percent/100) };
    },
  },
  {
    name:"SELF-REPAIR",
    offer:(rarity)=>{
      const amount=(1*rarity.scale).toFixed(rarity.scale%1?".1":"0");
      return { desc:`+${amount} health regen/sec`, apply:p=>p.healthRegen+=Number(amount) };
    },
  },
];

function rollRarity() {
  let roll=Math.random()*Object.values(rarityConfig).reduce((sum,rarity)=>sum+rarity.weight,0);
  for (const [name,rarity] of Object.entries(rarityConfig)) {
    roll-=rarity.weight;
    if (roll<=0) return { name, ...rarity };
  }
  return { name:"Common", ...rarityConfig.Common };
}

function weightedUpgradeOffers(count) {
  const offers=[];
  const usedNames=new Set();
  while (offers.length<count) {
    const rarity=rollRarity();
    const available=upgradePool.filter(upgrade=>!usedNames.has(upgrade.name));
    if (!available.length) break;
    const upgrade=available[Math.floor(Math.random()*available.length)];
    usedNames.add(upgrade.name);
    offers.push({ ...upgrade.offer(rarity), name:upgrade.name, rarity });
  }
  return offers;
}

function showUpgrades() {
  ui.upgradeOptions.innerHTML="";
  weightedUpgradeOffers(3).forEach(u=>{
    const b=document.createElement("button");
    b.className=`upgrade-card rarity-${u.rarity.name.toLowerCase()}`;
    b.style.setProperty("--rarity-color",u.rarity.color);
    b.innerHTML=`<small>${u.rarity.name}</small><strong>${u.name}</strong><span>${u.desc}</span>`;
    b.onclick=()=>{u.apply(player);ui.upgrades.classList.add("hidden");spawnWave();state="playing";};
    ui.upgradeOptions.appendChild(b);
  });
  ui.upgrades.classList.remove("hidden");
}

function endGame() {
  state="gameover";
  document.getElementById("final-depth").textContent=String(depth).padStart(2,"0");
  document.getElementById("final-score").textContent=score;
  ui.gameOver.classList.remove("hidden");
}

function updateHud() {
  if(!player) return;
  ui.health.style.width=`${Math.max(0,player.health/player.maxHealth*100)}%`;
  ui.healthText.textContent=`${Math.ceil(player.health)} / ${player.maxHealth}${player.shieldMax>0?` // SHIELD ${Math.ceil(player.shield)} / ${player.shieldMax}`:""}`;
  ui.score.textContent=String(score).padStart(6,"0");
  ui.depth.textContent=String(depth).padStart(2,"0");
  ui.wave.textContent=String(wave).padStart(2,"0");
  ui.weapon.textContent=player.multishot>1?`PULSE ARRAY x${player.multishot}`:"PULSE MK.I";
}

function draw() {
  ctx.save();
  if(shake>0) ctx.translate(rand(-5,5)*shake/.18,rand(-5,5)*shake/.18);
  ctx.fillStyle="#08101b";
  ctx.fillRect(-10,-10,W+20,H+20);

  ctx.strokeStyle="rgba(98,247,255,.055)";
  ctx.lineWidth=1;
  for(let x=0;x<W;x+=48){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,H);ctx.stroke();}
  for(let y=0;y<H;y+=48){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(W,y);ctx.stroke();}

  ctx.fillStyle="rgba(98,247,255,.08)";
  [[40,40],[W-40,40],[40,H-40],[W-40,H-40]].forEach(([x,y])=>{
    ctx.beginPath();ctx.arc(x,y,18,0,Math.PI*2);ctx.fill();
  });

  pickups.forEach(p=>{
    ctx.fillStyle=p.type==="health"?"#a8ff60":"#62f7ff";
    ctx.shadowColor=ctx.fillStyle;ctx.shadowBlur=12;
    ctx.beginPath();ctx.arc(p.x,p.y,p.r,0,Math.PI*2);ctx.fill();ctx.shadowBlur=0;
  });

  bullets.forEach(b=>{
    ctx.fillStyle="#62f7ff";ctx.shadowColor="#62f7ff";ctx.shadowBlur=10;
    ctx.beginPath();ctx.arc(b.x,b.y,b.r,0,Math.PI*2);ctx.fill();
  });
  enemyBullets.forEach(b=>{
    ctx.fillStyle="#ff3da8";ctx.shadowColor="#ff3da8";ctx.shadowBlur=12;
    ctx.beginPath();ctx.arc(b.x,b.y,b.r,0,Math.PI*2);ctx.fill();
  });
  ctx.shadowBlur=0;

  enemies.forEach(e=>{
    ctx.save();ctx.translate(e.x,e.y);ctx.rotate(e.angle);
    ctx.fillStyle=e.kind==="guardian"?"#ff3da8":e.kind==="brute"?"#ff8a3d":"#cf55d8";
    ctx.shadowColor=ctx.fillStyle;ctx.shadowBlur=12;
    ctx.beginPath();
    if(e.kind==="guardian") {
      for(let i=0;i<8;i++){const a=i*Math.PI/4,r=i%2?e.r*.72:e.r;ctx.lineTo(Math.cos(a)*r,Math.sin(a)*r);}
    } else {
      ctx.moveTo(e.r,0);ctx.lineTo(-e.r*.8,-e.r*.65);ctx.lineTo(-e.r*.45,0);ctx.lineTo(-e.r*.8,e.r*.65);
    }
    ctx.closePath();ctx.fill();ctx.restore();ctx.shadowBlur=0;
    if(e.health<e.maxHealth){
      ctx.fillStyle="#1d2c36";ctx.fillRect(e.x-e.r,e.y-e.r-9,e.r*2,3);
      ctx.fillStyle="#ff3da8";ctx.fillRect(e.x-e.r,e.y-e.r-9,e.r*2*Math.max(0,e.health/e.maxHealth),3);
    }
  });

  particles.forEach(p=>{
    ctx.globalAlpha=Math.max(0,p.life/p.maxLife);ctx.fillStyle=p.color;
    ctx.fillRect(p.x,p.y,p.size,p.size);
  });
  ctx.globalAlpha=1;

  if(player) {
    const target = nearestEnemy();
    const aimAngle = target
      ? Math.atan2(target.y-player.y,target.x-player.x)
      : Math.atan2(mouse.y-player.y,mouse.x-player.x);
    ctx.save();ctx.translate(player.x,player.y);
    ctx.rotate(aimAngle);
    ctx.fillStyle=player.invincible>0 && Math.floor(elapsed*20)%2?"rgba(98,247,255,.35)":"#62f7ff";
    ctx.shadowColor="#62f7ff";ctx.shadowBlur=16;
    ctx.beginPath();ctx.moveTo(14,0);ctx.lineTo(-9,-8);ctx.lineTo(-5,0);ctx.lineTo(-9,8);ctx.closePath();ctx.fill();
    ctx.restore();ctx.shadowBlur=0;
  }
  ctx.restore();
}

function loop(time) {
  animationRunning=true;
  if(!lastTime) lastTime=time;
  const dt=Math.min(.033,(time-lastTime)/1000||0);
  lastTime=time;
  if(state==="playing") update(dt);
  draw();
  if(state==="gameover") animationRunning=false;
  else requestAnimationFrame(loop);
}

function canvasPoint(e) {
  const rect=canvas.getBoundingClientRect();
  mouse.x=(e.clientX-rect.left)/rect.width*W;
  mouse.y=(e.clientY-rect.top)/rect.height*H;
}

window.addEventListener("keydown",e=>{
  keys[e.key.toLowerCase()]=true;
  if(e.key.toLowerCase()==="p" && (state==="playing"||state==="paused")) {
    state=state==="playing"?"paused":"playing";
    ui.pause.classList.toggle("hidden",state==="playing");
  }
});
window.addEventListener("keyup",e=>keys[e.key.toLowerCase()]=false);
canvas.addEventListener("pointermove",e=>{
  canvasPoint(e);
});
canvas.addEventListener("pointerdown",e=>{
  e.preventDefault();
  canvasPoint(e);
  if (state !== "playing" || !player) return;

  if (typeof canvas.setPointerCapture === "function") {
    canvas.setPointerCapture(e.pointerId);
  }
});
document.getElementById("start-button").addEventListener("click",startGame);
document.getElementById("restart-button").addEventListener("click",()=>{ui.gameOver.classList.add("hidden");startGame();});
document.getElementById("main-menu-button").addEventListener("click",()=>{
  ui.gameOver.classList.add("hidden");
  ui.start.classList.remove("hidden");
  state="menu";
  lastTime=0;
  if(!animationRunning) requestAnimationFrame(loop);
});
document.getElementById("permanent-shop-button").addEventListener("click",openPermanentShop);
document.getElementById("close-shop-button").addEventListener("click",closePermanentShop);
document.getElementById("export-save-button").addEventListener("click",exportSave);
document.getElementById("import-save-button").addEventListener("click",()=>document.getElementById("import-save-file").click());
document.getElementById("import-save-file").addEventListener("change",e=>{
  if(e.target.files[0]) importSave(e.target.files[0]);
  e.target.value="";
});

updatePersistentUi();
draw();
