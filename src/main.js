/**
 * 《微光巡林》主入口与界面交互控制器
 * 负责：存档管理、9大章节关卡选关与首通/三星结算、3秒图解引导、战斗HUD与实时任务条、双端键鼠与触控输入、233 SDK 联动
 */

import {
  BIOMES,
  CAMP_UPGRADES,
  DEFAULT_SAVE,
  RELICS,
  SKILLS,
  STAGES,
} from './data/gameData.js';
import { sdk233 } from './platform/sdk233.js';
import { soundEngine } from './audio/soundEngine.js';
import { GameEngine } from './game/engine.js';
import { GameRenderer } from './game/renderer.js';

function loadSave() {
  const saved = sdk233.loadData('save', null);
  if (!saved) return structuredClone(DEFAULT_SAVE);
  const unlockedStages =
    Array.isArray(saved.unlockedStages) && saved.unlockedStages.length > 0
      ? saved.unlockedStages
      : ['1-1'];
  const selectedStage = STAGES.some((s) => s.id === saved.selectedStage)
    ? saved.selectedStage
    : unlockedStages[unlockedStages.length - 1] || '1-1';
  return {
    ...DEFAULT_SAVE,
    ...saved,
    upgrades: { ...DEFAULT_SAVE.upgrades, ...(saved.upgrades || {}) },
    settings: { ...DEFAULT_SAVE.settings, ...(saved.settings || {}) },
    unlockedBiomes:
      Array.isArray(saved.unlockedBiomes) && saved.unlockedBiomes.length > 0
        ? saved.unlockedBiomes
        : ['meadow'],
    unlockedStages,
    selectedStage,
    stageStars: saved.stageStars && typeof saved.stageStars === 'object' ? { ...saved.stageStars } : {},
    tutorialSeen: Boolean(saved.tutorialSeen),
    discoveredRelics: Array.isArray(saved.discoveredRelics) ? saved.discoveredRelics : [],
  };
}

let save = loadSave();
const persistSave = () => sdk233.saveData('save', save);

function getSelectedStage() {
  return STAGES.find((s) => s.id === save.selectedStage) || STAGES[0];
}

function getNextStage(stageId) {
  const idx = STAGES.findIndex((s) => s.id === stageId);
  return idx >= 0 && idx + 1 < STAGES.length ? STAGES[idx + 1] : null;
}

function formatStars(count) {
  const n = Math.max(0, Math.min(3, count || 0));
  return '★'.repeat(n) + '☆'.repeat(3 - n);
}

function canAffordAnyUpgrade() {
  return CAMP_UPGRADES.some((up) => {
    const lv = save.upgrades[up.id] || 0;
    if (lv >= up.maxLevel) return false;
    const cost = up.baseCost + lv * up.costStep;
    return save.coins >= cost;
  });
}

// DOM 引用
const stageEl = document.getElementById('game-stage');
const canvas = document.getElementById('game-canvas');
const hudLayer = document.getElementById('hud-layer');
const campScreen = document.getElementById('camp-screen');
const guideModal = document.getElementById('guide-modal');
const stagesModal = document.getElementById('stages-modal');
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
const hudMission = document.getElementById('hud-mission');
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
const toggleAimBtn = document.getElementById('btn-toggle-aim');

let layoutMode = 'mobile';
let pendingStartAfterGuide = false;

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
  }, 2500);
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

