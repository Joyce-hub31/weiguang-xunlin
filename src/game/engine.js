/**
 * 《微光巡林》核心游戏逻辑引擎
 * 融合：单手割草射击 + 肉鸽三选一超武进化 + 迷雾探索开箱 + 搜打撤撤离与Boss战
 */

import {
  BIOMES,
  ENEMY_TYPES,
  FOX_FORMS,
  RELICS,
  SKILLS,
  STAGES,
  WORLD_SIZE,
} from '../data/gameData.js';
import { soundEngine } from '../audio/soundEngine.js';
import { sdk233 } from '../platform/sdk233.js';

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const distSq = (ax, ay, bx, by) => {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
};
const randRange = (min, max) => min + Math.random() * (max - min);

export class GameEngine {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.state = 'idle'; // idle | playing | levelup | downed | paused | ended
    this.stage = STAGES[0];
    this.biome = BIOMES[0];
    this.foxForm = FOX_FORMS[0];
    this.upgrades = { power: 0, vitality: 0, agility: 0, greed: 0, shield: 0 };
    this.metaBonuses = {};

    this.time = 0;
    this.score = 0;
    this.kills = 0;
    this.chestsOpened = 0;
    this.shrinesLit = 0;
    this.goalCompleted = false;
    this.tutorialMovedDist = 0;
    this.endlessNextBossTime = 90;
    this.endlessBossWave = 0;
    this.metaRegenTimer = 0;
    this.runCoins = 0;
    this.runShards = 0;
    this.runRelics = [];
    this.revivesUsed = 0;
    this.skillRerollsUsed = 0;
    this.bannerToast = null;

    // 摄像机、视口尺寸与微震动
    this.camera = { x: WORLD_SIZE / 2, y: WORLD_SIZE / 2 };
    this.viewWidth = 420;
    this.viewHeight = 740;
    this.shakeTime = 0;
    this.shakeMag = 0;
    this.hitStop = 0;

    // 输入状态（触屏摇杆 + 键鼠合并）
    this.input = {
      moveX: 0,
      moveY: 0,
      keys: new Set(),
      joyActive: false,
      joyOriginX: 0,
      joyOriginY: 0,
      joyCurX: 0,
      joyCurY: 0,
      aimMode: 'auto', // auto | mouse
      mouseActive: false,
      mouseScreenX: 0,
      mouseScreenY: 0,
    };

    // 实体集合
    this.player = null;
    this.enemies = [];
    this.boss = null;
    this.bossSpawned = false;
    this.bossDefeated = false;
    this.projectiles = [];
    this.enemyBullets = [];
    this.pickups = [];
    this.particles = [];
    this.floatingTexts = [];
    this.fxRings = [];
    this.lightningBolts = [];
    this.beams = [];

    // 探索地图元素
    this.trees = [];
    this.decor = [];
    this.chests = [];
    this.shrines = [];
    this.portal = null;
    this.ambientMotes = [];

    // 刷怪与技能计时器
    this.spawnTimer = 0;
    this.chestRespawnTimer = 0;
    this.regenTimer = 0;
    this.skillTimers = {
      lumina_bolt: 0,
      thunder_acorn: 0,
      dandelion_gale: 0,
      frost_lotus: 0,
      sun_wisp: 0,
    };
    this.petalAngle = 0;
    this.petalHitMap = new Map();
    this.wispAngle = 0;

