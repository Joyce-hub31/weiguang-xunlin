/**
 * 《微光巡林》主入口与界面交互控制器
 * 负责：存档管理、营地/林区/天赋/图鉴界面、战斗HUD刷新、单手摇杆与键鼠输入、233 SDK 接入联动
 */

import {
  BIOMES,
  CAMP_UPGRADES,
  DEFAULT_SAVE,
  RELICS,
  SKILLS,
} from './data/gameData.js';
import { sdk233 } from './platform/sdk233.js';
import { soundEngine } from './audio/soundEngine.js';
import { GameEngine } from './game/engine.js';
import { GameRenderer } from './game/renderer.js';

function loadSave() {
  const saved = sdk233.loadData('save', null);
  if (!saved) return structuredClone(DEFAULT_SAVE);
  return {
    ...DEFAULT_SAVE,
    ...saved,
    upgrades: { ...DEFAULT_SAVE.upgrades, ...(saved.upgrades || {}) },
    settings: { ...DEFAULT_SAVE.settings, ...(saved.settings || {}) },
    unlockedBiomes: Array.isArray(saved.unlockedBiomes) && saved.unlockedBiomes.length > 0
      ? saved.unlockedBiomes
      : ['meadow'],
    discoveredRelics: Array.isArray(saved.discoveredRelics) ? saved.discoveredRelics : [],
  };
}

let save = loadSave();
const persistSave = () => sdk233.saveData('save', save);

// DOM 引用
const stageEl = document.getElementById('game-stage');
const canvas = document.getElementById('game-canvas');
const hudLayer = document.getElementById('hud-layer');
const campScreen = document.getElementById('camp-screen');
const levelupModal = document.getElementById('levelup-modal');
const pauseModal = document.getElementById('pause-modal');
const downedModal = document.getElementById('downed-modal');
const resultModal = document.getElementById('result-modal');
const upgradesModal = document.getElementById('upgrades-modal');
const codexModal = document.getElementById('codex-modal');
const globalToastEl = document.getElementById('global-toast');

const hudExpFill = document.getElementById('hud-exp-fill');
const hudLevel = document.getElementById('hud-level');
const hudHpFill = document.getElementById('hud-hp-fill');
const hudHpText = document.getElementById('hud-hp-text');
const hudShield = document.getElementById('hud-shield');
const hudTimer = document.getElementById('hud-timer');
const hudPhase = document.getElementById('hud-phase');
const hudCoins = document.getElementById('hud-coins');
const hudRelics = document.getElementById('hud-relics');
const hudKills = document.getElementById('hud-kills');
const bossBarWrap = document.getElementById('boss-bar-wrap');
const bossNameEl = document.getElementById('boss-name');
const bossHpTextEl = document.getElementById('boss-hp-text');
const bossHpFillEl = document.getElementById('boss-hp-fill');
const hudToast = document.getElementById('hud-toast');
const hudSkills = document.getElementById('hud-skills');
const dashBtn = document.getElementById('btn-dash');
const dashCdText = document.getElementById('dash-cd-text');
const switchModeBtn = document.getElementById('btn-switch-mode');
const editionPillEl = document.getElementById('edition-pill');
const controlHintTagEl = document.getElementById('control-hint-tag');
const toggleAimBtn = document.getElementById('btn-toggle-aim');

let layoutMode = 'mobile';

function resolveInitialMode() {
  try {
    const params = new URLSearchParams(window.location.search);
    const q = params.get('mode');
    if (q === 'pc' || q === 'mobile') return q;
  } catch {
    // 忽略特殊协议 URL 解析异常
  }
  const attr = document.body.dataset.defaultMode;
  if (attr === 'pc' || attr === 'mobile') return attr;
  const isTouchPhone = window.matchMedia?.('(pointer: coarse)').matches && window.innerWidth < 820;
  return window.innerWidth >= 820 && !isTouchPhone ? 'pc' : 'mobile';
}