// 初始化营地动态篝火背景世界（随所选关卡所属林区实时切换画面！）
function initCampPreview() {
  const stage = getSelectedStage();
  const biome = BIOMES.find((b) => b.id === stage.biomeId) || BIOMES[0];
  engine.stage = stage;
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
  hudPhase.textContent = data.phaseLabel || `第 ${data.stageCode} 关`;

  if (hudMission && data.missionText) {
    hudMission.textContent = data.missionText;
    hudMission.classList.toggle('extract-ready', Boolean(data.missionReady));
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
  desc.textContent = `当前行囊含 ${summary.runCoins} 星光币与 ${engine.runRelics.length} 件林间遗物，重燃提灯即可继续冲刺本关！`;
  downedModal.classList.remove('hidden');
}

function handleRunEnd(summary) {
  lastResultSummary = summary;
  doubledResultUsed = false;

  const stage = STAGES.find((s) => s.id === summary.stageId) || STAGES[0];
  let firstClearBonus = null;
  let unlockedNextStage = null;

  // 写入永久存档
  save.coins += summary.earnedCoins;
  save.shards += summary.earnedShards;
  save.totalRuns += 1;
  save.totalKills += summary.kills;
  if (summary.score > save.bestScore) save.bestScore = summary.score;

  if (summary.cleared) {
    save.totalExtractions += 1;
    const prevStars = save.stageStars[stage.id] || 0;
    if (prevStars === 0) {
      save.coins += stage.firstClearCoins;
      save.shards += stage.firstClearShards;
      firstClearBonus = { coins: stage.firstClearCoins, shards: stage.firstClearShards };
    }
    if (summary.stars > prevStars) {
      save.stageStars[stage.id] = summary.stars;
    }

    const next = getNextStage(stage.id);
    if (next && !save.unlockedStages.includes(next.id)) {
      save.unlockedStages.push(next.id);
      if (!save.unlockedBiomes.includes(next.biomeId)) {
        save.unlockedBiomes.push(next.biomeId);
      }
      unlockedNextStage = next;
    }
  }

  const newlyDiscovered = [];
  for (const relicId of summary.keptRelics) {
    if (!save.discoveredRelics.includes(relicId)) {
      save.discoveredRelics.push(relicId);
      newlyDiscovered.push(relicId);
    }
  }

  persistSave();
  renderResultModal(summary, newlyDiscovered, firstClearBonus, unlockedNextStage);
  sdk233.showInterstitialAd('run_end');
}

function renderResultModal(summary, newlyDiscovered, firstClearBonus, unlockedNextStage) {
  const badge = document.getElementById('result-badge');
  const starsEl = document.getElementById('result-stars');
  const title = document.getElementById('result-title');
  const subtitle = document.getElementById('result-subtitle');
  const firstClearEl = document.getElementById('result-first-clear');
  const grid = document.getElementById('result-grid');
  const relicsBox = document.getElementById('result-relics');
  const doubleBtn = document.getElementById('btn-double-loot');
  const nextBtn = document.getElementById('btn-result-next');
  const nextLabel = document.getElementById('btn-result-next-label');

  if (summary.outcome === 'victory') {
    badge.textContent = `🏆 第 ${summary.stageCode} 关 · 领主凯旋`;
    title.textContent = `${summary.stageName} 通关！`;
    subtitle.textContent = '成功击败章节领主，全部收获 1.5 倍入库！';
    starsEl.textContent = formatStars(summary.stars);
    starsEl.classList.remove('hidden');
  } else if (summary.outcome === 'extracted') {
    badge.textContent = `🌸 第 ${summary.stageCode} 关 · 满载通关`;
    title.textContent = `${summary.stageName} 通关！`;
    subtitle.textContent = '达成关卡目标并踏入归途花阵，宝物全部带回！';
    starsEl.textContent = formatStars(summary.stars);
    starsEl.classList.remove('hidden');
  } else {
    badge.textContent = `🍂 第 ${summary.stageCode} 关 · 遗憾撤退`;
    title.textContent = '差一点就通关了';
    subtitle.textContent = '已带回 35% 星光币，升级营地天赋再战一次！';
    starsEl.classList.add('hidden');
  }

  if (firstClearBonus || unlockedNextStage) {
    const parts = [];
    if (firstClearBonus) {
      parts.push(`🎉 首通奖励 +${firstClearBonus.coins}🪙 +${firstClearBonus.shards}💎`);
    }
    if (unlockedNextStage) {
      parts.push(`🔓 已解锁第 ${unlockedNextStage.code} 关「${unlockedNextStage.name}」`);
    }
    firstClearEl.textContent = parts.join(' · ');
    firstClearEl.classList.remove('hidden');
  } else {
    firstClearEl.classList.add('hidden');
  }

  grid.innerHTML = `
    <div class="result-stat">
      <div class="result-stat-label">本局收获星光币</div>
      <div class="result-stat-val" id="res-coins-val">+${summary.earnedCoins} 🪙</div>
    </div>
    <div class="result-stat">
      <div class="result-stat-label">耗时 / 等级</div>
      <div class="result-stat-val">${formatTime(summary.duration)} · Lv.${summary.level}</div>
    </div>
    <div class="result-stat">
      <div class="result-stat-label">净化怪物 / 开箱</div>
      <div class="result-stat-val">${summary.kills} 只 · ${summary.chestsOpened} 箱</div>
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
        const isNew = newlyDiscovered.includes(id) ? '（新!）' : '';
        return `${r.icon}${r.name}${isNew}`;
      })
      .join(' · ');
    relicsBox.textContent = `🎒 带回遗物：${names}`;
    relicsBox.classList.remove('hidden');
  } else {
    relicsBox.classList.add('hidden');
  }

  // 通关后如果有下一关，突出显示「下一关」一键连战按钮！
  const nextStage = getNextStage(summary.stageId);
  if (summary.cleared && nextStage && save.unlockedStages.includes(nextStage.id)) {
    nextLabel.textContent = `下一关 · ${nextStage.code} ${nextStage.name}`;
    nextBtn.dataset.stageId = nextStage.id;
    nextBtn.classList.remove('hidden');
  } else {
    nextBtn.classList.add('hidden');
  }

  doubleBtn.disabled = false;
  doubleBtn.textContent = `✨ 双倍结算再领 +${summary.earnedCoins} 🪙（激励视频）`;

  downedModal.classList.add('hidden');
  pauseModal.classList.add('hidden');
  levelupModal.classList.add('hidden');
  resultModal.classList.remove('hidden');
}

// ================= 游戏大厅渲染 =================

function renderCamp() {
  const stage = getSelectedStage();
  const stageIdx = STAGES.findIndex((s) => s.id === stage.id);
  const biome = BIOMES.find((b) => b.id === stage.biomeId) || BIOMES[0];
  const unlocked = save.unlockedStages.includes(stage.id);
  const stars = save.stageStars[stage.id] || 0;

  document.getElementById('camp-coins').textContent = save.coins;
  document.getElementById('camp-shards').textContent = save.shards;

  const bestPill = document.getElementById('camp-best-pill');
  if (save.bestScore > 0) {
    document.getElementById('camp-best-score').textContent = save.bestScore;
    bestPill.classList.remove('hidden');
  } else {
    bestPill.classList.add('hidden');
  }

  document.getElementById('btn-toggle-bgm').classList.toggle('off', !save.settings.bgm);
  document.getElementById('btn-toggle-sfx').classList.toggle('off', !save.settings.sfx);

  // 关卡轮播卡片
  const banner = document.getElementById('btn-biome-banner');
  banner.classList.toggle('locked', !unlocked);
  document.getElementById('stage-swatch').style.background =
    `linear-gradient(135deg, ${biome.palette.groundA} 0%, ${biome.palette.treeMid} 100%)`;
  document.getElementById('stage-name').textContent = `${stage.code} ${stage.name}`;
  document.getElementById('stage-stars').textContent = unlocked ? formatStars(stars) : '🔒 未解锁';
  document.getElementById('stage-tag').textContent = stage.tag;

  const prevStage = stageIdx > 0 ? STAGES[stageIdx - 1] : null;
  document.getElementById('stage-status').textContent = unlocked
    ? stage.goalText
    : `通关 ${prevStage ? prevStage.code : '上一关'} 解锁`;

  const dotsWrap = document.getElementById('stage-dots');
  dotsWrap.innerHTML = STAGES.map(
    (s, i) => `<span class="stage-dot ${i === stageIdx ? 'active' : ''}"></span>`
  ).join('');

  // 主开始按钮
  const startBtn = document.getElementById('btn-start-run');
  const startLabel = document.getElementById('btn-start-label');
  if (unlocked) {
    startBtn.classList.remove('unlock-mode');
    startLabel.textContent = `开始第 ${stage.code} 关`;
  } else {
    startBtn.classList.add('unlock-mode');
    startLabel.textContent = `前往已解锁关卡`;
  }

  // 底部功能栏角标
  document.getElementById('stages-progress-badge').textContent = `${save.unlockedStages.length}/${STAGES.length}`;
  document.getElementById('codex-badge').textContent = `${save.discoveredRelics.length}/${RELICS.length}`;
  document.getElementById('upgrade-dot').classList.toggle('hidden', !canAffordAnyUpgrade());
}

function stepStage(delta) {
  soundEngine.init();
  soundEngine.playClick();
  const curIdx = STAGES.findIndex((s) => s.id === save.selectedStage);
  const nextIdx = (curIdx + delta + STAGES.length) % STAGES.length;
  const nextStage = STAGES[nextIdx];
  save.selectedStage = nextStage.id;
  save.selectedBiome = nextStage.biomeId;
  persistSave();
  initCampPreview();
  renderCamp();
}

function renderStagesModal() {
  const totalStars = Object.values(save.stageStars).reduce((a, b) => a + b, 0);
  document.getElementById('stages-summary').textContent =
    `已解锁 ${save.unlockedStages.length} / ${STAGES.length} 关 · 总星数 ${totalStars} / ${STAGES.length * 3} ★`;

  const list = document.getElementById('stages-list');
  list.innerHTML = '';

  const chapters = [1, 2, 3];
  for (const ch of chapters) {
    const chStages = STAGES.filter((s) => s.chapter === ch);
    const biome = BIOMES.find((b) => b.id === chStages[0].biomeId) || BIOMES[0];
    const chStars = chStages.reduce((sum, s) => sum + (save.stageStars[s.id] || 0), 0);

    const group = document.createElement('div');
    group.className = 'chapter-group';
    group.innerHTML = `
      <div class="chapter-title">
        <span>${chStages[0].chapterName}</span>
        <span>${chStars} / ${chStages.length * 3} ★</span>
      </div>
    `;

    for (const st of chStages) {
      const unlocked = save.unlockedStages.includes(st.id);
      const selected = save.selectedStage === st.id;
      const stars = save.stageStars[st.id] || 0;
      const row = document.createElement('button');
      row.type = 'button';
      row.className = `stage-row ${selected ? 'selected' : ''} ${!unlocked ? 'locked' : ''}`;
      row.innerHTML = `
        <div class="stage-row-code" style="background:linear-gradient(135deg, ${biome.palette.groundA} 0%, ${biome.palette.treeMid} 100%)">
          <span>${unlocked ? st.code : '🔒'}</span>
        </div>
        <div class="stage-row-info">
          <div class="stage-row-top">
            <span class="stage-row-name">${st.name}</span>
            <span class="stage-row-tag">${st.tag}</span>
          </div>
          <div class="stage-row-goal">${st.goalText} · ${st.modifierDesc}</div>
        </div>
        <div class="stage-row-right">
          <span class="stage-row-stars">${unlocked ? formatStars(stars) : '未解锁'}</span>
          <span class="stage-row-reward">${stars > 0 ? '已首通' : `首通 +${st.firstClearCoins}🪙`}</span>
        </div>
      `;
      row.addEventListener('click', () => {
        soundEngine.init();
        soundEngine.playClick();
        if (!unlocked) {
          const idx = STAGES.findIndex((x) => x.id === st.id);
          const prev = idx > 0 ? STAGES[idx - 1] : null;
          showGlobalToast(`请先通关第 ${prev ? prev.code : '1-1'} 关「${prev ? prev.name : ''}」！`);
          return;
        }
        save.selectedStage = st.id;
        save.selectedBiome = st.biomeId;
        persistSave();
        stagesModal.classList.add('hidden');
        initCampPreview();
        renderCamp();
        showGlobalToast(`🗺️ 已选定第 ${st.code} 关「${st.name}」`);
      });
      group.appendChild(row);
    }

    list.appendChild(group);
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
        <div class="codex-desc">${found ? `${r.desc}（估值 ${r.value}🪙）` : '开启星露宝箱或击败领主后通关即可收录。'}</div>
      </div>
    `;
    list.appendChild(row);
  }
}