    // 三选一当前选项
    this.levelUpChoices = [];
    this.pendingLevelUps = 0;
  }

  startRun(stageId, upgrades, metaBonuses = {}, foxForm = null) {
    this.stage = STAGES.find((s) => s.id === stageId) || STAGES[0];
    this.biome = BIOMES.find((b) => b.id === this.stage.biomeId) || BIOMES[0];
    this.upgrades = { ...upgrades };
    this.metaBonuses = { ...metaBonuses };
    this.foxForm = foxForm || FOX_FORMS[0];

    this.state = 'playing';
    this.time = 0;
    this.score = 0;
    this.kills = 0;
    this.chestsOpened = 0;
    this.shrinesLit = 0;
    this.goalCompleted = false;
    this.tutorialMovedDist = 0;
    this.endlessNextBossTime = this.stage.goal?.bossInterval || 90;
    this.endlessBossWave = 0;
    this.metaRegenTimer = 0;
    this.runCoins = 0;
    this.runShards = 0;
    this.runRelics = [];
    this.revivesUsed = 0;
    this.skillRerollsUsed = 0;
    this.pendingLevelUps = 0;
    this.levelUpChoices = [];
    this.boss = null;
    this.bossSpawned = false;
    this.bossDefeated = false;
    this.portal = null;
    this.bannerToast = null;

    this.enemies = [];
    this.projectiles = [];
    this.enemyBullets = [];
    this.pickups = [];
    this.particles = [];
    this.floatingTexts = [];
    this.fxRings = [];
    this.lightningBolts = [];
    this.beams = [];
    this.petalHitMap.clear();

    const m = this.metaBonuses;
    const maxHp = 100 + (this.upgrades.vitality || 0) * 20 + (m.maxHp || 0);
    const sakuraSpd = this.stage.modifier === 'sakura_breeze' ? 0.18 : 0;
    const baseSpeed = 180 * (1 + (this.upgrades.agility || 0) * 0.05 + (m.moveSpd || 0) + sakuraSpd);
    const bonusShield = (this.stage.modifier === 'shield_duel' || this.stage.id === '5-4' ? 1 : 0) + (m.shield || 0);

    const starterSkills = {
      lumina_bolt: Math.max(1, m.startBoltLv || 1),
    };
    if (this.stage.modifier === 'starter_skill' || m.startPetal) {
      starterSkills.petal_orbit = 1;
    }
    if (m.startWisp) {
      starterSkills.sun_wisp = 1;
    }
    if (this.stage.modifier === 'gale_blessing') {
      starterSkills.dandelion_gale = 1;
    }
    if (this.stage.modifier === 'thunder_blessing') {
      starterSkills.thunder_acorn = 1;
    }
    if (this.stage.modifier === 'frost_blessing') {
      starterSkills.frost_lotus = 1;
    }

    const baseDashCd = (this.stage.modifier === 'fast_dash' ? 1.9 : 2.7) * Math.max(0.65, 1 - (m.dashCd || 0));

    this.player = {
      x: WORLD_SIZE / 2,
      y: WORLD_SIZE / 2,
      vx: 0,
      vy: 0,
      facingX: 1,
      facingY: 0,
      radius: 17,
      hp: maxHp,
      maxHp,
      shield: (this.upgrades.shield || 0) + bonusShield,
      baseSpeed,
      level: 1,
      exp: 0,
      nextExp: 32,
      invuln: 0,
      hurtFlash: 0,
      walkCycle: 0,
      dashCooldown: 0,
      dashMaxCooldown: baseDashCd,
      dashActive: 0,
      dashDirX: 1,
      dashDirY: 0,
      skills: starterSkills,
      passives: {},
    };

    this.camera.x = this.player.x;
    this.camera.y = this.player.y;
    this.spawnTimer = 0.6;
    this.chestRespawnTimer = 22;
    this.regenTimer = 0;
    this.skillTimers = {
      lumina_bolt: 0.25,
      thunder_acorn: 1.4,
      dandelion_gale: 1.0,
      frost_lotus: 1.8,
      sun_wisp: 0.8,
    };

    this._generateWorld();
    this._spawnInitialWave();
    this.showToast(`🏮 ${this.stage.code} ${this.stage.name} · 出发！`, 1.8);
    sdk233.trackEvent('run_start', { biome: this.biome.id, stage: this.stage.id, form: this.foxForm.id });

    // 开局赠送技能三选一（含 3-4 / 4-4 / 5-4 关卡规则 + 集齐 12 遗物全鉴羁绊！）
    const bonusPicks =
      (this.stage.modifier === 'double_starter' ? 2 : this.stage.modifier === 'single_starter' ? 1 : 0) +
      (m.bonusLevelUp || 0);
    if (bonusPicks > 0) {
      this.pendingLevelUps = bonusPicks;
      this._openLevelUp();
    }

    this._notifyHud();
  }

  _generateWorld() {
    this.trees = [];
    this.decor = [];
    this.chests = [];
    this.shrines = [];
    this.ambientMotes = [];

    const cx = WORLD_SIZE / 2;
    const cy = WORLD_SIZE / 2;

    // 生成柔和林木 / 樱花树 / 极光晶塔（避开出生点周围210px）
    for (let i = 0; i < 42; i++) {
      let x = randRange(120, WORLD_SIZE - 120);
      let y = randRange(120, WORLD_SIZE - 120);
      if (distSq(x, y, cx, cy) < 210 * 210) continue;
      if (this.trees.some((t) => distSq(x, y, t.x, t.y) < 120 * 120)) continue;
      this.trees.push({
        x,
        y,
        trunkR: randRange(13, 18),
        canopyR: randRange(34, 52),
        swayOffset: Math.random() * Math.PI * 2,
        variant: i % 3,
      });
    }

    // 生成花草、蘑菇圈、青石板、星晶装饰
    const decorTypes = ['flower', 'grass', 'stone', 'mushroom', 'clover'];
    for (let i = 0; i < 190; i++) {
      this.decor.push({
        x: randRange(60, WORLD_SIZE - 60),
        y: randRange(60, WORLD_SIZE - 60),
        type: decorTypes[i % decorTypes.length],
        scale: randRange(0.75, 1.3),
        phase: Math.random() * Math.PI * 2,
        tint: i % 4,
      });
    }

    const allGolden = this.stage?.modifier === 'golden_vault';

    const angle0 = -Math.PI * 0.35;
    this.chests.push({
      id: 'chest_starter',
      x: cx + Math.cos(angle0) * 185,
      y: cy + Math.sin(angle0) * 185,
      radius: 22,
      progress: 0,
      openTime: 1.0,
      opened: false,
      tier: allGolden ? 'rare' : 'common',
      bob: 0,
    });

    const extraChests = allGolden ? 8 : 6;
    for (let i = 0; i < extraChests; i++) {
      const ang = (i / extraChests) * Math.PI * 2 + randRange(-0.22, 0.22);
      const r = randRange(330, 680);
      const x = clamp(cx + Math.cos(ang) * r, 150, WORLD_SIZE - 150);
      const y = clamp(cy + Math.sin(ang) * r, 150, WORLD_SIZE - 150);
      this.chests.push({
        id: `chest_${i}`,
        x,
        y,
        radius: 22,
        progress: 0,
        openTime: allGolden || i % 3 === 0 ? 1.35 : 1.15,
        opened: false,
        tier: allGolden || i % 3 === 0 ? 'rare' : 'common',
        bob: Math.random() * 6,
      });
    }

    const isShrineStage = (this.stage?.goal?.shrines || 0) > 0;
    const shrineCount = isShrineStage ? 5 : 4;
    for (let i = 0; i < shrineCount; i++) {
      const ang = (i / shrineCount) * Math.PI * 2 + Math.PI / 4;
      const r = isShrineStage ? randRange(290, 510) : randRange(420, 620);
      this.shrines.push({
        id: `shrine_${i}`,
        x: clamp(cx + Math.cos(ang) * r, 160, WORLD_SIZE - 160),
        y: clamp(cy + Math.sin(ang) * r, 160, WORLD_SIZE - 160),
        radius: 26,
        progress: 0,
        chargeTime: isShrineStage ? 1.05 : 1.25,
        lit: false,
      });
    }

    // 漂浮蒲公英 / 枫叶 / 萤火 / 樱花瓣 / 极光雪花
    const moteCount = this.biome.id === 'sakura' || this.biome.id === 'aurora' ? 68 : 48;
    for (let i = 0; i < moteCount; i++) {
      this.ambientMotes.push({
        x: Math.random() * WORLD_SIZE,
        y: Math.random() * WORLD_SIZE,
        vx: this.biome.id === 'sakura' ? randRange(-26, -8) : randRange(-14, 14),
        vy: this.biome.id === 'sakura' || this.biome.id === 'aurora' ? randRange(12, 28) : randRange(-18, -5),
        size: randRange(2.2, 4.6),
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  _spawnInitialWave() {
    const firstType = (this.stage?.enemyPool || this.biome.enemies)[0] || 'slime';
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI * 2 + 0.4;
      this._spawnEnemyAt(firstType, this.player.x + Math.cos(ang) * 290, this.player.y + Math.sin(ang) * 290);
    }
  }

  showToast(text, duration = 2.6) {
    this.bannerToast = { text, timer: duration, maxDuration: duration };
  }

  triggerDash() {
    if (this.state !== 'playing' || !this.player) return false;
    const p = this.player;
    if (p.dashCooldown > 0 || p.dashActive > 0) return false;

    const swiftLv = p.passives.swift_paws || 0;
    const stageDashMult = this.stage?.modifier === 'fast_dash' ? 0.7 : 1.0;
    const metaDashMult = Math.max(0.65, 1 - (this.metaBonuses.dashCd || 0));
    const cdFactor = (1 - swiftLv * 0.12) * stageDashMult * metaDashMult;
    p.dashMaxCooldown = Math.max(0.95, 2.7 * cdFactor);
    p.dashCooldown = p.dashMaxCooldown;
    p.dashActive = 0.2 + swiftLv * 0.025;
    p.invuln = Math.max(p.invuln, p.dashActive + 0.18);

    const len = Math.hypot(this.input.moveX, this.input.moveY);
    if (len > 0.15) {
      p.dashDirX = this.input.moveX / len;
      p.dashDirY = this.input.moveY / len;
    } else {
      p.dashDirX = p.facingX;
      p.dashDirY = p.facingY;
    }

    const trailCol = this.foxForm?.palette?.trailColor || '#FFF4C2';
    soundEngine.playDash();
    sdk233.vibrateShort('light');
    this._spawnBurst(p.x, p.y, trailCol, 14, 120);
    this.fxRings.push({
      x: p.x,
      y: p.y,
      r: 12,
      maxR: 62,
      color: trailCol,
      alpha: 0.78,
      life: 0.28,
      maxLife: 0.28,
    });
    return true;
  }

  setPaused(paused) {
    if (paused && this.state === 'playing') {
      this.state = 'paused';
      this._notifyHud();
    } else if (!paused && this.state === 'paused') {
      this.state = 'playing';
      this._notifyHud();
    }
  }

  selectSkill(skillId) {
    if (this.state !== 'levelup' || !this.player) return;
    const def = SKILLS[skillId];
    if (!def) return;

    const p = this.player;
    if (def.type === 'active') {
      const nextLv = (p.skills[skillId] || 0) + 1;
      p.skills[skillId] = Math.min(def.maxLevel, nextLv);
      if (nextLv === def.maxLevel) {
        this.showToast(`✨ 超武蜕变！「${def.evolvedName}」已觉醒！`, 3.0);
        this.fxRings.push({
          x: p.x,
          y: p.y,
          r: 16,
          maxR: 150,
          color: def.color,
          alpha: 0.9,
          life: 0.5,
          maxLife: 0.5,
        });
      }
    } else {
      const nextLv = (p.passives[skillId] || 0) + 1;
      p.passives[skillId] = Math.min(def.maxLevel, nextLv);
      if (skillId === 'honey_heart') {
        const bonus = nextLv >= 3 ? 30 : 25;
        p.maxHp += bonus;
        p.hp = Math.min(p.maxHp, p.hp + 35);
      }
    }

    soundEngine.playClick();
    this.pendingLevelUps = Math.max(0, this.pendingLevelUps - 1);
    if (this.pendingLevelUps > 0) {
      this._openLevelUp();
    } else {
      this.state = 'playing';
      if (this.callbacks.onLevelUpClose) this.callbacks.onLevelUpClose();
    }
    this._notifyHud();
  }

  rerollLevelUpChoices() {
    if (this.state !== 'levelup') return;
    this.skillRerollsUsed += 1;
    this.levelUpChoices = this._rollSkillChoices();
    if (this.callbacks.onLevelUp) {
      this.callbacks.onLevelUp(this.levelUpChoices, this.player);
    }
  }

  revivePlayer() {
    if (this.state !== 'downed' || !this.player) return;
    this.revivesUsed += 1;
    const p = this.player;
    p.hp = p.maxHp;
    p.shield = Math.max(p.shield, 1);
    p.invuln = 2.4;
    this.enemyBullets = [];

    // 强力清场微光冲击波，防止复活秒躺
    for (const e of this.enemies) {
      const dx = e.x - p.x;
      const dy = e.y - p.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d < 260) {
        e.knockX += (dx / d) * 320;
        e.knockY += (dy / d) * 320;
        e.hp -= 45;
      }
    }
    this.fxRings.push({
      x: p.x,
      y: p.y,
      r: 20,
      maxR: 280,
      color: '#FFE07A',
      alpha: 0.95,
      life: 0.55,
      maxLife: 0.55,
    });
    this._spawnBurst(p.x, p.y, '#FFE07A', 26, 210);
    soundEngine.playExtractSuccess();
    this.showToast('✨ 提灯重燃！满血复活并守护了全部行囊！', 2.8);
    this.state = 'playing';
    this._notifyHud();
  }

  giveUpRun() {
    if (!this.player) return;
    this._finishRun('defeat');
  }

  update(dt) {
    const safeDt = Math.min(dt, 0.05);

    if (this.bannerToast) {
      this.bannerToast.timer -= safeDt;
      if (this.bannerToast.timer <= 0) this.bannerToast = null;
    }

    if (this.state !== 'playing' || !this.player) return;

    if (this.hitStop > 0) {
      this.hitStop -= safeDt;
      return;
    }

    this.time += safeDt;
    if (this.shakeTime > 0) this.shakeTime = Math.max(0, this.shakeTime - safeDt);

    this._updateAmbient(safeDt);
    this._updatePlayer(safeDt);
    this._updateWorldEvents(safeDt);
    this._updatePOIs(safeDt);
    this._updateSkills(safeDt);
    this._updateProjectiles(safeDt);
    this._updateEnemies(safeDt);
    this._updateBoss(safeDt);
    this._updateEnemyBullets(safeDt);
    this._updatePickups(safeDt);
    this._updateFX(safeDt);

    // 摄像机柔和跟随
    const smooth = 1 - Math.exp(-8.5 * safeDt);
    this.camera.x += (this.player.x - this.camera.x) * smooth;
    this.camera.y += (this.player.y - this.camera.y) * smooth;

    this._notifyHud();
  }

  _updateAmbient(dt) {
    for (const m of this.ambientMotes) {
      m.phase += dt * 1.4;
      m.x += (m.vx + Math.sin(m.phase) * 8) * dt;
      m.y += m.vy * dt;
      if (m.y < 0) m.y = WORLD_SIZE;
      if (m.y > WORLD_SIZE) m.y = 0;
      if (m.x < 0) m.x = WORLD_SIZE;
      if (m.x > WORLD_SIZE) m.x = 0;
    }
  }

  _getMoveVector() {
    let kx = 0;
    let ky = 0;
    if (this.input.keys.has('KeyW') || this.input.keys.has('ArrowUp')) ky -= 1;
    if (this.input.keys.has('KeyS') || this.input.keys.has('ArrowDown')) ky += 1;
    if (this.input.keys.has('KeyA') || this.input.keys.has('ArrowLeft')) kx -= 1;
    if (this.input.keys.has('KeyD') || this.input.keys.has('ArrowRight')) kx += 1;

    if (kx !== 0 || ky !== 0) {
      const len = Math.hypot(kx, ky);
      return { x: kx / len, y: ky / len };
    }
    return { x: this.input.moveX, y: this.input.moveY };
  }

  _updatePlayer(dt) {
    const p = this.player;
    if (p.invuln > 0) p.invuln = Math.max(0, p.invuln - dt);
    if (p.hurtFlash > 0) p.hurtFlash = Math.max(0, p.hurtFlash - dt);
    if (p.dashCooldown > 0) p.dashCooldown = Math.max(0, p.dashCooldown - dt);

    // 蜜露心果持续回血
    const heartLv = p.passives.honey_heart || 0;
    if (heartLv >= 2 && p.hp < p.maxHp) {
      this.regenTimer += dt;
      const interval = heartLv >= 3 ? 4.8 : 6.0;
      if (this.regenTimer >= interval) {
        this.regenTimer = 0;
        const heal = heartLv >= 4 ? 9 : heartLv === 3 ? 6 : 4;
        p.hp = Math.min(p.maxHp, p.hp + heal);
        this._spawnText(p.x, p.y - 24, `+${heal}`, '#5BB86B', false);
      }
    }

    // 图鉴/形态永久自动回血（如星穹冰凰羽每 8 秒回血）
    if ((this.metaBonuses.regen || 0) > 0 && p.hp < p.maxHp) {
      this.metaRegenTimer += dt;
      if (this.metaRegenTimer >= 8) {
        this.metaRegenTimer = 0;
        const heal = this.metaBonuses.regen;
        p.hp = Math.min(p.maxHp, p.hp + heal);
        this._spawnText(p.x, p.y - 28, `+${heal}✨`, '#8EF7DC', false);
      }
    }

    const swiftLv = p.passives.swift_paws || 0;
    const speed = p.baseSpeed * (1 + swiftLv * 0.12);
    const trailCol = this.foxForm?.palette?.trailColor || '#FFE58F';

    if (p.dashActive > 0) {
      p.dashActive -= dt;
      const dashSpeed = speed * 2.85;
      p.vx = p.dashDirX * dashSpeed;
      p.vy = p.dashDirY * dashSpeed;
      if (Math.random() < 0.75) {
        this.particles.push({
          x: p.x + randRange(-8, 8),
          y: p.y + randRange(-8, 8),
          vx: -p.dashDirX * 30,
          vy: -p.dashDirY * 30,
          r: randRange(3, 6),
          color: trailCol,
          life: 0.28,
          maxLife: 0.28,
        });
      }
      if (p.dashActive <= 0 && swiftLv >= 3) {
        this.fxRings.push({
          x: p.x,
          y: p.y,
          r: 14,
          maxR: 92,
          color: '#9BE07E',
          alpha: 0.85,
          life: 0.3,
          maxLife: 0.3,
        });
        this._damageArea(p.x, p.y, 92, 34 * this._getDamageMult(), 150, '#9BE07E');
      }
    } else {
      const mv = this._getMoveVector();
      p.vx = mv.x * speed;
      p.vy = mv.y * speed;
      if (Math.hypot(mv.x, mv.y) > 0.1) {
        p.facingX = mv.x;
        p.facingY = mv.y;
        p.walkCycle += dt * 11;
        // 二阶及以上进化形态移动时撒落专属华丽粒子拖尾（枫叶/萤火/樱瓣/极光星尘）
        if ((this.foxForm?.tier || 1) >= 2 && Math.random() < 0.26) {
          this.particles.push({
            x: p.x + randRange(-10, 10),
            y: p.y + randRange(2, 14),
            vx: -mv.x * 18 + randRange(-12, 12),
            vy: -mv.y * 18 + randRange(-12, 12),
            r: randRange(2.2, 4.4),
            color: trailCol,
            life: 0.42,
            maxLife: 0.42,
          });
        }
      }
    }

    const prevX = p.x;
    const prevY = p.y;
    p.x = clamp(p.x + p.vx * dt, 48, WORLD_SIZE - 48);
    p.y = clamp(p.y + p.vy * dt, 48, WORLD_SIZE - 48);

    // 柔和绕树碰撞（顺滑推开，绝不卡死）
    for (const t of this.trees) {
      const minD = p.radius + t.trunkR;
      const dx = p.x - t.x;
      const dy = p.y - t.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < minD * minD && d2 > 0.001) {
        const d = Math.sqrt(d2);
        const push = minD - d;
        p.x += (dx / d) * push;
        p.y += (dy / d) * push;
      }
    }

    const moved = Math.hypot(p.x - prevX, p.y - prevY);
    if (moved > 0.05) {
      this.tutorialMovedDist += moved;
    }
  }

  _isStageGoalReady() {
    const g = this.stage?.goal;
    if (!g) return false;
    if (g.type === 'treasure_hunt') {
      return this.chestsOpened >= (g.chests || 2) && this.kills >= (g.kills || 0);
    }
    if (g.type === 'light_shrines') {
      return this.shrinesLit >= (g.shrines || 3) && this.kills >= (g.kills || 0);
    }
    if (g.type === 'survive_horde') {
      return this.time >= (g.duration || 70) && this.kills >= (g.kills || 0);
    }
    if (g.type === 'vault_extract') {
      return this.chestsOpened >= (g.chests || 3);
    }
    return false;
  }

  _spawnExtractionPortal(dist = 200, toastMsg = '🌸 目标达成！归途花阵已绽放，站进光圈即可通关！') {
    const ang = Math.random() * Math.PI * 2;
    this.portal = {
      x: clamp(this.player.x + Math.cos(ang) * dist, 180, WORLD_SIZE - 180),
      y: clamp(this.player.y + Math.sin(ang) * dist, 180, WORLD_SIZE - 180),
      radius: 58,
      progress: 0,
      extractTime: 1.9,
      pulse: 0,
    };
    soundEngine.playChest();
    this.showToast(toastMsg, 4.2);
  }

  _updateWorldEvents(dt) {
    const g = this.stage?.goal || { type: 'defeat_boss', bossTime: 60 };
    const stageSpawnRate = this.stage?.spawnRate || this.biome.spawnRate;

    // 1. 按当前关卡目标触发「归途花阵」或「章节领主」或「无尽试炼」
    if (g.type === 'endless') {
      if (!this.portal && this.time >= (g.extractInterval || 60)) {
        this._spawnExtractionPortal(240, '🌸 无尽归途花阵开启！随时可踏入带走战利品，或继续冲刺更高记录！');
      }
      if ((!this.boss || this.boss.dead) && this.time >= this.endlessNextBossTime) {
        this.endlessBossWave += 1;
        this.endlessNextBossTime = this.time + (g.bossInterval || 90);
        this._spawnBoss(true);
      }
    } else if (g.type === 'defeat_boss') {
      if (!this.bossSpawned && this.time >= (g.bossTime || 48)) {
        this._spawnBoss(false);
      }
    } else {
      if (!this.goalCompleted && this._isStageGoalReady()) {
        this.goalCompleted = true;
        if (!this.portal) {
          this._spawnExtractionPortal(
            185,
            g.type === 'vault_extract'
              ? '💎 金箱搜刮达标！赶在倒计时结束前踩进花阵撤离（可多开箱冲三星）！'
              : '🌸 关卡目标达成！归途花阵就在附近，站进光圈即刻通关！'
          );
        }
      }
      if (g.type === 'vault_extract' && this.time >= (g.timeLimit || 95)) {
        this.showToast('⏰ 宝库迷雾闭合，未能及时撤离！', 3.0);
        this._finishRun('defeat');
        return;
      }
    }

    // 2. 持续刷怪（按关卡刷怪率平滑递增）
    const maxEnemies = Math.min(64, Math.floor(13 + this.time * 0.26 * stageSpawnRate));
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0 && this.enemies.length < maxEnemies) {
      const baseInterval = Math.max(0.28, (1.36 - this.time * 0.005) / stageSpawnRate);
      this.spawnTimer = baseInterval;
      const batch = this.time > 60 ? 3 : this.time > 22 ? 2 : 1;
      for (let i = 0; i < batch; i++) {
        this._spawnEdgeEnemy();
      }
    }

    // 3. 宝箱周期性林间补刷，确保寻宝/金箱关永远有充足宝箱
    this.chestRespawnTimer -= dt;
    if (this.chestRespawnTimer <= 0) {
      this.chestRespawnTimer = 20;
      const activeChests = this.chests.filter((c) => !c.opened).length;
      if (activeChests < 4) {
        const ang = Math.random() * Math.PI * 2;
        const r = randRange(290, 520);
        const allGolden = this.stage?.modifier === 'golden_vault';
        this.chests.push({
          id: `chest_dyn_${Math.floor(this.time)}`,
          x: clamp(this.player.x + Math.cos(ang) * r, 140, WORLD_SIZE - 140),
          y: clamp(this.player.y + Math.sin(ang) * r, 140, WORLD_SIZE - 140),
          radius: 22,
          progress: 0,
          openTime: allGolden ? 1.3 : 1.15,
          opened: false,
          tier: allGolden || Math.random() < 0.42 ? 'rare' : 'common',
          bob: 0,
        });
      }
    }
  }

  _updatePOIs(dt) {
    const p = this.player;

    // 星露宝箱交互
    for (const c of this.chests) {
      if (c.opened) continue;
      c.bob += dt * 3;
      const near = distSq(p.x, p.y, c.x, c.y) < 64 * 64;
      if (near) {
        c.progress += dt / c.openTime;
        if (c.progress >= 1) {
          this._openChest(c);
        }
      } else if (c.progress > 0) {
        c.progress = Math.max(0, c.progress - dt * 0.8);
      }
    }

    // 萤火祭坛交互
    for (const s of this.shrines) {
      if (s.lit) continue;
      const near = distSq(p.x, p.y, s.x, s.y) < 68 * 68;
      if (near) {
        s.progress += dt / s.chargeTime;
        if (s.progress >= 1) {
          this._activateShrine(s);
        }
      } else if (s.progress > 0) {
        s.progress = Math.max(0, s.progress - dt * 0.7);
      }
    }

    // 撤离花阵交互
    if (this.portal) {
      this.portal.pulse += dt * 3;
      const inside = distSq(p.x, p.y, this.portal.x, this.portal.y) < (this.portal.radius + 10) ** 2;
      if (inside) {
        this.portal.progress += dt / this.portal.extractTime;
        if (Math.random() < 0.45) {
          this.particles.push({
            x: this.portal.x + randRange(-40, 40),
            y: this.portal.y + randRange(-25, 25),
            vx: randRange(-12, 12),
            vy: randRange(-95, -45),
            r: randRange(2.5, 4.5),
            color: '#FFE787',
            life: 0.45,
            maxLife: 0.45,
          });
        }
        if (this.portal.progress >= 1) {
          this._finishRun('extracted');
        }
      } else if (this.portal.progress > 0) {
        this.portal.progress = Math.max(0, this.portal.progress - dt * 0.9);
      }
    }
  }

  _openChest(chest) {
    chest.opened = true;
    this.chestsOpened += 1;
    soundEngine.playChest();
    sdk233.vibrateShort('medium');
    this._spawnBurst(chest.x, chest.y, chest.tier === 'rare' ? '#FFD159' : '#FFF1B8', 22, 165);
    this.fxRings.push({
      x: chest.x,
      y: chest.y,
      r: 14,
      maxR: 96,
      color: '#FFD159',
      alpha: 0.9,
      life: 0.4,
      maxLife: 0.4,
    });

    const lootMult = this.stage?.lootMultiplier || this.biome.lootMultiplier;
    const coinCount = chest.tier === 'rare' ? 8 : 5;
    for (let i = 0; i < coinCount; i++) {
      const ang = (i / coinCount) * Math.PI * 2 + Math.random() * 0.4;
      const spd = randRange(50, 95);
      this.pickups.push({
        type: 'coin',
        x: chest.x + Math.cos(ang) * 14,
        y: chest.y + Math.sin(ang) * 14,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        value: Math.round((chest.tier === 'rare' ? 6 : 4) * lootMult),
        magnetized: false,
      });
    }

    // 必定掉一颗回血蜜果
    this.pickups.push({
      type: 'berry',
      x: chest.x,
      y: chest.y + 12,
      vx: randRange(-30, 30),
      vy: randRange(-30, 30),
      value: 24,
      magnetized: false,
    });

    // 掉落遗物进入搜打撤行囊（按当前场景匹配可探索遗物！）
    if (chest.tier === 'rare' || Math.random() < 0.68) {
      const biomePool = RELICS.filter((r) => !r.bossOnly && (!r.biomes || r.biomes.includes(this.biome.id)));
      const pool = biomePool.length > 0 ? biomePool : RELICS.filter((r) => !r.bossOnly);
      const relic = pool[Math.floor(Math.random() * pool.length)];
      this.runRelics.push(relic.id);
      this.runCoins += Math.round(relic.value * 0.35 * lootMult);
      this.score += relic.value * 3;
      this.showToast(`🎁 发现遗物「${relic.icon} ${relic.name}」(${relic.buffText})！`, 2.8);
      this._spawnText(chest.x, chest.y - 26, `+${relic.name}`, '#F5B841', true);
    } else {
      this._spawnText(chest.x, chest.y - 24, '星露宝箱开启！', '#FFE07A', true);
    }
  }

  _activateShrine(shrine) {
    shrine.lit = true;
    this.shrinesLit += 1;
    soundEngine.playLevelUp();
    sdk233.vibrateShort('medium');
    const p = this.player;
    p.hp = Math.min(p.maxHp, p.hp + 30);
    this.score += 140;
    this.fxRings.push({
      x: shrine.x,
      y: shrine.y,
      r: 20,
      maxR: 250,
      color: '#7EE8C7',
      alpha: 0.92,
      life: 0.55,
      maxLife: 0.55,
    });

    this._damageArea(shrine.x, shrine.y, 240, 68 * this._getDamageMult(), 240, '#7EE8C7');

    if (this.stage?.modifier === 'night_fog') {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        this.pickups.push({
          type: 'exp',
          x: shrine.x + Math.cos(a) * 20,
          y: shrine.y + Math.sin(a) * 20,
          vx: Math.cos(a) * 70,
          vy: Math.sin(a) * 70,
          value: 20,
          magnetized: true,
        });
      }
    }

    for (const item of this.pickups) {
      if (item.type === 'exp' || item.type === 'coin') {
        item.magnetized = true;
      }
    }

    if (this.stage?.modifier === 'night_fog') {
      this.showToast(`🌙 祭坛点亮 (${this.shrinesLit}/${this.stage.goal.shrines})！提灯光圈扩大！`, 2.8);
    } else {
      this.showToast('🏮 萤火祭坛点亮！生命恢复 + 净化冲击 + 全图吸星露！', 2.8);
    }
  }

  _getDamageMult() {
    return 1 + (this.upgrades.power || 0) * 0.12 + (this.metaBonuses.dmgMult || 0);
  }

  _getAreaMult() {
    return 1 + (this.metaBonuses.areaMult || 0);
  }

  _getAtkSpdMult() {
    return 1 + (this.metaBonuses.atkSpd || 0);
  }

  _rollCrit(baseDmg) {
    const cloverLv = this.player.passives.lucky_clover || 0;
    const sakuraCrit = this.stage?.modifier === 'sakura_breeze' ? 0.12 : 0;
    const critChance = 0.08 + cloverLv * 0.11 + (this.metaBonuses.critRate || 0) + sakuraCrit;
    const critMult = cloverLv >= 2 ? 1.85 : 1.55;
    if (Math.random() < critChance) {
      return { dmg: Math.round(baseDmg * critMult), crit: true };
    }
    return { dmg: Math.round(baseDmg), crit: false };
  }

  _findNearestEnemies(x, y, maxRange, count = 1) {
    const maxR2 = maxRange * maxRange;
    const list = [];
    for (const e of this.enemies) {
      const d2 = distSq(x, y, e.x, e.y);
      if (d2 <= maxR2) list.push({ entity: e, d2 });
    }
    if (this.boss && this.boss.hp > 0) {
      const d2 = distSq(x, y, this.boss.x, this.boss.y);
      if (d2 <= maxR2) list.push({ entity: this.boss, d2 });
    }
    list.sort((a, b) => a.d2 - b.d2);
    return list.slice(0, count).map((item) => item.entity);
  }

  setViewport(width, height) {
    this.viewWidth = Math.max(280, width);
    this.viewHeight = Math.max(360, height);
  }

  toggleAimMode() {
    this.input.aimMode = this.input.aimMode === 'auto' ? 'mouse' : 'auto';
    if (this.state === 'playing') {
      this.showToast(
        this.input.aimMode === 'mouse'
          ? '🖱️ 鼠标精准瞄准已开启（Tab 切回自动）'
          : '🎯 智能自动瞄准已开启（Tab 切换鼠标瞄准）',
        2.4
      );
    }
    this._notifyHud();
    return this.input.aimMode;
  }

  _getAimAngle(p, maxRange) {
    if (this.input.aimMode === 'mouse' && this.input.mouseActive) {
      const worldX = this.camera.x - this.viewWidth / 2 + this.input.mouseScreenX;
      const worldY = this.camera.y - this.viewHeight / 2 + this.input.mouseScreenY;
      return Math.atan2(worldY - p.y, worldX - p.x);
    }
    const targets = this._findNearestEnemies(p.x, p.y, maxRange, 1);
    const target = targets[0];
    return target
      ? Math.atan2(target.y - p.y, target.x - p.x)
      : Math.atan2(p.facingY, p.facingX);
  }

  _updateSkills(dt) {
    const p = this.player;
    const dmgMult = this._getDamageMult();
    const areaMult = this._getAreaMult();
    const spdDt = dt * this._getAtkSpdMult();

    // 1. 萤火连弹 / 星瀑流光
    const boltLv = p.skills.lumina_bolt || 0;
    if (boltLv > 0) {
      this.skillTimers.lumina_bolt -= spdDt;
      if (this.skillTimers.lumina_bolt <= 0) {
        const evolved = boltLv >= 5;
        const cd = evolved ? 0.24 : Math.max(0.32, 0.56 - (boltLv - 1) * 0.06);
        this.skillTimers.lumina_bolt = cd;
        const baseAngle = this._getAimAngle(p, 480);
        const shots = evolved ? 3 : boltLv >= 4 ? 3 : boltLv >= 2 ? 2 : 1;
        const spread = evolved ? 0.14 : 0.18;
        const dmg = (evolved ? 34 : 20 + boltLv * 5) * dmgMult;

        for (let i = 0; i < shots; i++) {
          const offset = (i - (shots - 1) / 2) * spread;
          const ang = baseAngle + offset;
          this.projectiles.push({
            kind: 'bolt',
            evolved,
            x: p.x + Math.cos(ang) * 18,
            y: p.y + Math.sin(ang) * 18,
            vx: Math.cos(ang) * (evolved ? 540 : 440),
            vy: Math.sin(ang) * (evolved ? 540 : 440),
            radius: evolved ? 8 : 6,
            dmg,
            pierce: evolved ? 3 : boltLv >= 3 ? 1 : 0,
            splash: (evolved ? 46 : boltLv >= 4 ? 34 : 0) * areaMult,
            life: 1.25,
            hitIds: new Set(),
            color: evolved ? '#FFD84D' : '#F8C44F',
          });
        }
        soundEngine.playShoot();
      }
    }

    // 2. 花瓣环刃 / 绯樱飓风
    const petalLv = p.skills.petal_orbit || 0;
    if (petalLv > 0) {
      const evolved = petalLv >= 5;
      const count = evolved ? 6 : petalLv >= 4 ? 4 : petalLv >= 2 ? 3 : 2;
      const orbitR = (evolved ? 98 : petalLv >= 3 ? 84 : 70) * areaMult;
      const speed = evolved ? 5.2 : 2.9 + petalLv * 0.42;
      this.petalAngle += spdDt * speed;
      const dmg = (evolved ? 38 : 18 + petalLv * 6) * dmgMult;

      for (const [key, t] of this.petalHitMap.entries()) {
        if (t - dt <= 0) this.petalHitMap.delete(key);
        else this.petalHitMap.set(key, t - dt);
      }

      const targets = this.boss ? [...this.enemies, this.boss] : this.enemies;
      for (let i = 0; i < count; i++) {
        const ang = this.petalAngle + (i / count) * Math.PI * 2;
        const bx = p.x + Math.cos(ang) * orbitR;
        const by = p.y + Math.sin(ang) * orbitR;
        const bladeR = (evolved ? 15 : 12) * areaMult;

        for (const e of targets) {
          if (e.hp <= 0) continue;
          const hitKey = `${e.uid}_${i}`;
          if (this.petalHitMap.has(hitKey)) continue;
          const minR = bladeR + e.radius;
          if (distSq(bx, by, e.x, e.y) <= minR * minR) {
            this.petalHitMap.set(hitKey, evolved ? 0.2 : 0.32);
            const kb = evolved ? 185 : petalLv >= 4 ? 145 : 95;
            this._hitEnemy(e, dmg, bx, by, kb, evolved ? '#FF6E8E' : '#F58DA2');
          }
        }
      }
    }

    // 3. 落雷松果 / 苍穹雷鸣
    const thunderLv = p.skills.thunder_acorn || 0;
    if (thunderLv > 0) {
      this.skillTimers.thunder_acorn -= spdDt;
      if (this.skillTimers.thunder_acorn <= 0) {
        const evolved = thunderLv >= 5;
        this.skillTimers.thunder_acorn = evolved ? 1.65 : Math.max(1.9, 3.0 - thunderLv * 0.26);
        const strikes = evolved ? 5 : thunderLv >= 4 ? 3 : thunderLv >= 2 ? 2 : 1;
        const targets = this._findNearestEnemies(p.x, p.y, 380, strikes + 3);
        if (targets.length > 0) {
          const aoer = (evolved ? 82 : thunderLv >= 3 ? 68 : 54) * areaMult;
          const dmg = (evolved ? 64 : 34 + thunderLv * 10) * dmgMult;
          for (let i = 0; i < strikes; i++) {
            const t = targets[i % targets.length];
            const tx = t.x + randRange(-14, 14);
            const ty = t.y + randRange(-14, 14);
            this.lightningBolts.push({
              x: tx,
              y: ty,
              life: 0.28,
              maxLife: 0.28,
              color: evolved ? '#6DF2BF' : '#FFE46B',
            });
            this.fxRings.push({
              x: tx,
              y: ty,
              r: 10,
              maxR: aoer,
              color: evolved ? '#6DF2BF' : '#FFE46B',
              alpha: 0.85,
              life: 0.34,
              maxLife: 0.34,
            });
            this._damageArea(tx, ty, aoer, dmg, 80, '#FFE46B', evolved ? 1.2 : 0);
          }
          soundEngine.playThunder();
          this._triggerShake(0.12, 4);
        }
      }
    }

    // 4. 蒲公英风刃 / 青岚龙卷
    const galeLv = p.skills.dandelion_gale || 0;
    if (galeLv > 0) {
      this.skillTimers.dandelion_gale -= spdDt;
      if (this.skillTimers.dandelion_gale <= 0) {
        const evolved = galeLv >= 5;
        this.skillTimers.dandelion_gale = evolved ? 1.55 : Math.max(1.5, 2.35 - galeLv * 0.2);
        const baseAng = this._getAimAngle(p, 480);
        const count = evolved ? 3 : galeLv >= 4 ? 3 : galeLv >= 2 ? 2 : 1;
        const dmg = (evolved ? 48 : 24 + galeLv * 8) * dmgMult;

        for (let i = 0; i < count; i++) {
          const ang = baseAng + (i - (count - 1) / 2) * 0.28;
          this.projectiles.push({
            kind: 'gale',
            evolved,
            x: p.x + Math.cos(ang) * 20,
            y: p.y + Math.sin(ang) * 20,
            vx: Math.cos(ang) * (evolved ? 380 : 320),
            vy: Math.sin(ang) * (evolved ? 380 : 320),
            angle: ang,
            radius: (evolved ? 26 : galeLv >= 3 ? 21 : 16) * areaMult,
            dmg,
            pierce: 99,
            slow: 1.4,
            life: evolved ? 1.65 : 1.05,
            maxLife: evolved ? 1.65 : 1.05,
            hitIds: new Set(),
            color: evolved ? '#58D68D' : '#8CE08A',
          });
        }
        soundEngine.playDash();
      }
    }

    // 5. 霜露法阵 / 极光冰莲
    const frostLv = p.skills.frost_lotus || 0;
    if (frostLv > 0) {
      this.skillTimers.frost_lotus -= spdDt;
      if (this.skillTimers.frost_lotus <= 0) {
        const evolved = frostLv >= 5;
        this.skillTimers.frost_lotus = evolved ? 2.4 : Math.max(2.7, 4.1 - frostLv * 0.32);
        const radius = (evolved ? 195 : frostLv >= 2 ? 148 : 118) * areaMult;
        const dmg = (evolved ? 56 : 24 + frostLv * 8) * dmgMult;
        const slowTime = evolved ? 3.2 : frostLv >= 3 ? 2.4 : 1.6;

        this.fxRings.push({
          x: p.x,
          y: p.y,
          r: 18,
          maxR: radius,
          color: evolved ? '#7DF2FF' : '#6ED1E0',
          alpha: 0.9,
          life: 0.45,
          maxLife: 0.45,
        });
        if (evolved) {
          this.fxRings.push({
            x: p.x,
            y: p.y,
            r: 8,
            maxR: radius * 0.68,
            color: '#D5FCFF',
            alpha: 0.85,
            life: 0.36,
            maxLife: 0.36,
          });
        }
        this._damageArea(p.x, p.y, radius, dmg, 65, '#8AE8F5', slowTime);
        soundEngine.playFrost();
      }
    }

    // 6. 暖阳星灵 / 双子星灵
    const wispLv = p.skills.sun_wisp || 0;
    if (wispLv > 0) {
      this.wispAngle += dt * 1.9;
      this.skillTimers.sun_wisp -= spdDt;
      if (this.skillTimers.sun_wisp <= 0) {
        const evolved = wispLv >= 5;
        this.skillTimers.sun_wisp = evolved ? 0.72 : Math.max(0.82, 1.45 - wispLv * 0.14);
        const wispCount = evolved ? 2 : 1;
        const targets = this._findNearestEnemies(p.x, p.y, 350 * Math.max(1, areaMult * 0.95), wispCount);
        const dmg = (evolved ? 42 : 24 + wispLv * 8) * dmgMult;

        for (let i = 0; i < wispCount; i++) {
          const target = targets[i] || targets[0];
          if (!target) continue;
          const ang = this.wispAngle + i * Math.PI;
          const wx = p.x + Math.cos(ang) * 44;
          const wy = p.y + Math.sin(ang) * 44;
          this.beams.push({
            x1: wx,
            y1: wy,
            x2: target.x,
            y2: target.y,
            width: evolved ? 7 : wispLv >= 3 ? 5.5 : 4,
            color: evolved ? '#FFB84D' : '#FFA654',
            life: 0.22,
            maxLife: 0.22,
          });
          this._hitEnemy(target, dmg, wx, wy, 45, '#FFB84D');
        }
        if (targets.length > 0) soundEngine.playHit(false);
      }
    }
  }

  _updateProjectiles(dt) {
    const targets = this.boss ? [...this.enemies, this.boss] : this.enemies;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.life -= dt;
      if (pr.life <= 0) {
        this.projectiles.splice(i, 1);
        continue;
      }

      // 超武青岚龙卷具备回旋效果
      if (pr.kind === 'gale' && pr.evolved && pr.life < pr.maxLife * 0.52) {
        const dx = this.player.x - pr.x;
        const dy = this.player.y - pr.y;
        const d = Math.hypot(dx, dy) || 1;
        pr.vx += (dx / d) * 620 * dt;
        pr.vy += (dy / d) * 620 * dt;
        pr.angle = Math.atan2(pr.vy, pr.vx);
      }

      pr.x += pr.vx * dt;
      pr.y += pr.vy * dt;

      if (pr.kind === 'bolt' && Math.random() < 0.45) {
        this.particles.push({
          x: pr.x,
          y: pr.y,
          vx: randRange(-15, 15),
          vy: randRange(-15, 15),
          r: randRange(1.8, 3.2),
          color: pr.color,
          life: 0.18,
          maxLife: 0.18,
        });
      }

      let removed = false;
      for (const e of targets) {
        if (e.hp <= 0 || pr.hitIds.has(e.uid)) continue;
        const minR = pr.radius + e.radius;
        if (distSq(pr.x, pr.y, e.x, e.y) <= minR * minR) {
          pr.hitIds.add(e.uid);
          if (pr.slow) e.slowTimer = Math.max(e.slowTimer || 0, pr.slow);
          this._hitEnemy(e, pr.dmg, pr.x, pr.y, pr.kind === 'gale' ? 110 : 75, pr.color);

          if (pr.splash > 0) {
            this.fxRings.push({
              x: pr.x,
              y: pr.y,
              r: 6,
              maxR: pr.splash,
              color: pr.color,
              alpha: 0.7,
              life: 0.22,
              maxLife: 0.22,
            });
            this._damageArea(pr.x, pr.y, pr.splash, pr.dmg * 0.5, 45, pr.color, 0, e.uid);
          }

          if (pr.pierce > 0) {
            pr.pierce -= 1;
          } else {
            this.projectiles.splice(i, 1);
            removed = true;
            break;
          }
        }
      }
      if (removed) continue;
    }
  }

  _damageArea(cx, cy, radius, dmg, knockback, color, slowSec = 0, excludeUid = null) {
    const r2 = radius * radius;
    const targets = this.boss ? [...this.enemies, this.boss] : this.enemies;
    for (const e of targets) {
      if (e.hp <= 0 || e.uid === excludeUid) continue;
      if (distSq(cx, cy, e.x, e.y) <= r2 + e.radius * e.radius) {
        if (slowSec > 0) e.slowTimer = Math.max(e.slowTimer || 0, slowSec);
        this._hitEnemy(e, dmg, cx, cy, knockback, color);
      }
    }
  }

  _hitEnemy(e, rawDmg, srcX, srcY, knockback, color) {
    const { dmg, crit } = this._rollCrit(rawDmg);
    e.hp -= dmg;
    e.hitFlash = 0.12;
    e.squash = 0.28;

    const dx = e.x - srcX;
    const dy = e.y - srcY;
    const d = Math.hypot(dx, dy) || 1;
    const kbScale = e.isBoss ? 0.14 : 1.0;
    e.knockX += (dx / d) * knockback * kbScale;
    e.knockY += (dy / d) * knockback * kbScale;

    this._spawnText(
      e.x + randRange(-10, 10),
      e.y - e.radius - 4,
      crit ? `${dmg}!` : `${dmg}`,
      crit ? '#FFD046' : '#FFFFFF',
      crit
    );
    this._spawnBurst(e.x, e.y, color, crit ? 7 : 4, crit ? 115 : 75);
    soundEngine.playHit(crit);

    if (e.hp <= 0) {
      this._onEnemyKilled(e);
    }
  }

  _onEnemyKilled(e) {
    if (e.dead) return;
    e.dead = true;
    this.kills += 1;

    const lootMult = this.stage?.lootMultiplier || this.biome.lootMultiplier;

    if (e.isBoss) {
      const isEndless = this.stage?.goal?.type === 'endless';
      const relicId = e.relicId || this.biome.boss.relicId;
      const rewardCoins = e.rewardCoins || this.biome.boss.rewardCoins;
      const rewardShards = e.rewardShards || this.biome.boss.rewardShards;
      const relic = RELICS.find((r) => r.id === relicId);
      if (relic) this.runRelics.push(relic.id);
      this.runCoins += Math.round(rewardCoins * lootMult);
      this.runShards += rewardShards;
      this.score += isEndless ? 1000 + this.endlessBossWave * 400 : 1200;
      this._spawnBurst(e.x, e.y, '#FFE47A', 42, 240);
      this._triggerShake(0.35, 10);
      soundEngine.playExtractSuccess();

      if (isEndless) {
        this.boss = null;
        this.pickups.push({
          type: 'berry',
          x: e.x,
          y: e.y,
          vx: 0,
          vy: 0,
          value: 45,
          magnetized: false,
        });
        this.showToast(
          `🏆 击败无尽第 ${this.endlessBossWave} 波领主「${e.name}」！获得 ${relic ? relic.icon + relic.name : '巨额星光币'}！`,
          3.8
        );
        return;
      }

      this.bossDefeated = true;
      this.showToast(`🏆 击败「${e.name}」！关卡通关！`, 3.2);
      // 稍停0.7秒让玩家看到爆裂动画再进入凯旋结算
      window.setTimeout(() => {
        if (this.state === 'playing') {
          this._finishRun('victory');
        }
      }, 750);
      return;
    }

    this.score += Math.round(e.exp * 2.5);
    this._spawnBurst(e.x, e.y, e.belly || '#DDECC9', 9, 105);

    // 掉落星露经验珠（2-1 狂潮关 +45% 经验）
    const xpMult = this.stage?.modifier === 'xp_rush' ? 1.45 : 1.0;
    this.pickups.push({
      type: 'exp',
      x: e.x,
      y: e.y,
      vx: randRange(-35, 35),
      vy: randRange(-35, 35),
      value: Math.round(e.exp * xpMult),
      magnetized: false,
    });

    // 掉落星光币（2-2 弹幕关双倍掉币）
    const cloverLv = this.player.passives.lucky_clover || 0;
    const isBounty = this.stage?.modifier === 'bullet_bounty';
    const coinDropChance = (isBounty ? 0.65 : 0.36) + cloverLv * 0.08;
    if (Math.random() < coinDropChance) {
      const coinVal = Math.max(1, Math.round(e.coins * lootMult * (isBounty ? 2 : 1)));
      this.pickups.push({
        type: 'coin',
        x: e.x + randRange(-8, 8),
        y: e.y + randRange(-8, 8),
        vx: randRange(-40, 40),
        vy: randRange(-40, 40),
        value: coinVal,
        magnetized: false,
      });
    }

    // 小概率掉落治愈浆果
    if (Math.random() < 0.05) {
      this.pickups.push({
        type: 'berry',
        x: e.x,
        y: e.y,
        vx: 0,
        vy: 0,
        value: 18,
        magnetized: false,
      });
    }
  }

  _spawnEdgeEnemy() {
    const p = this.player;
    const pool = this.stage?.enemyPool || this.biome.enemies;
    // 随时间逐步解锁池内更强敌人
    const unlockCount = Math.min(pool.length, 1 + Math.floor(this.time / 15));
    const typeId = pool[Math.floor(Math.random() * unlockCount)];
    const ang = Math.random() * Math.PI * 2;
    const minDist = Math.max(340, Math.hypot(this.viewWidth * 0.5, this.viewHeight * 0.5) + 38);
    const dist = randRange(minDist, minDist + 95);
    const x = clamp(p.x + Math.cos(ang) * dist, 60, WORLD_SIZE - 60);
    const y = clamp(p.y + Math.sin(ang) * dist, 60, WORLD_SIZE - 60);
    this._spawnEnemyAt(typeId, x, y);
  }

  _spawnEnemyAt(typeId, x, y) {
    const def = ENEMY_TYPES[typeId] || ENEMY_TYPES.slime;
    const timeScale = 1 + this.time * 0.008;
    const hpScale = this.stage?.enemyHpScale || this.biome.enemyHpScale;
    const spdScale = this.stage?.enemySpdScale || this.biome.enemySpdScale;
    const hp = Math.round(def.hp * hpScale * timeScale);
    this.enemies.push({
      uid: `e_${Math.random().toString(36).slice(2, 9)}`,
      typeId: def.id,
      x,
      y,
      radius: def.radius,
      hp,
      maxHp: hp,
      speed: def.speed * spdScale,
      damage: def.damage,
      exp: def.exp,
      coins: def.coins,
      color: def.color,
      belly: def.belly,
      ranged: Boolean(def.ranged),
      shootTimer: def.shootInterval ? randRange(1.2, def.shootInterval) : 0,
      shootInterval: def.shootInterval || 3,
      knockX: 0,
      knockY: 0,
      hitFlash: 0,
      squash: 0,
      slowTimer: 0,
      hopPhase: Math.random() * Math.PI * 2,
      dead: false,
    });
  }

  _spawnBoss(isEndless = false) {
    this.bossSpawned = true;
    const def = isEndless
      ? BIOMES[(Math.max(1, this.endlessBossWave) - 1) % BIOMES.length].boss
      : this.biome.boss;
    const waveScale = isEndless ? 1 + (Math.max(1, this.endlessBossWave) - 1) * 0.45 : this.stage?.bossHpScale || 1.0;
    const bossHp = Math.round(def.hp * waveScale);
    const ang = Math.random() * Math.PI * 2;
    const x = clamp(this.player.x + Math.cos(ang) * 330, 140, WORLD_SIZE - 140);
    const y = clamp(this.player.y + Math.sin(ang) * 330, 140, WORLD_SIZE - 140);
    this.boss = {
      uid: `boss_${def.id}_${this.endlessBossWave}`,
      isBoss: true,
      id: def.id,
      name: def.name,
      title: def.title,
      relicId: def.relicId,
      rewardCoins: def.rewardCoins,
      rewardShards: def.rewardShards,
      x,
      y,
      radius: def.radius,
      hp: bossHp,
      maxHp: bossHp,
      speed: def.speed,
      damage: isEndless ? Math.round(18 + this.endlessBossWave * 3) : 20,
      color: def.color,
      accent: def.accent,
      knockX: 0,
      knockY: 0,
      hitFlash: 0,
      squash: 0,
      slowTimer: 0,
      hopPhase: 0,
      dead: false,
      aiState: 'chase', // chase | telegraph_charge | charge | burst
      aiTimer: 3.4,
      chargeDirX: 1,
      chargeDirY: 0,
    };
    soundEngine.playBossWarn();
    this._triggerShake(0.28, 7);
    this.showToast(
      isEndless
        ? `⚠️ 无尽第 ${this.endlessBossWave} 波领主「${def.name}」降临！击败可获稀有遗物！`
        : `⚠️ 森林领主「${def.name}」苏醒！击败它即可 1.5 倍满载凯旋！`,
      4.2
    );
  }

  _updateEnemies(dt) {
    const p = this.player;
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.dead || e.hp <= 0) {
        this.enemies.splice(i, 1);
        continue;
      }

      e.hopPhase += dt * 7;
      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt);
      if (e.squash > 0) e.squash = Math.max(0, e.squash - dt * 1.6);
      if (e.slowTimer > 0) e.slowTimer = Math.max(0, e.slowTimer - dt);

      const dx = p.x - e.x;
      const dy = p.y - e.y;
      const d = Math.hypot(dx, dy) || 1;
      const slowFactor = e.slowTimer > 0 ? 0.48 : 1.0;

      // 远程怪在 210px 处停步射击
      if (e.ranged && d < 225) {
        e.shootTimer -= dt;
        if (e.shootTimer <= 0) {
          e.shootTimer = e.shootInterval;
          this.enemyBullets.push({
            x: e.x,
            y: e.y,
            vx: (dx / d) * 185,
            vy: (dy / d) * 185,
            radius: 7,
            damage: e.damage,
            color: e.belly,
            life: 2.6,
          });
        }
      } else {
        e.x += (dx / d) * e.speed * slowFactor * dt;
        e.y += (dy / d) * e.speed * slowFactor * dt;
      }

      e.x += e.knockX * dt;
      e.y += e.knockY * dt;
      e.knockX *= Math.exp(-9 * dt);
      e.knockY *= Math.exp(-9 * dt);

      // 简易群聚分离，让怪群看起来蓬松有层次
      for (let j = i - 1; j >= Math.max(0, i - 10); j--) {
        const o = this.enemies[j];
        const sdx = e.x - o.x;
        const sdy = e.y - o.y;
        const minD = e.radius + o.radius - 2;
        const sd2 = sdx * sdx + sdy * sdy;
        if (sd2 < minD * minD && sd2 > 0.01) {
          const sd = Math.sqrt(sd2);
          const push = (minD - sd) * 0.4;
          e.x += (sdx / sd) * push;
          e.y += (sdy / sd) * push;
          o.x -= (sdx / sd) * push;
          o.y -= (sdy / sd) * push;
        }
      }

      e.x = clamp(e.x, 40, WORLD_SIZE - 40);
      e.y = clamp(e.y, 40, WORLD_SIZE - 40);

      // 碰触玩家造成伤害
      const hitD = p.radius + e.radius - 3;
      if (distSq(p.x, p.y, e.x, e.y) <= hitD * hitD) {
        this._hurtPlayer(e.damage, e.x, e.y);
      }
    }
  }

  _updateBoss(dt) {
    const b = this.boss;
    if (!b || b.dead || b.hp <= 0) return;

    const p = this.player;
    b.hopPhase += dt * 4.5;
    if (b.hitFlash > 0) b.hitFlash = Math.max(0, b.hitFlash - dt);
    if (b.squash > 0) b.squash = Math.max(0, b.squash - dt * 1.4);
    if (b.slowTimer > 0) b.slowTimer = Math.max(0, b.slowTimer - dt);

    const dx = p.x - b.x;
    const dy = p.y - b.y;
    const d = Math.hypot(dx, dy) || 1;
    const slowFactor = b.slowTimer > 0 ? 0.68 : 1.0;

    b.aiTimer -= dt;
    if (b.aiState === 'chase') {
      b.x += (dx / d) * b.speed * slowFactor * dt;
      b.y += (dy / d) * b.speed * slowFactor * dt;
      if (b.aiTimer <= 0) {
        if (Math.random() < 0.55) {
          b.aiState = 'telegraph_charge';
          b.aiTimer = 0.85;
          b.chargeDirX = dx / d;
          b.chargeDirY = dy / d;
        } else {
          // 绽放可躲避的环形迷雾弹幕
          const orbs = 10;
          for (let i = 0; i < orbs; i++) {
            const ang = (i / orbs) * Math.PI * 2 + this.time;
            this.enemyBullets.push({
              x: b.x,
              y: b.y,
              vx: Math.cos(ang) * 165,
              vy: Math.sin(ang) * 165,
              radius: 8,
              damage: 15,
              color: b.accent,
              life: 3.1,
            });
          }
          this.fxRings.push({
            x: b.x,
            y: b.y,
            r: 20,
            maxR: 130,
            color: b.accent,
            alpha: 0.75,
            life: 0.4,
            maxLife: 0.4,
          });
          b.aiTimer = 3.2;
        }
      }
    } else if (b.aiState === 'telegraph_charge') {
      if (b.aiTimer <= 0) {
        b.aiState = 'charge';
        b.aiTimer = 0.55;
        soundEngine.playDash();
      }
    } else if (b.aiState === 'charge') {
      b.x += b.chargeDirX * b.speed * 3.8 * dt;
      b.y += b.chargeDirY * b.speed * 3.8 * dt;
      if (b.aiTimer <= 0) {
        b.aiState = 'chase';
        b.aiTimer = 3.0;
      }
    }

    b.x = clamp(b.x + b.knockX * dt, 70, WORLD_SIZE - 70);
    b.y = clamp(b.y + b.knockY * dt, 70, WORLD_SIZE - 70);
    b.knockX *= Math.exp(-10 * dt);
    b.knockY *= Math.exp(-10 * dt);

    const hitD = p.radius + b.radius - 6;
    if (distSq(p.x, p.y, b.x, b.y) <= hitD * hitD) {
      this._hurtPlayer(b.damage, b.x, b.y);
    }
  }

  _updateEnemyBullets(dt) {
    const p = this.player;
    for (let i = this.enemyBullets.length - 1; i >= 0; i--) {
      const eb = this.enemyBullets[i];
      eb.life -= dt;
      eb.x += eb.vx * dt;
      eb.y += eb.vy * dt;
      if (eb.life <= 0) {
        this.enemyBullets.splice(i, 1);
        continue;
      }
      const hitR = p.radius + eb.radius - 2;
      if (distSq(p.x, p.y, eb.x, eb.y) <= hitR * hitR) {
        this.enemyBullets.splice(i, 1);
        this._hurtPlayer(eb.damage, eb.x, eb.y);
      }
    }
  }

  _hurtPlayer(damage, srcX, srcY) {
    const p = this.player;
    if (p.invuln > 0) return;

    // 优先消耗微光护符护盾
    if (p.shield > 0) {
      p.shield -= 1;
      p.invuln = 0.9;
      this.fxRings.push({
        x: p.x,
        y: p.y,
        r: 14,
        maxR: 85,
        color: '#88E5F2',
        alpha: 0.9,
        life: 0.35,
        maxLife: 0.35,
      });
      this._spawnText(p.x, p.y - 26, '护盾抵挡!', '#7EE2F0', true);
      soundEngine.playFrost();
      return;
    }

    p.hp = Math.max(0, p.hp - damage);
    p.invuln = 0.72;
    p.hurtFlash = 0.25;
    this._triggerShake(0.18, 6);
    soundEngine.playHurt();
    sdk233.vibrateShort('heavy');
    this._spawnText(p.x, p.y - 24, `-${damage}`, '#FF6B6B', true);
    this._spawnBurst(p.x, p.y, '#FF8C7A', 10, 110);

    // 轻微后退避免粘连
    const dx = p.x - srcX;
    const dy = p.y - srcY;
    const d = Math.hypot(dx, dy) || 1;
    p.x = clamp(p.x + (dx / d) * 14, 48, WORLD_SIZE - 48);
    p.y = clamp(p.y + (dy / d) * 14, 48, WORLD_SIZE - 48);

    if (p.hp <= 0) {
      if (this.revivesUsed < 1) {
        this.state = 'downed';
        if (this.callbacks.onDowned) this.callbacks.onDowned(this._buildSummary('downed'));
      } else {
        this._finishRun('defeat');
      }
    }
  }

  _updatePickups(dt) {
    const p = this.player;
    const magLv = p.passives.magnet_wreath || 0;
    const pickupR = 94 * (1 + magLv * 0.36 + (this.metaBonuses?.magnet || 0));
    const pickupR2 = pickupR * pickupR;

    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const it = this.pickups[i];
      it.x += it.vx * dt;
      it.y += it.vy * dt;
      it.vx *= Math.exp(-7 * dt);
      it.vy *= Math.exp(-7 * dt);

      const d2 = distSq(p.x, p.y, it.x, it.y);
      if (d2 < pickupR2) {
        it.magnetized = true;
      }

      if (it.magnetized) {
        const d = Math.sqrt(d2) || 1;
        const pullSpeed = 420;
        it.x += ((p.x - it.x) / d) * pullSpeed * dt;
        it.y += ((p.y - it.y) / d) * pullSpeed * dt;
      }

      if (d2 < 24 * 24) {
        this.pickups.splice(i, 1);
        if (it.type === 'exp') {
          const expBonus =
            1 +
            (magLv >= 4 ? 0.35 : magLv >= 3 ? 0.22 : magLv >= 2 ? 0.12 : 0) +
            (this.metaBonuses?.expMult || 0);
          this._gainExp(Math.round(it.value * expBonus));
          soundEngine.playPickup(false);
        } else if (it.type === 'coin') {
          const cloverLv = p.passives.lucky_clover || 0;
          const greedMult =
            1 +
            (this.upgrades.greed || 0) * 0.12 +
            cloverLv * 0.14 +
            (this.metaBonuses?.coinMult || 0);
          const amount = Math.max(1, Math.round(it.value * greedMult));
          this.runCoins += amount;
          this.score += amount * 4;
          this._spawnText(p.x, p.y - 24, `+${amount}🪙`, '#F5BE49', false);
          soundEngine.playPickup(true);
        } else if (it.type === 'berry') {
          p.hp = Math.min(p.maxHp, p.hp + it.value);
          this._spawnText(p.x, p.y - 24, `+${it.value}❤`, '#63C476', true);
          soundEngine.playPickup(true);
        }
      }
    }
  }

  _gainExp(amount) {
    const p = this.player;
    p.exp += amount;
    while (p.exp >= p.nextExp) {
      p.exp -= p.nextExp;
      p.level += 1;
      p.nextExp = Math.round(36 + (p.level - 1) * 24 + Math.pow(p.level - 1, 1.35) * 8);
      this.pendingLevelUps += 1;
    }
    if (this.pendingLevelUps > 0 && this.state === 'playing') {
      this._openLevelUp();
    }
  }

  _openLevelUp() {
    const choices = this._rollSkillChoices();
    if (choices.length === 0) {
      // 全满级奖励星光币和回血
      this.pendingLevelUps = 0;
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + 30);
      this.runCoins += 25;
      this._spawnText(this.player.x, this.player.y - 30, '满级赐福 +25🪙', '#FFD046', true);
      return;
    }
    this.state = 'levelup';
    this.levelUpChoices = choices;
    soundEngine.playLevelUp();
    if (this.callbacks.onLevelUp) {
      this.callbacks.onLevelUp(choices, this.player);
    }
  }

  _rollSkillChoices() {
    const p = this.player;
    const candidates = [];
    for (const def of Object.values(SKILLS)) {
      const curLv = def.type === 'active' ? p.skills[def.id] || 0 : p.passives[def.id] || 0;
      if (curLv < def.maxLevel) {
        candidates.push({
          ...def,
          currentLevel: curLv,
          nextLevel: curLv + 1,
          isEvolution: def.type === 'active' && curLv + 1 === def.maxLevel,
          nextDesc: def.desc[curLv],
          // 优先给已有武器升满进化，同时保证流派多样性
          weight: curLv > 0 ? 1.55 : 1.0,
        });
      }
    }

    const picked = [];
    while (picked.length < 3 && candidates.length > 0) {
      const totalW = candidates.reduce((s, c) => s + c.weight, 0);
      let roll = Math.random() * totalW;
      let idx = 0;
      for (let i = 0; i < candidates.length; i++) {
        roll -= candidates[i].weight;
        if (roll <= 0) {
          idx = i;
          break;
        }
      }
      picked.push(candidates.splice(idx, 1)[0]);
    }
    return picked;
  }

  _updateFX(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= Math.exp(-5 * dt);
      pt.vy *= Math.exp(-5 * dt);
      if (pt.life <= 0) this.particles.splice(i, 1);
    }

    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.life -= dt;
      ft.y -= 36 * dt;
      if (ft.life <= 0) this.floatingTexts.splice(i, 1);
    }

    for (let i = this.fxRings.length - 1; i >= 0; i--) {
      const rg = this.fxRings[i];
      rg.life -= dt;
      if (rg.life <= 0) this.fxRings.splice(i, 1);
    }

    for (let i = this.lightningBolts.length - 1; i >= 0; i--) {
      this.lightningBolts[i].life -= dt;
      if (this.lightningBolts[i].life <= 0) this.lightningBolts.splice(i, 1);
    }

    for (let i = this.beams.length - 1; i >= 0; i--) {
      this.beams[i].life -= dt;
      if (this.beams[i].life <= 0) this.beams.splice(i, 1);
    }
  }

  _spawnBurst(x, y, color, count, speed) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = randRange(speed * 0.35, speed);
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        r: randRange(2.2, 5.2),
        color,
        life: randRange(0.24, 0.5),
        maxLife: 0.5,
      });
    }
  }

  _spawnText(x, y, text, color, big = false) {
    if (this.floatingTexts.length > 42) this.floatingTexts.shift();
    this.floatingTexts.push({
      x,
      y,
      text,
      color,
      big,
      life: big ? 0.85 : 0.62,
      maxLife: big ? 0.85 : 0.62,
    });
  }

  _triggerShake(duration, mag) {
    this.shakeTime = Math.max(this.shakeTime, duration);
    this.shakeMag = Math.max(this.shakeMag, mag);
  }

  _getMissionStatus() {
    const g = this.stage?.goal || { type: 'defeat_boss', bossTime: 48 };
    const code = this.stage?.code || '1-1';

    if (g.type === 'endless') {
      if (this.boss && !this.boss.dead) {
        return {
          text: `👑 无尽第 ${this.endlessBossWave} 波领主「${this.boss.name}」来袭！`,
          ready: true,
          phaseLabel: `👑 第${this.endlessBossWave}波`,
        };
      }
      if (this.portal) {
        const nextBossIn = Math.max(0, Math.ceil(this.endlessNextBossTime - this.time));
        return {
          text: `∞ 无尽试炼 · 击败 ${this.kills} 只 · 随时可进花阵撤离（下波领主 ${nextBossIn}s）`,
          ready: true,
          phaseLabel: '∞ 可撤离',
        };
      }
      const portalIn = Math.max(0, Math.ceil((g.extractInterval || 60) - this.time));
      return {
        text: `∞ 星穹无尽试炼 · 击败 ${this.kills} 只 · 归途花阵 ${portalIn}s 后开启`,
        ready: false,
        phaseLabel: `花阵 ${portalIn}s`,
      };
    }

    if (this.portal) {
      return {
        text: `🌸 目标达成！沿边缘箭头站进「归途花阵」即可通关`,
        ready: true,
        phaseLabel: '🌸 可通关',
      };
    }

    if (this.boss && !this.boss.dead) {
      return {
        text: `👑 击败领主「${this.boss.name}」通关第 ${code} 关！`,
        ready: true,
        phaseLabel: '👑 领主战',
      };
    }

    if (this.tutorialMovedDist < 55) {
      return {
        text: `🧭 移动躲怪（小狐狸会自动射击）· ${this.stage.goalText}`,
        ready: false,
        phaseLabel: `第 ${code} 关`,
      };
    }

    if (g.type === 'treasure_hunt') {
      const cCur = Math.min(this.chestsOpened, g.chests);
      const kCur = Math.min(this.kills, g.kills);
      return {
        text: `🎯 目标：开宝箱 ${cCur}/${g.chests} · 击败怪物 ${kCur}/${g.kills}`,
        ready: false,
        phaseLabel: `箱 ${cCur}/${g.chests}`,
      };
    }

    if (g.type === 'light_shrines') {
      const sCur = Math.min(this.shrinesLit, g.shrines);
      const killPart = g.kills ? ` · 击败 ${Math.min(this.kills, g.kills)}/${g.kills}` : '';
      return {
        text: `✨ 目标：点亮祭坛 ${sCur}/${g.shrines}${killPart}（沿青光箭头找祭坛）`,
        ready: false,
        phaseLabel: `坛 ${sCur}/${g.shrines}`,
      };
    }

    if (g.type === 'survive_horde') {
      const left = Math.max(0, Math.ceil((g.duration || 70) - this.time));
      const kCur = Math.min(this.kills, g.kills);
      return {
        text: `🍂 怪潮坚持 ${left}s · 击败 ${kCur}/${g.kills}`,
        ready: false,
        phaseLabel: `剩 ${left}s`,
      };
    }

    if (g.type === 'vault_extract') {
      const left = Math.max(0, Math.ceil((g.timeLimit || 95) - this.time));
      return {
        text: `💎 限时 ${left}s：开金箱 ${this.chestsOpened}/${g.chests} 后进花阵撤离`,
        ready: false,
        phaseLabel: `限时 ${left}s`,
      };
    }

    // defeat_boss
    const left = Math.max(0, Math.ceil((g.bossTime || 48) - this.time));
    return {
      text: `⚔️ 升级备战！领主将于 ${left}s 后降临`,
      ready: false,
      phaseLabel: `领主 ${left}s`,
    };
  }

  _buildSummary(outcome) {
    const relicBonus = this.runRelics.reduce((sum, id) => {
      const r = RELICS.find((x) => x.id === id);
      return sum + (r ? r.value : 0);
    }, 0);
    const keepRatio = outcome === 'victory' ? 1.5 : outcome === 'extracted' ? 1.1 : 0.35;
    const rawTotalCoins = Math.round((this.runCoins + relicBonus) * keepRatio);
    const earnedCoins = Math.max(15, rawTotalCoins);
    const keptRelics = outcome === 'defeat' ? [] : [...new Set(this.runRelics)];
    const isEndless = this.stage?.goal?.type === 'endless';
    const cleared = outcome === 'victory' || outcome === 'extracted';

    let stars = 0;
    if (cleared) {
      if (isEndless) {
        stars = this.time >= 180 ? 3 : this.time >= 120 ? 2 : 1;
      } else {
        stars = 1;
        const hpRatio = this.player.hp / Math.max(1, this.player.maxHp);
        if (this.revivesUsed === 0 && hpRatio >= 0.4) stars = 2;
        const extraChestWin = this.stage?.goal?.type === 'vault_extract' && this.chestsOpened >= (this.stage.goal.chests || 3) + 1;
        if (this.revivesUsed === 0 && (hpRatio >= 0.68 || extraChestWin)) stars = 3;
      }
    }

    return {
      outcome, // victory | extracted | defeat | downed
      cleared,
      isEndless,
      stars,
      stageId: this.stage.id,
      stageCode: this.stage.code,
      stageName: this.stage.name,
      chapterName: this.stage.chapterName,
      biomeId: this.biome.id,
      biomeName: this.biome.name,
      duration: Math.floor(this.time),
      kills: this.kills,
      chestsOpened: this.chestsOpened,
      shrinesLit: this.shrinesLit,
      level: this.player.level,
      score: Math.round(this.score + earnedCoins * 5 + stars * 120),
      runCoins: this.runCoins,
      relicBonus,
      keepRatio,
      earnedCoins,
      earnedShards: outcome === 'defeat' ? 0 : this.runShards + (cleared ? 1 : 0),
      keptRelics,
    };
  }

  _finishRun(outcome) {
    this.state = 'ended';
    if (outcome === 'extracted' || outcome === 'victory') {
      soundEngine.playExtractSuccess();
    }
    const summary = this._buildSummary(outcome);
    sdk233.trackEvent('run_end', {
      biome: this.biome.id,
      stage: this.stage.id,
      outcome,
      stars: summary.stars,
      duration: summary.duration,
      kills: summary.kills,
    });
    if (this.callbacks.onRunEnd) {
      this.callbacks.onRunEnd(summary);
    }
  }

  _notifyHud() {
    if (!this.callbacks.onHudUpdate || !this.player) return;
    const mission = this._getMissionStatus();
    const g = this.stage?.goal || {};
    const displayTime = g.type === 'vault_extract'
      ? Math.max(0, (g.timeLimit || 95) - this.time)
      : this.time;

    this.callbacks.onHudUpdate({
      hp: Math.ceil(this.player.hp),
      maxHp: this.player.maxHp,
      shield: this.player.shield,
      level: this.player.level,
      exp: this.player.exp,
      nextExp: this.player.nextExp,
      time: displayTime,
      elapsedTime: this.time,
      stageCode: this.stage.code,
      stageName: this.stage.name,
      phaseLabel: mission.phaseLabel,
      missionText: mission.text,
      missionReady: mission.ready,
      portalOpen: Boolean(this.portal),
      portalProgress: this.portal ? this.portal.progress : 0,
      kills: this.kills,
      coins: this.runCoins,
      relicCount: this.runRelics.length,
      dashCooldown: this.player.dashCooldown,
      dashMaxCooldown: this.player.dashMaxCooldown,
      aimMode: this.input.aimMode,
      skills: this.player.skills,
      boss: this.boss && !this.boss.dead
        ? { name: this.boss.name, hp: Math.max(0, Math.ceil(this.boss.hp)), maxHp: this.boss.maxHp }
        : null,
      toast: this.bannerToast,
    });
  }
}