let toastTimeout = null;
function showGlobalToast(msg) {
  globalToastEl.textContent = msg;
  globalToastEl.classList.remove('hidden');
  if (toastTimeout) window.clearTimeout(toastTimeout);
  toastTimeout = window.setTimeout(() => {
    globalToastEl.classList.add('hidden');
  }, 2400);
}

let lastResultSummary = null;
let doubledResultUsed = false;

const renderer = new GameRenderer(canvas);

const engine = new GameEngine({
  onHudUpdate: renderHud,
  onLevelUp: openLevelUpModal,
  onLevelUpClose: () => levelupModal.classList.add('hidden'),
  onDowned: openDownedModal,
  onRunEnd: handleRunEnd,
});

// 初始化营地背景预览世界
function initCampPreview() {
  const biome = BIOMES.find((b) => b.id === save.selectedBiome) || BIOMES[0];
  engine.biome = biome;
  engine.state = 'idle';
  engine._generateWorld();
  engine.player = {
    x: 900,
    y: 900,
    facingX: 1,
    facingY: 0,
    shield: save.upgrades.shield || 0,
    invuln: 0,
    hurtFlash: 0,
    dashActive: 0,
    walkCycle: 0,
    skills: { lumina_bolt: 1, petal_orbit: 1 },
    passives: {},
  };
  engine.camera.x = 900;
  engine.camera.y = 900;
}

function formatTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function renderHud(data) {
  const expPct = Math.min(100, (data.exp / Math.max(1, data.nextExp)) * 100);
  hudExpFill.style.width = `${expPct}%`;
  hudLevel.textContent = `Lv.${data.level}`;

  const hpPct = Math.max(0, Math.min(100, (data.hp / Math.max(1, data.maxHp)) * 100));
  hudHpFill.style.width = `${hpPct}%`;
  hudHpText.textContent = `${data.hp} / ${data.maxHp}`;

  if (data.shield > 0) {
    hudShield.textContent = `🛡️ ${data.shield}`;
    hudShield.classList.remove('hidden');
  } else {
    hudShield.classList.add('hidden');
  }

  hudTimer.textContent = formatTime(data.time);
  if (data.boss) {
    hudPhase.textContent = '👑 领主战';
  } else if (data.portalOpen) {
    hudPhase.textContent = '🌸 可撤离';
  } else {
    const left = Math.max(0, Math.ceil(data.extractStartTime - data.time));
    hudPhase.textContent = `花阵 ${left}s`;
  }

  hudCoins.textContent = data.coins;
  hudRelics.textContent = data.relicCount;
  hudKills.textContent = data.kills;

  if (data.boss) {
    bossBarWrap.classList.remove('hidden');
    bossNameEl.textContent = `👑 ${data.boss.name}`;
    bossHpTextEl.textContent = `${data.boss.hp} / ${data.boss.maxHp}`;
    bossHpFillEl.style.width = `${(data.boss.hp / Math.max(1, data.boss.maxHp)) * 100}%`;
  } else {
    bossBarWrap.classList.add('hidden');
  }

  if (data.toast) {
    hudToast.textContent = data.toast.text;
    hudToast.classList.remove('hidden');
  } else {
    hudToast.classList.add('hidden');
  }

  // 技能角标栏
  const skillKeys = Object.keys(data.skills);
  const sig = skillKeys.map((k) => `${k}:${data.skills[k]}`).join('|');
  if (hudSkills.dataset.sig !== sig) {
    hudSkills.dataset.sig = sig;
    hudSkills.innerHTML = skillKeys
      .map((id) => {
        const def = SKILLS[id];
        const lv = data.skills[id];
        const ev = lv >= def.maxLevel;
        return `<span class="skill-pip ${ev ? 'evolved' : ''}" title="${ev ? def.evolvedName : def.name}">${def.icon}${ev ? '★' : lv}</span>`;
      })
      .join('');
  }

  // 瞄准模式按钮状态（电脑版）
  if (toggleAimBtn) {
    const isMouseAim = data.aimMode === 'mouse';
    toggleAimBtn.classList.toggle('active', isMouseAim);
    toggleAimBtn.textContent = isMouseAim ? '🖱️ 鼠标瞄准' : '🎯 自动瞄准';
    canvas.classList.toggle('mouse-aim', layoutMode === 'pc' && isMouseAim && engine.state === 'playing');
  }

  // 冲刺冷却表现
  if (data.dashCooldown > 0.05) {
    dashBtn.classList.add('cooling');
    dashBtn.disabled = true;
    dashCdText.classList.remove('hidden');
    dashCdText.textContent = data.dashCooldown.toFixed(1);
  } else {
    dashBtn.classList.remove('cooling');
    dashBtn.disabled = false;
    dashCdText.classList.add('hidden');
  }
}