function openGuideModal(startAfter = false) {
  pendingStartAfterGuide = startAfter;
  const moveDesc = document.getElementById('guide-move-desc');
  if (moveDesc) {
    moveDesc.textContent =
      layoutMode === 'pc'
        ? '用 WASD 或方向键移动，小狐狸会自动瞄准射击（Tab 可切鼠标瞄准）；按 空格 / 右键 可无敌冲刺躲怪！'
        : '按住屏幕任意位置拖动移动，小狐狸会自动瞄准射击；点右下角【冲刺】可无敌穿怪！';
  }
  const btnText = document.getElementById('btn-guide-play-text');
  if (btnText) {
    const st = getSelectedStage();
    btnText.textContent = startAfter ? `明白了，开始第 ${st.code} 关！` : '我知道了';
  }
  guideModal.classList.remove('hidden');
}

// ================= 按钮事件绑定 =================

function launchSelectedRun(stageIdOverride = null) {
  if (stageIdOverride) {
    save.selectedStage = stageIdOverride;
    const st = getSelectedStage();
    save.selectedBiome = st.biomeId;
    persistSave();
  }
  const stage = getSelectedStage();
  if (!save.unlockedStages.includes(stage.id)) {
    const latestId = save.unlockedStages[save.unlockedStages.length - 1] || '1-1';
    save.selectedStage = latestId;
    const latestStage = getSelectedStage();
    save.selectedBiome = latestStage.biomeId;
    persistSave();
    initCampPreview();
    renderCamp();
    showGlobalToast(`已为你切到当前最新解锁的第 ${latestStage.code} 关！`);
    return;
  }

  soundEngine.init();
  soundEngine.setSettings(save.settings);
  soundEngine.startBgm();
  soundEngine.playClick();

  campScreen.classList.add('hidden');
  guideModal.classList.add('hidden');
  stagesModal.classList.add('hidden');
  resultModal.classList.add('hidden');
  pauseModal.classList.add('hidden');
  downedModal.classList.add('hidden');
  levelupModal.classList.add('hidden');
  hudLayer.classList.remove('hidden');

  engine.startRun(stage.id, save.upgrades);
}