function openLevelUpModal(choices) {
  const container = document.getElementById('skill-choices');
  container.innerHTML = '';
  choices.forEach((item, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `skill-card ${item.isEvolution ? 'evolution' : ''}`;
    const title = item.isEvolution ? `★ ${item.evolvedName}` : item.name;
    const lvLabel = item.isEvolution
      ? '超武蜕变'
      : item.currentLevel === 0
      ? '新习得'
      : `Lv.${item.currentLevel} → ${item.nextLevel}`;

    btn.innerHTML = `
      <span class="skill-hotkey">${idx + 1}</span>
      <div class="skill-ico-box" style="background:${item.color}28">${item.icon}</div>
      <div class="skill-body">
        <div class="skill-title-row">
          <span class="skill-name">${title}</span>
          <span class="skill-lv-tag">${lvLabel}</span>
        </div>
        <div class="skill-desc">${item.nextDesc}</div>
      </div>
    `;
    btn.addEventListener('click', () => {
      engine.selectSkill(item.id);
    });
    container.appendChild(btn);
  });
  canvas.classList.remove('mouse-aim');
  levelupModal.classList.remove('hidden');
}

function openDownedModal(summary) {
  const desc = document.getElementById('downed-desc');
  desc.textContent = `当前行囊含 ${summary.runCoins} 星光币与 ${engine.runRelics.length} 件林间遗物，重燃提灯即可全数保留！`;
  downedModal.classList.remove('hidden');
}

function handleRunEnd(summary) {
  lastResultSummary = summary;
  doubledResultUsed = false;

  // 写入永久存档
  save.coins += summary.earnedCoins;
  save.shards += summary.earnedShards;
  save.totalRuns += 1;
  save.totalKills += summary.kills;
  if (summary.score > save.bestScore) save.bestScore = summary.score;
  if (summary.outcome === 'extracted' || summary.outcome === 'victory') {
    save.totalExtractions += 1;
  }

  const newlyDiscovered = [];
  for (const relicId of summary.keptRelics) {
    if (!save.discoveredRelics.includes(relicId)) {
      save.discoveredRelics.push(relicId);
      newlyDiscovered.push(relicId);
    }
  }

  // 击败 Boss 自动解锁下一片林区
  if (summary.outcome === 'victory') {
    const idx = BIOMES.findIndex((b) => b.id === summary.biomeId);
    const nextBiome = BIOMES[idx + 1];
    if (nextBiome && !save.unlockedBiomes.includes(nextBiome.id)) {
      save.unlockedBiomes.push(nextBiome.id);
      showGlobalToast(`🎉 新林区「${nextBiome.name}」已免费解锁！`);
    }
  }

  persistSave();
  renderResultModal(summary, newlyDiscovered);
  sdk233.showInterstitialAd('run_end');
}