function handleStartButtonClick() {
  const stage = getSelectedStage();
  if (!save.unlockedStages.includes(stage.id)) {
    launchSelectedRun();
    return;
  }
  // 第一次点击开始时，自动弹出 3 秒图解引导，让新手彻底明白怎么玩！
  if (!save.tutorialSeen) {
    soundEngine.init();
    soundEngine.playClick();
    openGuideModal(true);
    return;
  }
  launchSelectedRun();
}

function returnToCamp() {
  soundEngine.playClick();
  resultModal.classList.add('hidden');
  pauseModal.classList.add('hidden');
  downedModal.classList.add('hidden');
  levelupModal.classList.add('hidden');
  guideModal.classList.add('hidden');
  stagesModal.classList.add('hidden');
  hudLayer.classList.add('hidden');
  campScreen.classList.remove('hidden');
  initCampPreview();
  renderCamp();
}

document.getElementById('btn-start-run').addEventListener('click', handleStartButtonClick);
document.getElementById('btn-result-again').addEventListener('click', () => launchSelectedRun());
document.getElementById('btn-result-next').addEventListener('click', (e) => {
  const nextId = e.currentTarget.dataset.stageId;
  if (nextId) launchSelectedRun(nextId);
});
document.getElementById('btn-result-camp').addEventListener('click', returnToCamp);

document.getElementById('btn-biome-prev').addEventListener('click', () => stepStage(-1));
document.getElementById('btn-biome-next').addEventListener('click', () => stepStage(1));
document.getElementById('btn-biome-banner').addEventListener('click', () => {
  soundEngine.init();
  soundEngine.playClick();
  renderStagesModal();
  stagesModal.classList.remove('hidden');
});
document.getElementById('btn-open-stages').addEventListener('click', () => {
  soundEngine.init();
  soundEngine.playClick();
  renderStagesModal();
  stagesModal.classList.remove('hidden');
});

document.getElementById('btn-open-guide-top').addEventListener('click', () => {
  soundEngine.init();
  soundEngine.playClick();
  openGuideModal(false);
});
document.getElementById('btn-pause-guide').addEventListener('click', () => {
  soundEngine.playClick();
  openGuideModal(false);
});
document.getElementById('btn-close-guide').addEventListener('click', () => {
  soundEngine.playClick();
  pendingStartAfterGuide = false;
  guideModal.classList.add('hidden');
});
document.getElementById('btn-guide-play').addEventListener('click', () => {
  soundEngine.init();
  soundEngine.playClick();
  save.tutorialSeen = true;
  persistSave();
  guideModal.classList.add('hidden');
  if (pendingStartAfterGuide) {
    pendingStartAfterGuide = false;
    launchSelectedRun();
  }
});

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
  btn.innerHTML = '🎲 免费刷新技能（激励视频）<span class="pc-only"> [R]</span>';
  if (res.rewarded) {
    soundEngine.playPickup(true);
    engine.rerollLevelUpChoices();
    showGlobalToast('✨ 已为你重新召唤 3 项林间技能！');
  }
});

document.getElementById('btn-revive').addEventListener('click', async () => {
  const btn = document.getElementById('btn-revive');
  btn.disabled = true;
  btn.textContent = '⏳ 重燃提灯中...';
  const res = await sdk233.showRewardedAd('revive');
  btn.disabled = false;
  btn.textContent = '✨ 重燃提灯满血复活（激励视频）';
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
    btn.textContent = `✨ 双倍结算再领 +${lastResultSummary.earnedCoins} 🪙（激励视频）`;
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
    if (e.button === 2) {
      engine.triggerDash();
      return;
    }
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
    engine.petalAngle += dt * 1.4;
    engine._updateAmbient(dt);
  } else {
    engine.update(dt);
  }

  renderer.render(engine, ts / 1000);
  window.requestAnimationFrame(loop);
}

window.requestAnimationFrame(loop);