function renderResultModal(summary, newlyDiscovered) {
  const badge = document.getElementById('result-badge');
  const title = document.getElementById('result-title');
  const subtitle = document.getElementById('result-subtitle');
  const grid = document.getElementById('result-grid');
  const relicsBox = document.getElementById('result-relics');
  const doubleBtn = document.getElementById('btn-double-loot');

  if (summary.outcome === 'victory') {
    badge.textContent = '🏆 完美凯旋 · 1.5x';
    title.textContent = `守护了${summary.biomeName}！`;
    subtitle.textContent = '击败森林领主，全部星光币与遗物获得 1.5 倍凯旋奖励！';
  } else if (summary.outcome === 'extracted') {
    badge.textContent = '🌸 安全撤离 · 1.0x';
    title.textContent = '见好就收，满载归营！';
    subtitle.textContent = '成功踏入归途花阵，行囊里的珍宝 100% 安全带回。';
  } else {
    badge.textContent = '🍂 迷雾撤退 · 0.35x';
    title.textContent = '提灯暂歇，下次更强';
    subtitle.textContent = '已带回 35% 星光币，强化营地天赋或趁早撤离！';
  }

  grid.innerHTML = `
    <div class="result-stat">
      <div class="result-stat-label">本局收获星光币</div>
      <div class="result-stat-val" id="res-coins-val">+${summary.earnedCoins} 🪙</div>
    </div>
    <div class="result-stat">
      <div class="result-stat-label">巡林时长 / 等级</div>
      <div class="result-stat-val">${formatTime(summary.duration)} · Lv.${summary.level}</div>
    </div>
    <div class="result-stat">
      <div class="result-stat-label">净化暗雾怪</div>
      <div class="result-stat-val">${summary.kills} 只</div>
    </div>
    <div class="result-stat">
      <div class="result-stat-label">本局评分</div>
      <div class="result-stat-val">${summary.score}</div>
    </div>
  `;

  if (summary.keptRelics.length > 0) {
    const names = summary.keptRelics
      .map((id) => {
        const r = RELICS.find((x) => x.id === id);
        if (!r) return '';
        const isNew = newlyDiscovered.includes(id) ? '（新图鉴!）' : '';
        return `${r.icon}${r.name}${isNew}`;
      })
      .join(' · ');
    relicsBox.textContent = `🎒 带回遗物：${names}`;
    relicsBox.classList.remove('hidden');
  } else {
    relicsBox.classList.add('hidden');
  }

  doubleBtn.disabled = false;
  doubleBtn.textContent = `✨ 双倍结算再领 +${summary.earnedCoins} 🪙（233激励）`;

  downedModal.classList.add('hidden');
  pauseModal.classList.add('hidden');
  levelupModal.classList.add('hidden');
  resultModal.classList.remove('hidden');
}

// ================= 营地界面渲染 =================

function renderCamp() {
  document.getElementById('camp-coins').textContent = save.coins;
  document.getElementById('camp-shards').textContent = save.shards;
  document.getElementById('camp-stats-line').textContent =
    `最高得分 ${save.bestScore} · 成功撤离 ${save.totalExtractions} 次 · 遗物 ${save.discoveredRelics.length}/${RELICS.length}`;

  const bgmBtn = document.getElementById('btn-toggle-bgm');
  const sfxBtn = document.getElementById('btn-toggle-sfx');
  bgmBtn.classList.toggle('off', !save.settings.bgm);
  sfxBtn.classList.toggle('off', !save.settings.sfx);

  const biomeList = document.getElementById('biome-list');
  biomeList.innerHTML = '';
  for (const b of BIOMES) {
    const unlocked = save.unlockedBiomes.includes(b.id);
    const selected = save.selectedBiome === b.id;
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `biome-card ${selected ? 'selected' : ''} ${!unlocked ? 'locked' : ''}`;
    card.innerHTML = `
      <div class="biome-swatch" style="background:linear-gradient(135deg, ${b.palette.groundA} 0%, ${b.palette.treeMid} 100%)"></div>
      <div class="biome-meta">
        <div class="biome-name">
          <span>${b.name}</span>
          <span class="biome-mult">收益 ${b.lootMultiplier}x</span>
        </div>
        <div class="biome-sub">${b.subtitle}</div>
      </div>
      <span class="biome-badge">${unlocked ? (selected ? '已选' : '选择') : `🔒 ${b.unlockCost}🪙`}</span>
    `;
    card.addEventListener('click', () => {
      soundEngine.init();
      soundEngine.playClick();
      if (unlocked) {
        save.selectedBiome = b.id;
        persistSave();
        initCampPreview();
        renderCamp();
      } else if (save.coins >= b.unlockCost) {
        save.coins -= b.unlockCost;
        save.unlockedBiomes.push(b.id);
        save.selectedBiome = b.id;
        persistSave();
        soundEngine.playChest();
        showGlobalToast(`🎉 已解锁「${b.name}」！`);
        initCampPreview();
        renderCamp();
      } else {
        showGlobalToast(`还差 ${b.unlockCost - save.coins} 星光币，或击败上一林区领主免费解锁！`);
      }
    });
    biomeList.appendChild(card);
  }
}

function renderUpgradesSheet() {
  document.getElementById('sheet-coins').textContent = save.coins;
  const list = document.getElementById('upgrades-list');
  list.innerHTML = '';

  for (const up of CAMP_UPGRADES) {
    const lv = save.upgrades[up.id] || 0;
    const isMax = lv >= up.maxLevel;
    const cost = up.baseCost + lv * up.costStep;
    const row = document.createElement('div');
    row.className = 'upgrade-item';
    row.innerHTML = `
      <div class="upgrade-ico">${up.icon}</div>
      <div class="upgrade-info">
        <div class="upgrade-name">${up.name} <small>Lv.${lv}/${up.maxLevel}</small></div>
        <div class="upgrade-bonus">${up.bonusText(isMax ? lv : lv + 1)}</div>
      </div>
      <button type="button" class="upgrade-buy-btn" ${isMax || save.coins < cost ? 'disabled' : ''}>
        ${isMax ? '已满级' : `🪙 ${cost}`}
      </button>
    `;
    const buyBtn = row.querySelector('button');
    buyBtn.addEventListener('click', () => {
      if (isMax || save.coins < cost) return;
      save.coins -= cost;
      save.upgrades[up.id] = lv + 1;
      persistSave();
      soundEngine.playLevelUp();
      renderUpgradesSheet();
      renderCamp();
      showGlobalToast(`✨ 「${up.name}」已提升至 Lv.${lv + 1}！`);
    });
    list.appendChild(row);
  }
}

function renderCodexSheet() {
  document.getElementById('codex-progress').textContent =
    `已收集 ${save.discoveredRelics.length} / ${RELICS.length} 件林间珍宝`;
  const list = document.getElementById('codex-list');
  list.innerHTML = '';
  for (const r of RELICS) {
    const found = save.discoveredRelics.includes(r.id);
    const row = document.createElement('div');
    row.className = `codex-item ${found ? '' : 'unknown'}`;
    row.innerHTML = `
      <div class="codex-ico">${found ? r.icon : '❓'}</div>
      <div class="codex-info">
        <div class="codex-name">${found ? `${r.name} · ${r.rarity}` : '未知林间遗物'}</div>
        <div class="codex-desc">${found ? `${r.desc}（估值 ${r.value}🪙）` : '开启星露宝箱或击败林区领主后安全撤离即可收录。'}</div>
      </div>
    `;
    list.appendChild(row);
  }
}

// ================= 按钮事件绑定 =================

function startNewRun() {
  soundEngine.init();
  soundEngine.setSettings(save.settings);
  soundEngine.startBgm();
  soundEngine.playClick();

  campScreen.classList.add('hidden');
  resultModal.classList.add('hidden');
  pauseModal.classList.add('hidden');
  downedModal.classList.add('hidden');
  levelupModal.classList.add('hidden');
  hudLayer.classList.remove('hidden');

  engine.startRun(save.selectedBiome, save.upgrades);
}

function returnToCamp() {
  soundEngine.playClick();
  resultModal.classList.add('hidden');
  pauseModal.classList.add('hidden');
  downedModal.classList.add('hidden');
  levelupModal.classList.add('hidden');
  hudLayer.classList.add('hidden');
  campScreen.classList.remove('hidden');
  initCampPreview();
  renderCamp();
}

document.getElementById('btn-start-run').addEventListener('click', startNewRun);
document.getElementById('btn-result-again').addEventListener('click', startNewRun);
document.getElementById('btn-result-camp').addEventListener('click', returnToCamp);

document.getElementById('btn-pause').addEventListener('click', () => {
  if (engine.state !== 'playing') return;
  soundEngine.playClick();
  engine.setPaused(true);
  pauseModal.classList.remove('hidden');
});

document.getElementById('btn-resume').addEventListener('click', () => {
  soundEngine.playClick();
  pauseModal.classList.add('hidden');
  engine.setPaused(false);
});

document.getElementById('btn-quit-to-camp').addEventListener('click', () => {
  soundEngine.playClick();
  pauseModal.classList.add('hidden');
  engine.giveUpRun();
});

dashBtn.addEventListener('pointerdown', (e) => {
  e.stopPropagation();
  engine.triggerDash();
});

document.getElementById('btn-reroll-skills').addEventListener('click', async () => {
  const btn = document.getElementById('btn-reroll-skills');
  btn.disabled = true;
  btn.textContent = '⏳ 正在领取林间风信...';
  const res = await sdk233.showRewardedAd('reroll_skill');
  btn.disabled = false;
  btn.textContent = '🎲 刷新祝福（233激励点位）';
  if (res.rewarded) {
    soundEngine.playPickup(true);
    engine.rerollLevelUpChoices();
    showGlobalToast('✨ 已为你重新召唤 3 项林间祝福！');
  }
});

document.getElementById('btn-revive').addEventListener('click', async () => {
  const btn = document.getElementById('btn-revive');
  btn.disabled = true;
  btn.textContent = '⏳ 重燃提灯中...';
  const res = await sdk233.showRewardedAd('revive');
  btn.disabled = false;
  btn.textContent = '✨ 重燃提灯满血复活（233激励）';
  if (res.rewarded) {
    downedModal.classList.add('hidden');
    engine.revivePlayer();
  }
});

document.getElementById('btn-give-up').addEventListener('click', () => {
  downedModal.classList.add('hidden');
  engine.giveUpRun();
});

document.getElementById('btn-double-loot').addEventListener('click', async () => {
  if (!lastResultSummary || doubledResultUsed) return;
  const btn = document.getElementById('btn-double-loot');
  btn.disabled = true;
  btn.textContent = '⏳ 正在领取双倍奖励...';
  const res = await sdk233.showRewardedAd('double_loot');
  if (res.rewarded) {
    doubledResultUsed = true;
    save.coins += lastResultSummary.earnedCoins;
    persistSave();
    soundEngine.playChest();
    const valEl = document.getElementById('res-coins-val');
    if (valEl) valEl.textContent = `+${lastResultSummary.earnedCoins * 2} 🪙 (2x!)`;
    btn.textContent = '✅ 已领取双倍星光币！';
    showGlobalToast(`🎉 额外到账 +${lastResultSummary.earnedCoins} 星光币！`);
  } else {
    btn.disabled = false;
    btn.textContent = `✨ 双倍结算再领 +${lastResultSummary.earnedCoins} 🪙（233激励）`;
  }
});

document.getElementById('btn-open-upgrades').addEventListener('click', () => {
  soundEngine.init();
  soundEngine.playClick();
  renderUpgradesSheet();
  upgradesModal.classList.remove('hidden');
});

document.getElementById('btn-open-codex').addEventListener('click', () => {
  soundEngine.init();
  soundEngine.playClick();
  renderCodexSheet();
  codexModal.classList.remove('hidden');
});

document.getElementById('btn-camp-supply').addEventListener('click', async () => {
  soundEngine.init();
  const btn = document.getElementById('btn-camp-supply');
  btn.disabled = true;
  const res = await sdk233.showRewardedAd('camp_supply');
  btn.disabled = false;
  if (res.rewarded) {
    save.coins += 80;
    persistSave();
    soundEngine.playChest();
    renderCamp();
    showGlobalToast('🎁 营地微光补给已送达：+80 星光币！');
  }
});

document.querySelectorAll('.close-sheet').forEach((btn) => {
  btn.addEventListener('click', () => {
    soundEngine.playClick();
    const id = btn.dataset.close;
    document.getElementById(id)?.classList.add('hidden');
  });
});

document.getElementById('btn-toggle-bgm').addEventListener('click', () => {
  soundEngine.init();
  save.settings.bgm = !save.settings.bgm;
  soundEngine.setSettings(save.settings);
  if (save.settings.bgm) soundEngine.startBgm();
  persistSave();
  renderCamp();
});

document.getElementById('btn-toggle-sfx').addEventListener('click', () => {
  soundEngine.init();
  save.settings.sfx = !save.settings.sfx;
  soundEngine.setSettings(save.settings);
  if (save.settings.sfx) soundEngine.playClick();
  persistSave();
  renderCamp();
});

function applyLayoutMode(mode, notify = false) {
  layoutMode = mode === 'pc' ? 'pc' : 'mobile';
  document.body.dataset.mode = layoutMode;

  if (switchModeBtn) {
    switchModeBtn.textContent = layoutMode === 'pc' ? '📱 切手机版' : '💻 切电脑版';
  }
  if (editionPillEl) {
    editionPillEl.textContent =
      layoutMode === 'pc'
        ? '💻 电脑横屏版 · 宽屏键鼠'
        : '📱 手机竖屏版 · 单手摇杆';
  }
  if (controlHintTagEl) {
    controlHintTagEl.textContent =
      layoutMode === 'pc' ? 'WASD 移动 · Tab 切鼠瞄' : '单手拖拽 / 触控摇杆';
  }
  if (layoutMode === 'mobile' && engine.input.aimMode === 'mouse') {
    engine.input.aimMode = 'auto';
  }
  window.requestAnimationFrame(handleResize);
  if (notify) {
    showGlobalToast(
      layoutMode === 'pc'
        ? '💻 已切换为「电脑横屏版」宽视野模式'
        : '📱 已切换为「手机竖屏版」单手模式'
    );
  }
}

switchModeBtn?.addEventListener('click', () => {
  soundEngine.init();
  soundEngine.playClick();
  applyLayoutMode(layoutMode === 'pc' ? 'mobile' : 'pc', true);
});

toggleAimBtn?.addEventListener('click', () => {
  soundEngine.init();
  soundEngine.playClick();
  engine.toggleAimMode();
});

// ================= 单手触控摇杆 + 电脑键鼠精准瞄准 =================

let activePointerId = null;

canvas.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  if (engine.state === 'playing' && layoutMode === 'pc') {
    engine.triggerDash();
  }
});

canvas.addEventListener('pointerdown', (e) => {
  if (engine.state !== 'playing') return;
  soundEngine.init();
  const rect = canvas.getBoundingClientRect();
  const px = e.clientX - rect.left;
  const py = e.clientY - rect.top;

  if (e.pointerType === 'mouse') {
    engine.input.mouseActive = true;
    engine.input.mouseScreenX = px;
    engine.input.mouseScreenY = py;
    // 右键冲刺
    if (e.button === 2) {
      engine.triggerDash();
      return;
    }
    // 电脑版处于鼠标精准瞄准时，左键不弹出触屏摇杆，保持桌面射击手感
    if (layoutMode === 'pc' && engine.input.aimMode === 'mouse') {
      return;
    }
  }

  activePointerId = e.pointerId;
  canvas.setPointerCapture?.(e.pointerId);
  engine.input.joyActive = true;
  engine.input.joyOriginX = px;
  engine.input.joyOriginY = py;
  engine.input.joyCurX = px;
  engine.input.joyCurY = py;
  engine.input.moveX = 0;
  engine.input.moveY = 0;
});

canvas.addEventListener('pointermove', (e) => {
  const rect = canvas.getBoundingClientRect();
  const cx = e.clientX - rect.left;
  const cy = e.clientY - rect.top;

  if (e.pointerType === 'mouse') {
    engine.input.mouseActive = true;
    engine.input.mouseScreenX = cx;
    engine.input.mouseScreenY = cy;
  }

  if (!engine.input.joyActive || e.pointerId !== activePointerId) return;
  const dx = cx - engine.input.joyOriginX;
  const dy = cy - engine.input.joyOriginY;
  const maxR = 46;
  const dist = Math.hypot(dx, dy);
  if (dist > 4) {
    const clamped = Math.min(dist, maxR);
    engine.input.joyCurX = engine.input.joyOriginX + (dx / dist) * clamped;
    engine.input.joyCurY = engine.input.joyOriginY + (dy / dist) * clamped;
    engine.input.moveX = (dx / dist) * (clamped / maxR);
    engine.input.moveY = (dy / dist) * (clamped / maxR);
  } else {
    engine.input.joyCurX = engine.input.joyOriginX;
    engine.input.joyCurY = engine.input.joyOriginY;
    engine.input.moveX = 0;
    engine.input.moveY = 0;
  }
});

canvas.addEventListener('pointerleave', (e) => {
  if (e.pointerType === 'mouse') {
    engine.input.mouseActive = false;
  }
});

function releaseJoystick(e) {
  if (activePointerId !== null && e.pointerId !== activePointerId) return;
  activePointerId = null;
  engine.input.joyActive = false;
  engine.input.moveX = 0;
  engine.input.moveY = 0;
}

canvas.addEventListener('pointerup', releaseJoystick);
canvas.addEventListener('pointercancel', releaseJoystick);

window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(e.code)) {
    if (engine.state === 'playing' || engine.state === 'levelup') e.preventDefault();
  }
  engine.input.keys.add(e.code);

  // 升级三选一快捷按键（电脑版：1 / 2 / 3 选卡，R 刷新）
  if (engine.state === 'levelup') {
    if (e.code === 'Digit1' && engine.levelUpChoices[0]) {
      engine.selectSkill(engine.levelUpChoices[0].id);
      return;
    }
    if (e.code === 'Digit2' && engine.levelUpChoices[1]) {
      engine.selectSkill(engine.levelUpChoices[1].id);
      return;
    }
    if (e.code === 'Digit3' && engine.levelUpChoices[2]) {
      engine.selectSkill(engine.levelUpChoices[2].id);
      return;
    }
    if (e.code === 'KeyR') {
      document.getElementById('btn-reroll-skills')?.click();
      return;
    }
  }

  if ((e.code === 'Space' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') && engine.state === 'playing') {
    engine.triggerDash();
  }
  if (e.code === 'Tab' && engine.state === 'playing' && layoutMode === 'pc') {
    engine.toggleAimMode();
  }
  if (e.code === 'Escape' || (e.code === 'KeyP' && (engine.state === 'playing' || engine.state === 'paused'))) {
    if (engine.state === 'playing') {
      engine.setPaused(true);
      pauseModal.classList.remove('hidden');
    } else if (engine.state === 'paused') {
      pauseModal.classList.add('hidden');
      engine.setPaused(false);
    }
  }
});

window.addEventListener('keyup', (e) => {
  engine.input.keys.delete(e.code);
});

// ================= 233 前后台生命周期自动静音与暂停 =================

sdk233.onHide(() => {
  soundEngine.onAppHide();
  if (engine.state === 'playing') {
    engine.setPaused(true);
    pauseModal.classList.remove('hidden');
  }
});

sdk233.onShow(() => {
  soundEngine.onAppShow();
});

// ================= 自适应画布与主循环 =================

function handleResize() {
  const rect = stageEl.getBoundingClientRect();
  renderer.resize(rect.width, rect.height);
  engine.setViewport(rect.width, rect.height);
}

window.addEventListener('resize', handleResize);
if (typeof ResizeObserver !== 'undefined') {
  new ResizeObserver(handleResize).observe(stageEl);
}

soundEngine.setSettings(save.settings);
applyLayoutMode(resolveInitialMode(), false);
handleResize();
initCampPreview();
renderCamp();

let lastTs = performance.now();
function loop(ts) {
  const dt = Math.min(0.05, (ts - lastTs) / 1000);
  lastTs = ts;

  if (engine.state === 'idle' && engine.player) {
    // 营地待机背景柔和微动
    engine.petalAngle += dt * 1.4;
    engine._updateAmbient(dt);
  } else {
    engine.update(dt);
  }

  renderer.render(engine, ts / 1000);
  window.requestAnimationFrame(loop);
}

window.requestAnimationFrame(loop);
