/**
 * 《微光巡林》治愈绘本风 2D Canvas 渲染器
 * 暖阳草甸 / 枫糖秋谷 / 萤光月湖 三套氛围光影 + 提灯小狐狸 + 探索罗盘指引
 */

import { FOX_FORMS, WORLD_SIZE } from '../data/gameData.js';

const INK = '#3B2B23';
const clampNum = (v, min, max) => Math.max(min, Math.min(max, v));

export class GameRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = 390;
    this.height = 700;
    this.dpr = 1;
  }

  resize(width, height) {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = Math.max(280, Math.floor(width));
    this.height = Math.max(360, Math.floor(height));
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  render(engine, nowSec) {
    const ctx = this.ctx;
    const pal = engine.biome.palette;
    const biomeId = engine.biome.id;
    const w = this.width;
    const h = this.height;
    const isCamp = engine.state === 'idle';
    const isWide = w >= 700;

    // 摄像机与受击微震（营地待机时智能构图，让小狐狸和篝火位于最醒目的开放视窗中央）
    let shakeX = 0;
    let shakeY = 0;
    if (engine.shakeTime > 0) {
      shakeX = (Math.random() - 0.5) * engine.shakeMag * 2;
      shakeY = (Math.random() - 0.5) * engine.shakeMag * 2;
    }

    let focusX = engine.camera.x;
    let focusY = engine.camera.y;
    if (isCamp) {
      if (isWide) {
        focusX = engine.camera.x + w * 0.21;
        focusY = engine.camera.y - h * 0.05;
      } else {
        focusX = engine.camera.x;
        focusY = engine.camera.y + h * (0.055 + (engine.campFoxLift || 0));
      }
    }

    const camX = focusX - w / 2 + shakeX;
    const camY = focusY - h / 2 + shakeY;

    // 1. 地面基底
    ctx.fillStyle = pal.groundA;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(-camX, -camY);

    this._drawGround(ctx, pal, camX, camY, w, h, nowSec);
    this._drawDecor(ctx, engine.decor, pal, camX, camY, w, h, nowSec, biomeId);
    this._drawWorldBorder(ctx, pal);

    // 营地待机专属：林间温暖石环篝火与木桩底座
    if (isCamp && engine.player) {
      this._drawCampSiteProps(ctx, engine.player.x, engine.player.y, pal, nowSec);
    }

    // 2. 地面法阵、撤离花阵与 Boss 冲锋预警
    if (engine.portal) {
      this._drawPortal(ctx, engine.portal, nowSec);
    }
    this._drawFxRings(ctx, engine.fxRings);
    if (engine.boss && !engine.boss.dead && engine.boss.aiState === 'telegraph_charge') {
      this._drawBossChargeTelegraph(ctx, engine.boss);
    }

    // 3. 探索交互点（宝箱与萤火祭坛，仅在实战局内显示，保持营地大厅干净通透）
    if (!isCamp) {
      for (const s of engine.shrines) {
        if (this._inView(s.x, s.y, 90, camX, camY, w, h)) {
          this._drawShrine(ctx, s, nowSec);
        }
      }
      for (const c of engine.chests) {
        if (this._inView(c.x, c.y, 80, camX, camY, w, h)) {
          this._drawChest(ctx, c, nowSec);
        }
      }
    }

    // 4. 掉落物（星露经验珠、星光币、蜜果）
    this._drawPickups(ctx, engine.pickups, camX, camY, w, h, nowSec);

    // 5. 自动瞄准锁定提示光环
    if (!isCamp && engine.player && engine.input.aimMode === 'auto') {
      this._drawAutoAimTarget(ctx, engine, nowSec);
    }

    // 6. 敌人与 Boss
    for (const e of engine.enemies) {
      if (this._inView(e.x, e.y, 60, camX, camY, w, h)) {
        this._drawEnemy(ctx, e, nowSec);
      }
    }
    if (engine.boss && !engine.boss.dead) {
      this._drawBoss(ctx, engine.boss, nowSec);
    }

    // 7. 主角（5 阶进化提灯小狐狸）与环绕技能
    if (engine.player) {
      const foxScale = isCamp ? (isWide ? 2.25 : 2.05) : 1.16;
      const foxForm = engine.foxForm || FOX_FORMS[0];
      this._drawPlayer(ctx, engine.player, nowSec, foxScale, isCamp, foxForm);
      if (!isCamp) {
        this._drawOrbitingSkills(ctx, engine, nowSec);
      }
    }

    // 8. 投射物、射线、落雷与粒子
    this._drawProjectiles(ctx, engine.projectiles);
    this._drawEnemyBullets(ctx, engine.enemyBullets);
    this._drawBeams(ctx, engine.beams);
    this._drawLightning(ctx, engine.lightningBolts);
    this._drawParticles(ctx, engine.particles);

    // 9. 林木 / 樱花树 / 极光星晶塔
    for (const t of engine.trees) {
      if (this._inView(t.x, t.y, 95, camX, camY, w, h)) {
        this._drawTree(ctx, t, pal, nowSec, biomeId);
      }
    }

    // 10. 漂浮蒲公英 / 枫叶 / 萤火 / 樱花瓣 / 极光雪花
    this._drawAmbientMotes(ctx, engine.ambientMotes, pal, camX, camY, w, h, nowSec, biomeId);

    // 11. 伤害与拾取飘字
    this._drawFloatingTexts(ctx, engine.floatingTexts);

    // 12. 局内新手移动操作气泡（玩家移动前在脚下直观引导，走几步即淡出）
    if (engine.state === 'playing' && engine.player && (engine.tutorialMovedDist || 0) < 75) {
      this._drawMoveGuide(ctx, engine, nowSec, isWide);
    }

    ctx.restore();

    // 13. 氛围光影、暖阳丁达尔光束与轻柔暗角
    this._drawAtmosphere(ctx, engine, pal, w, h, nowSec, isCamp);

    // 14. 屏幕边缘探索罗盘指引（宝箱 / 归途花阵 / Boss）
    if (engine.player && !isCamp) {
      this._drawCompassPointers(ctx, engine, w, h, nowSec);
    }

    // 15. 触控虚拟摇杆可视化
    if (engine.input.joyActive && engine.state === 'playing') {
      this._drawJoystick(ctx, engine.input);
    }

    // 16. 电脑版鼠标精准瞄准准星
    if (engine.input.aimMode === 'mouse' && engine.input.mouseActive && engine.state === 'playing') {
      this._drawMouseReticle(ctx, engine.input, nowSec);
    }
  }

  _inView(x, y, pad, camX, camY, w, h) {
    return x >= camX - pad && x <= camX + w + pad && y >= camY - pad && y <= camY + h + pad;
  }

  _drawGround(ctx, pal, camX, camY, w, h) {
    // 温暖柔和的有机草地斑块，避免冰冷网格线
    const tile = 140;
    const startX = Math.floor(camX / tile) * tile;
    const startY = Math.floor(camY / tile) * tile;

    for (let gx = startX; gx < camX + w + tile; gx += tile) {
      for (let gy = startY; gy < camY + h + tile; gy += tile) {
        const hash = Math.abs(Math.sin(gx * 0.013 + gy * 0.021) * 43758.5453) % 1;
        if (hash > 0.48) {
          ctx.fillStyle = hash > 0.78 ? pal.patch : pal.groundB;
          ctx.beginPath();
          ctx.ellipse(
            gx + tile * 0.5,
            gy + tile * 0.5,
            tile * (0.34 + (hash - 0.48) * 0.35),
            tile * (0.24 + (hash - 0.48) * 0.28),
            hash * Math.PI,
            0,
            Math.PI * 2
          );
          ctx.fill();
        }
      }
    }

    // 中心暖阳石板小径圆环
    const cx = WORLD_SIZE / 2;
    const cy = WORLD_SIZE / 2;
    ctx.fillStyle = pal.path;
    ctx.globalAlpha = 0.62;
    ctx.beginPath();
    ctx.arc(cx, cy, 86, 0, Math.PI * 2);
    ctx.fill();

    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.ellipse(
        cx + Math.cos(ang) * 124,
        cy + Math.sin(ang) * 124,
        16,
        11,
        ang,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  _drawDecor(ctx, decor, pal, camX, camY, w, h, nowSec, biomeId = 'meadow') {
    const flowerColors =
      biomeId === 'sakura'
        ? ['#FFB6CE', '#FFF0F5', '#FF85B3', '#FFE0A3']
        : biomeId === 'aurora'
        ? ['#9EF7FF', '#C4B5FD', '#E0F7FF', '#7CF5D4']
        : ['#FFF4CC', '#F8A9B4', '#FFD166', '#B3E5FC'];

    for (const d of decor) {
      if (!this._inView(d.x, d.y, 34, camX, camY, w, h)) continue;
      const sway = Math.sin(nowSec * 2.2 + d.phase) * 2.2;
      ctx.save();
      ctx.translate(d.x, d.y);
      ctx.scale(d.scale, d.scale);

      // 星穹雪境：发光冰晶簇与星光雪堆
      if (biomeId === 'aurora' && (d.type === 'mushroom' || d.type === 'flower')) {
        const pulse = 0.7 + Math.sin(nowSec * 3.5 + d.phase) * 0.25;
        ctx.fillStyle = `rgba(126, 238, 255, ${0.2 * pulse})`;
        ctx.beginPath();
        ctx.arc(0, -4, 13, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = d.tint % 2 === 0 ? '#7CEEFF' : '#B9A6FF';
        ctx.strokeStyle = '#193556';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(0, -14);
        ctx.lineTo(5, -3);
        ctx.lineTo(0, 3);
        ctx.lineTo(-5, -3);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#E8FCFF';
        ctx.beginPath();
        ctx.moveTo(-4, -9);
        ctx.lineTo(-8, -1);
        ctx.lineTo(-3, 2);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        continue;
      }

      // 绯樱云涧：地面散落樱花瓣与微光云花
      if (biomeId === 'sakura' && d.type === 'clover') {
        ctx.fillStyle = d.tint % 2 === 0 ? '#FFA8C5' : '#FFD8E6';
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2 + d.phase;
          ctx.beginPath();
          ctx.ellipse(Math.cos(a) * 6, Math.sin(a) * 4, 4.2, 2.2, a, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
        continue;
      }

      // 萤光月湖：水面发光睡莲叶
      if (biomeId === 'moonlake' && d.type === 'stone') {
        ctx.fillStyle = 'rgba(104, 224, 198, 0.2)';
        ctx.beginPath();
        ctx.ellipse(0, 0, 12, 8, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#3A8277';
        ctx.beginPath();
        ctx.arc(0, 0, 8, 0.25, Math.PI * 2 - 0.25);
        ctx.lineTo(0, 0);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#C9FFF1';
        ctx.beginPath();
        ctx.arc(1, -2, 2.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        continue;
      }

      if (d.type === 'grass') {
        ctx.strokeStyle = biomeId === 'aurora' ? '#6CC9E8' : pal.treeMid;
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-4, 0);
        ctx.quadraticCurveTo(-6 + sway * 0.5, -7, -8 + sway, -11);
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(sway * 0.5, -9, sway, -14);
        ctx.moveTo(4, 0);
        ctx.quadraticCurveTo(6 + sway * 0.5, -6, 8 + sway, -10);
        ctx.stroke();
      } else if (d.type === 'flower') {
        ctx.fillStyle = pal.treeMid;
        ctx.fillRect(-1, -4, 2, 6);
        const col = flowerColors[d.tint % flowerColors.length];
        ctx.fillStyle = col;
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2 + sway * 0.04;
          ctx.beginPath();
          ctx.arc(Math.cos(a) * 4.2 + sway * 0.3, -6 + Math.sin(a) * 4.2, 2.7, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = '#F5B841';
        ctx.beginPath();
        ctx.arc(sway * 0.3, -6, 2.2, 0, Math.PI * 2);
        ctx.fill();
      } else if (d.type === 'stone') {
        ctx.fillStyle = 'rgba(72, 68, 60, 0.14)';
        ctx.beginPath();
        ctx.ellipse(1, 2, 10, 6.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = pal.path;
        ctx.beginPath();
        ctx.ellipse(0, 0, 9.5, 6, 0.2, 0, Math.PI * 2);
        ctx.fill();
      } else if (d.type === 'mushroom') {
        ctx.fillStyle = '#F6EAD5';
        ctx.fillRect(-2.5, -5, 5, 7);
        ctx.fillStyle = biomeId === 'sakura' ? '#F27EA8' : d.tint % 2 === 0 ? '#E37A6C' : '#E8B458';
        ctx.beginPath();
        ctx.arc(0, -5, 6.5, Math.PI, 0);
        ctx.fill();
        ctx.fillStyle = '#FFF9EC';
        ctx.beginPath();
        ctx.arc(-2.2, -7.5, 1.3, 0, Math.PI * 2);
        ctx.arc(2.4, -7, 1.1, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = pal.treeLight;
        for (let i = 0; i < 3; i++) {
          const a = (i / 3) * Math.PI * 2;
          ctx.beginPath();
          ctx.arc(Math.cos(a) * 3.5, Math.sin(a) * 3.5, 3, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }
  }

  _drawWorldBorder(ctx, pal) {
    ctx.strokeStyle = pal.treeDark;
    ctx.lineWidth = 14;
    ctx.globalAlpha = 0.45;
    ctx.strokeRect(24, 24, WORLD_SIZE - 48, WORLD_SIZE - 48);
    ctx.globalAlpha = 1;
  }

  _drawTree(ctx, t, pal, nowSec, biomeId = 'meadow') {
    const sway = Math.sin(nowSec * 1.5 + t.swayOffset) * 2.5;
    ctx.save();
    ctx.translate(t.x, t.y);

    // 树荫投影
    ctx.fillStyle = biomeId === 'aurora' ? 'rgba(10, 20, 42, 0.34)' : 'rgba(42, 48, 38, 0.16)';
    ctx.beginPath();
    ctx.ellipse(5, 9, t.canopyR * 0.85, t.canopyR * 0.46, 0, 0, Math.PI * 2);
    ctx.fill();

    // 星穹雪境：发光极光晶塔与霜雪星松！
    if (biomeId === 'aurora') {
      const r = t.canopyR;
      const glow = ctx.createRadialGradient(0, -24, 4, 0, -24, r * 1.35);
      glow.addColorStop(0, 'rgba(124, 238, 255, 0.28)');
      glow.addColorStop(1, 'rgba(124, 238, 255, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, -24, r * 1.35, 0, Math.PI * 2);
      ctx.fill();

      if (t.variant === 0) {
        // 晶莹棱面极光水晶柱
        ctx.fillStyle = '#4397C7';
        ctx.strokeStyle = '#162844';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-r * 0.42, 6);
        ctx.lineTo(-r * 0.24, -r * 1.25);
        ctx.lineTo(0, -r * 1.58);
        ctx.lineTo(r * 0.26, -r * 1.22);
        ctx.lineTo(r * 0.42, 6);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#A8F2FF';
        ctx.beginPath();
        ctx.moveTo(0, -r * 1.58);
        ctx.lineTo(-r * 0.24, -r * 1.25);
        ctx.lineTo(-r * 0.04, 5);
        ctx.lineTo(r * 0.16, -r * 0.9);
        ctx.closePath();
        ctx.fill();

        // 侧边伴生紫晶
        ctx.fillStyle = '#9D8EF2';
        ctx.beginPath();
        ctx.moveTo(r * 0.22, 6);
        ctx.lineTo(r * 0.44, -r * 0.72);
        ctx.lineTo(r * 0.62, 5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        // 覆雪松树（多层锥形 + 冰蓝积雪边）
        ctx.fillStyle = pal.trunk;
        ctx.strokeStyle = '#182844';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(-t.trunkR * 0.48, -14, t.trunkR * 0.96, 22, 4);
        ctx.fill();
        ctx.stroke();

        const layers = [
          { y: -12, w: r * 0.92, h: r * 0.78, col: pal.treeDark },
          { y: -30, w: r * 0.74, h: r * 0.72, col: pal.treeMid },
          { y: -48, w: r * 0.52, h: r * 0.62, col: pal.treeLight },
        ];
        for (const l of layers) {
          ctx.fillStyle = l.col;
          ctx.beginPath();
          ctx.moveTo(sway * 0.4, l.y - l.h);
          ctx.lineTo(l.w + sway * 0.2, l.y);
          ctx.quadraticCurveTo(0, l.y + 8, -l.w + sway * 0.2, l.y);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
      }
      ctx.restore();
      return;
    }

    // 树干
    ctx.fillStyle = pal.trunk;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-t.trunkR * 0.52, -18, t.trunkR * 1.04, 26, 5);
    ctx.fill();
    ctx.stroke();

    // 蓬松多层手绘树冠
    const r = t.canopyR;
    ctx.fillStyle = pal.treeDark;
    ctx.beginPath();
    ctx.arc(sway * 0.5, -26, r * 0.86, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = pal.treeMid;
    ctx.beginPath();
    ctx.arc(-r * 0.25 + sway * 0.7, -34, r * 0.65, 0, Math.PI * 2);
    ctx.arc(r * 0.28 + sway * 0.7, -31, r * 0.6, 0, Math.PI * 2);
    ctx.arc(sway * 0.8, -44, r * 0.62, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = pal.treeLight;
    ctx.beginPath();
    ctx.arc(-r * 0.16 + sway, -46, r * 0.36, 0, Math.PI * 2);
    ctx.arc(r * 0.2 + sway, -40, r * 0.26, 0, Math.PI * 2);
    ctx.fill();

    // 绯樱云涧专属：树冠闪烁花簇 + 树下樱瓣点缀
    if (biomeId === 'sakura') {
      ctx.fillStyle = '#FFF5F8';
      ctx.beginPath();
      ctx.arc(-r * 0.32 + sway, -38, 4.5, 0, Math.PI * 2);
      ctx.arc(r * 0.18 + sway, -50, 3.8, 0, Math.PI * 2);
      ctx.arc(r * 0.36 + sway, -28, 3.4, 0, Math.PI * 2);
      ctx.fill();
    } else if (biomeId === 'moonlake') {
      // 萤光月湖树冠萤光露珠
      ctx.fillStyle = 'rgba(164, 255, 232, 0.72)';
      ctx.beginPath();
      ctx.arc(-r * 0.22 + sway, -36, 3.2, 0, Math.PI * 2);
      ctx.arc(r * 0.24 + sway, -42, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  _drawCampSiteProps(ctx, fx, fy, pal, nowSec) {
    ctx.save();
    ctx.translate(fx, fy);

    // 营地林间暖光草坪底座（石环与鲜花点缀）
    const campGlow = ctx.createRadialGradient(20, 14, 14, 20, 14, 190);
    campGlow.addColorStop(0, 'rgba(255, 224, 134, 0.42)');
    campGlow.addColorStop(0.55, 'rgba(255, 210, 118, 0.16)');
    campGlow.addColorStop(1, 'rgba(255, 210, 118, 0)');
    ctx.fillStyle = campGlow;
    ctx.beginPath();
    ctx.arc(20, 14, 190, 0, Math.PI * 2);
    ctx.fill();

    // 温暖石板营地小圆坪
    ctx.fillStyle = pal.path;
    ctx.globalAlpha = 0.78;
    ctx.beginPath();
    ctx.ellipse(8, 22, 118, 66, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // 左侧小树桩坐凳
    ctx.save();
    ctx.translate(-86, 26);
    ctx.fillStyle = 'rgba(42, 30, 20, 0.2)';
    ctx.beginPath();
    ctx.ellipse(2, 12, 24, 11, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#8F6447';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.roundRect(-20, -6, 40, 20, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#E8CCA0';
    ctx.beginPath();
    ctx.ellipse(0, -6, 20, 9.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(139, 98, 66, 0.45)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(0, -6, 12, 5.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // 右前方林间暖篝火（与小狐狸相伴）
    ctx.save();
    ctx.translate(78, 30);

    // 篝火地面热光
    const firePulse = 0.92 + Math.sin(nowSec * 9.5) * 0.08;
    const fGlow = ctx.createRadialGradient(0, -4, 4, 0, -4, 68 * firePulse);
    fGlow.addColorStop(0, 'rgba(255, 196, 84, 0.56)');
    fGlow.addColorStop(0.6, 'rgba(255, 138, 62, 0.22)');
    fGlow.addColorStop(1, 'rgba(255, 138, 62, 0)');
    ctx.fillStyle = fGlow;
    ctx.beginPath();
    ctx.arc(0, -4, 68 * firePulse, 0, Math.PI * 2);
    ctx.fill();

    // 围火小圆石
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      ctx.fillStyle = i % 2 === 0 ? '#9B998E' : '#B4B0A2';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.ellipse(Math.cos(a) * 20, Math.sin(a) * 11 + 6, 7.5, 5, a * 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // 交叉木柴
    ctx.fillStyle = '#7C5036';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.save();
    ctx.rotate(-0.34);
    ctx.beginPath();
    ctx.roundRect(-16, -2, 32, 8, 3.5);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.rotate(0.36);
    ctx.beginPath();
    ctx.roundRect(-16, -1, 32, 8, 3.5);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 摇曳双层卡通火焰
    const sway = Math.sin(nowSec * 8.5) * 3;
    ctx.fillStyle = '#F57A32';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-12, 3);
    ctx.quadraticCurveTo(-15, -14, sway, -28 * firePulse);
    ctx.quadraticCurveTo(15, -14, 12, 3);
    ctx.quadraticCurveTo(0, 9, -12, 3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#FFE37A';
    ctx.beginPath();
    ctx.moveTo(-6.5, 2);
    ctx.quadraticCurveTo(-7, -9, sway * 0.6, -17 * firePulse);
    ctx.quadraticCurveTo(7, -9, 6.5, 2);
    ctx.closePath();
    ctx.fill();

    // 上升的金色小火星
    for (let i = 0; i < 4; i++) {
      const t = (nowSec * 0.85 + i * 0.27) % 1;
      const ex = Math.sin(nowSec * 3.2 + i * 2.1) * 12;
      const ey = -16 - t * 44;
      ctx.globalAlpha = (1 - t) * 0.9;
      ctx.fillStyle = i % 2 === 0 ? '#FFE894' : '#FFAD52';
      ctx.beginPath();
      ctx.arc(ex, ey, 2.4 * (1 - t * 0.45), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    ctx.restore();
  }

  _drawChest(ctx, c, nowSec) {
    ctx.save();
    ctx.translate(c.x, c.y);

    // 底座微光与虚线触发圈（直观提示“走近站入光圈开箱”）
    if (!c.opened) {
      const pulse = 0.9 + Math.sin(nowSec * 3.5 + c.bob) * 0.1;
      ctx.fillStyle = c.tier === 'rare' ? 'rgba(255, 210, 74, 0.24)' : 'rgba(255, 236, 165, 0.2)';
      ctx.beginPath();
      ctx.arc(0, 2, 42 * pulse, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = c.tier === 'rare' ? 'rgba(255, 212, 82, 0.75)' : 'rgba(255, 245, 198, 0.72)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.arc(0, 2, 40, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      if (c.progress > 0) {
        ctx.strokeStyle = '#FFD24D';
        ctx.lineWidth = 5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 2, 40, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * c.progress);
        ctx.stroke();
      }
    }

    // 影子
    ctx.fillStyle = 'rgba(40, 30, 22, 0.22)';
    ctx.beginPath();
    ctx.ellipse(0, 12, 18, 8, 0, 0, Math.PI * 2);
    ctx.fill();

    const bobY = c.opened ? 0 : Math.sin(nowSec * 3 + c.bob) * 2.2;
    ctx.translate(0, bobY);

    // 宝箱盒身
    const bodyCol = c.opened ? '#9A8470' : c.tier === 'rare' ? '#E8A938' : '#C6854B';
    const lidCol = c.opened ? '#7D6856' : c.tier === 'rare' ? '#FFD266' : '#DDA061';
    ctx.fillStyle = bodyCol;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.roundRect(-16, -6, 32, 18, 5);
    ctx.fill();
    ctx.stroke();

    // 宝箱盖子
    ctx.fillStyle = lidCol;
    ctx.beginPath();
    ctx.roundRect(-17, c.opened ? -19 : -15, 34, 11, 5);
    ctx.fill();
    ctx.stroke();

    // 金色锁扣
    ctx.fillStyle = '#FFF0B2';
    ctx.beginPath();
    ctx.roundRect(-4, -7, 8, 7, 2);
    ctx.fill();
    ctx.stroke();

    if (!c.opened) {
      const label =
        c.progress > 0
          ? `开箱中 ${Math.round(c.progress * 100)}%`
          : c.tier === 'rare'
          ? '🎁 靠近开珍稀箱'
          : '🎁 靠近开箱';
      this._drawLabelPill(ctx, 0, -29, label, c.tier === 'rare' ? '#FFF1B8' : 'rgba(255, 250, 236, 0.94)');
    }

    ctx.restore();
  }

  _drawLabelPill(ctx, x, y, text, bg = 'rgba(255, 250, 236, 0.94)', textColor = INK) {
    ctx.save();
    ctx.font = '800 11px "PingFang SC","Microsoft YaHei",sans-serif';
    const tw = ctx.measureText(text).width;
    const pw = tw + 14;
    const ph = 20;
    ctx.fillStyle = bg;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(x - pw / 2, y - ph / 2, pw, ph, 10);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = textColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y + 0.5);
    ctx.restore();
  }

  _drawShrine(ctx, s, nowSec) {
    ctx.save();
    ctx.translate(s.x, s.y);

    if (s.lit) {
      const grad = ctx.createRadialGradient(0, -14, 4, 0, -14, 72);
      grad.addColorStop(0, 'rgba(134, 245, 210, 0.45)');
      grad.addColorStop(1, 'rgba(134, 245, 210, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, -14, 72, 0, Math.PI * 2);
      ctx.fill();
    } else if (s.progress > 0) {
      ctx.strokeStyle = '#7FEBC6';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, 36, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * s.progress);
      ctx.stroke();
    }

    ctx.fillStyle = 'rgba(40, 30, 22, 0.2)';
    ctx.beginPath();
    ctx.ellipse(0, 14, 20, 9, 0, 0, Math.PI * 2);
    ctx.fill();

    // 石灯柱
    ctx.fillStyle = '#B7B8AE';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-14, 2, 28, 12, 4);
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.roundRect(-8, -14, 16, 18, 3);
    ctx.fill();
    ctx.stroke();

    // 灯笼火芯
    ctx.fillStyle = s.lit ? '#9FFCE0' : '#707872';
    ctx.beginPath();
    ctx.arc(0, -18, 8 + (s.lit ? Math.sin(nowSec * 5) * 1.2 : 0), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 尖顶石帽
    ctx.fillStyle = '#8F9689';
    ctx.beginPath();
    ctx.moveTo(-16, -24);
    ctx.lineTo(0, -36);
    ctx.lineTo(16, -24);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (!s.lit) {
      this._drawLabelPill(ctx, 0, -47, s.progress > 0 ? `点亮中 ${Math.round(s.progress * 100)}%` : '✨ 祭坛·靠近回血', '#E8FFF6');
    }

    ctx.restore();
  }

  _drawPortal(ctx, portal, nowSec) {
    ctx.save();
    ctx.translate(portal.x, portal.y);

    const pulse = 1 + Math.sin(nowSec * 3.2) * 0.06;
    const grad = ctx.createRadialGradient(0, 0, 10, 0, 0, portal.radius * 1.5);
    grad.addColorStop(0, 'rgba(255, 244, 178, 0.8)');
    grad.addColorStop(0.55, 'rgba(130, 232, 186, 0.42)');
    grad.addColorStop(1, 'rgba(130, 232, 186, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, portal.radius * 1.5 * pulse, 0, Math.PI * 2);
    ctx.fill();

    // 旋转花瓣法阵
    ctx.save();
    ctx.rotate(nowSec * 0.75);
    ctx.strokeStyle = '#FFF5C4';
    ctx.lineWidth = 2.8;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.arc(0, 0, portal.radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      ctx.save();
      ctx.rotate(ang);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 224, 122, 0.8)' : 'rgba(255, 176, 188, 0.8)';
      ctx.beginPath();
      ctx.ellipse(portal.radius * 0.76, 0, 11, 5.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    // 撤离读条进度环
    if (portal.progress > 0) {
      ctx.strokeStyle = '#FFB838';
      ctx.lineWidth = 6.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, portal.radius + 7, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * portal.progress);
      ctx.stroke();
    }

    // 清晰浮标胶囊
    const label = portal.progress > 0
      ? `✨ 安全撤离中 ${Math.round(portal.progress * 100)}%`
      : '🌸 归途花阵 · 站进光圈带宝撤离';
    this._drawLabelPill(ctx, 0, -portal.radius - 18, label, '#FFE996');

    ctx.restore();
  }

  _drawPickups(ctx, pickups, camX, camY, w, h, nowSec) {
    for (const it of pickups) {
      if (!this._inView(it.x, it.y, 20, camX, camY, w, h)) continue;
      const bob = Math.sin(nowSec * 5 + it.x * 0.1) * 2;
      ctx.save();
      ctx.translate(it.x, it.y + bob);

      if (it.type === 'exp') {
        ctx.fillStyle = '#7CECD0';
        ctx.strokeStyle = '#246B62';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(0, -6.5);
        ctx.lineTo(5.5, 0);
        ctx.lineTo(0, 6.5);
        ctx.lineTo(-5.5, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#E8FFF9';
        ctx.beginPath();
        ctx.arc(-1.5, -1.5, 1.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (it.type === 'coin') {
        ctx.fillStyle = '#FFD04B';
        ctx.strokeStyle = '#996418';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(0, 0, 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#FFF6C9';
        ctx.beginPath();
        ctx.arc(-2, -2, 1.8, 0, Math.PI * 2);
        ctx.fill();
      } else if (it.type === 'berry') {
        ctx.fillStyle = '#F06575';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(0, 1, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#6BC46D';
        ctx.beginPath();
        ctx.ellipse(2, -6, 4.5, 2.2, -0.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  _drawPlayer(ctx, p, nowSec, scale = 1, isCamp = false, foxForm = null) {
    const form = foxForm || FOX_FORMS[0];
    const fp = form.palette;

    ctx.save();
    ctx.translate(p.x, p.y);

    // 提灯柔光光环（高阶形态光环更璀璨）
    const glowR = (isCamp ? 84 : 104) + (form.tier - 1) * 8;
    const glow = ctx.createRadialGradient(0, 0, 8, 0, 0, glowR * Math.max(1, scale * 0.8));
    glow.addColorStop(0, fp.glow || 'rgba(255, 232, 148, 0.36)');
    glow.addColorStop(1, 'rgba(255, 232, 148, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, glowR * Math.max(1, scale * 0.8), 0, Math.PI * 2);
    ctx.fill();

    ctx.scale(scale, scale);

    // 五阶星穹狐神专属：脚下旋转微光星阵
    if (form.halo) {
      ctx.save();
      ctx.translate(0, 15);
      ctx.scale(1, 0.45);
      ctx.rotate(nowSec * 0.9);
      ctx.strokeStyle = 'rgba(154, 244, 255, 0.72)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, 26, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // 脚底阴影
    ctx.fillStyle = 'rgba(42, 32, 24, 0.24)';
    ctx.beginPath();
    ctx.ellipse(0, 17, 17, 6.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // 无敌帧柔和闪烁
    if (p.invuln > 0 && Math.floor(nowSec * 18) % 2 === 0 && p.dashActive <= 0) {
      ctx.globalAlpha = 0.62;
    }

    const dirSign = p.facingX < -0.1 ? -1 : 1;
    const moving = !isCamp && Math.abs(Math.sin(p.walkCycle)) > 0.01;
    const hop = isCamp ? Math.sin(nowSec * 2.2) * 1.2 : Math.abs(Math.sin(p.walkCycle)) * 4.5;
    const breathe = 1 + Math.sin(nowSec * 2.6) * 0.018;
    ctx.translate(0, -hop);
    ctx.scale(dirSign, 1);

    const hurt = p.hurtFlash > 0;
    const furMain = hurt ? '#FFD4CC' : fp.furMain;
    const furDark = hurt ? '#F5B4A8' : fp.furDark;
    const cream = fp.furTip || '#FFF6E6';

    // ===== 1. 进化蓬松尾巴（1阶~3阶单尾 / 4阶双尾 / 5阶星辉五尾扇！） =====
    const tailCount = form.tails || 1;
    const baseSway = Math.sin(nowSec * (isCamp ? 2.4 : 6.5) + p.walkCycle * 0.5) * (isCamp ? 0.14 : 0.22);
    const drawSingleTail = (ox, oy, rot, s = 1, alpha = 1) => {
      ctx.save();
      ctx.globalAlpha *= alpha;
      ctx.translate(ox, oy);
      ctx.rotate(rot);
      ctx.scale(s, s);
      const tailGrad = ctx.createLinearGradient(0, 0, -32, 0);
      tailGrad.addColorStop(0, furDark);
      tailGrad.addColorStop(0.6, furMain);
      tailGrad.addColorStop(1, cream);
      ctx.fillStyle = tailGrad;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      ctx.moveTo(2, 2);
      ctx.bezierCurveTo(-8, 12, -30, 12, -36, 0);
      ctx.bezierCurveTo(-32, -12, -10, -14, 2, -4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // 尾尖绒毛
      ctx.fillStyle = cream;
      ctx.beginPath();
      ctx.moveTo(-26, 7.5);
      ctx.bezierCurveTo(-31, 7, -36, 4, -36, 0);
      ctx.bezierCurveTo(-35, -5, -31, -8, -26, -8.5);
      ctx.quadraticCurveTo(-22, 0, -26, 7.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };

    if (tailCount >= 5) {
      // 五阶星穹狐神：背后灿烂展开的五道星辉幻尾！
      const fanAngles = [-1.85, -1.25, -0.68, -2.35, -0.15];
      fanAngles.forEach((a, idx) => {
        const wv = Math.sin(nowSec * 3.1 + idx * 1.1) * 0.1;
        drawSingleTail(-5, 6, a + wv, idx < 3 ? 0.96 : 0.85, idx >= 3 ? 0.86 : 1);
      });
    } else if (tailCount === 2) {
      // 四阶绯樱双尾仙狐：蓬松双尾优雅分叉摇曳！
      drawSingleTail(-9, 6, -1.28 + baseSway * 0.9, 0.94, 0.96);
      drawSingleTail(-8, 9, -0.45 + baseSway * 1.1, 1.0, 1);
    } else {
      drawSingleTail(-9, 8, -0.75 + baseSway, 1.0, 1);
    }

    // ===== 2. 小短腿（走路时交替） =====
    const legSwing = moving ? Math.sin(p.walkCycle) * 3 : 0;
    ctx.fillStyle = '#5A3A2A';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(-7 + legSwing, 10, 6, 7, 3);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.roundRect(2 - legSwing, 10, 6, 7, 3);
    ctx.fill();
    ctx.stroke();

    // ===== 3. 森林巡林斗篷 / 仙袍（随阶位换色与鎏金滚边） =====
    ctx.save();
    ctx.scale(1, breathe);
    ctx.fillStyle = hurt ? '#FFB8B0' : fp.cloak;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-12, 13);
    ctx.quadraticCurveTo(-14, 1, -7, -4);
    ctx.lineTo(8, -4);
    ctx.quadraticCurveTo(14, 1, 12, 13);
    ctx.quadraticCurveTo(0, 16, -12, 13);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // 高阶斗篷底部鎏金饰边
    if (form.tier >= 2) {
      ctx.strokeStyle = fp.scarf;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(-10, 11.5);
      ctx.quadraticCurveTo(0, 14.2, 10, 11.5);
      ctx.stroke();
    }
    // 斗篷高光
    ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.beginPath();
    ctx.moveTo(-9, 10);
    ctx.quadraticCurveTo(-10, 2, -5, -1);
    ctx.lineTo(-3, -1);
    ctx.quadraticCurveTo(-6, 4, -5, 11);
    ctx.closePath();
    ctx.fill();
    // 奶油色肚皮
    ctx.fillStyle = '#FFF6E6';
    ctx.beginPath();
    ctx.ellipse(1, 7, 5, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // ===== 4. 围巾（随风飘动） =====
    const scarfWave = Math.sin(nowSec * 7) * 1.8;
    ctx.fillStyle = fp.scarf;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-7, -1);
    ctx.quadraticCurveTo(-15, 2 + scarfWave, -18, 7 + scarfWave);
    ctx.lineTo(-13, 8 + scarfWave * 0.6);
    ctx.quadraticCurveTo(-10, 4, -5, 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.roundRect(-10, -5, 20, 7, 3.5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#E39A2B';
    ctx.beginPath();
    ctx.arc(5, -1.5, 1.6, 0, Math.PI * 2);
    ctx.fill();

    // ===== 5. 大狐耳（随阶位配色耳尖） =====
    const earTwitch = Math.sin(nowSec * 1.3) > 0.96 ? -0.15 : 0;
    const drawEar = (side) => {
      ctx.save();
      ctx.translate(side * 7.5, -19);
      ctx.rotate(side * (0.28 + (side > 0 ? earTwitch : 0)));
      ctx.fillStyle = furMain;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-6, 4);
      ctx.quadraticCurveTo(-5, -9, 0, -15);
      ctx.quadraticCurveTo(5, -9, 6, 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // 深色/星蓝耳尖
      ctx.fillStyle = fp.earTip || '#3B2A22';
      ctx.beginPath();
      ctx.moveTo(-2.6, -9);
      ctx.quadraticCurveTo(0, -11.5, 2.6, -9);
      ctx.lineTo(0, -15);
      ctx.closePath();
      ctx.fill();
      // 粉色内耳
      ctx.fillStyle = form.tier === 5 ? '#CBEFFF' : '#FFCDB5';
      ctx.beginPath();
      ctx.moveTo(-3, 2);
      ctx.quadraticCurveTo(-2.5, -5, 0, -8);
      ctx.quadraticCurveTo(2.5, -5, 3, 2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };
    drawEar(-1);
    drawEar(1);

    // ===== 6. 圆润狐狸头（两侧绒毛脸颊） =====
    ctx.fillStyle = furMain;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-14, -10);
    ctx.quadraticCurveTo(-15, -22, 0, -23);
    ctx.quadraticCurveTo(15, -22, 14, -10);
    ctx.lineTo(17, -6);
    ctx.lineTo(12, -4.5);
    ctx.quadraticCurveTo(6, 0, 0, 0);
    ctx.quadraticCurveTo(-6, 0, -12, -4.5);
    ctx.lineTo(-17, -6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 额头高光
    ctx.fillStyle = 'rgba(255, 232, 200, 0.5)';
    ctx.beginPath();
    ctx.ellipse(-3, -18, 5, 2.4, -0.2, 0, Math.PI * 2);
    ctx.fill();

    // 奶油白口鼻面罩
    ctx.fillStyle = '#FFF7EA';
    ctx.beginPath();
    ctx.moveTo(-11, -6);
    ctx.quadraticCurveTo(-6, -13, 0, -9.5);
    ctx.quadraticCurveTo(6, -13, 11, -6);
    ctx.quadraticCurveTo(6, -0.5, 0, -0.5);
    ctx.quadraticCurveTo(-6, -0.5, -11, -6);
    ctx.closePath();
    ctx.fill();

    // ===== 7. 亮晶晶大眼睛（会眨眼） =====
    const blinkPhase = (nowSec + (p.x || 0) * 0.001) % 3.8;
    const blinking = blinkPhase > 3.65;
    if (blinking) {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-8, -12);
      ctx.quadraticCurveTo(-5.5, -10, -3, -12);
      ctx.moveTo(3.5, -12);
      ctx.quadraticCurveTo(6, -10, 8.5, -12);
      ctx.stroke();
    } else {
      ctx.fillStyle = '#2B1D17';
      ctx.beginPath();
      ctx.ellipse(-5.5, -12.5, 2.9, 3.5, 0, 0, Math.PI * 2);
      ctx.ellipse(6, -12.5, 2.9, 3.5, 0, 0, Math.PI * 2);
      ctx.fill();
      // 虹膜反光（随高阶形态呈现琥珀/月青/樱粉/星蓝美瞳！）
      ctx.fillStyle =
        form.tier === 5 ? '#58C4F6' : form.tier === 4 ? '#E66795' : form.tier === 3 ? '#4AC6B7' : '#8A4A1E';
      ctx.beginPath();
      ctx.ellipse(-5.5, -11.4, 1.8, 1.4, 0, 0, Math.PI * 2);
      ctx.ellipse(6, -11.4, 1.8, 1.4, 0, 0, Math.PI * 2);
      ctx.fill();
      // 双高光
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(-4.4, -14, 1.2, 0, Math.PI * 2);
      ctx.arc(7.1, -14, 1.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(-6.4, -11, 0.6, 0, Math.PI * 2);
      ctx.arc(5.1, -11, 0.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // 腮红
    ctx.fillStyle = 'rgba(247, 128, 128, 0.5)';
    ctx.beginPath();
    ctx.ellipse(-9.5, -7, 2.6, 1.5, 0, 0, Math.PI * 2);
    ctx.ellipse(10, -7, 2.6, 1.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // 小黑鼻 + 微笑嘴
    ctx.fillStyle = '#2B1D17';
    ctx.beginPath();
    ctx.ellipse(0.3, -6.6, 1.9, 1.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-2.2, -4.2);
    ctx.quadraticCurveTo(-1, -3, 0.3, -4.4);
    ctx.quadraticCurveTo(1.6, -3, 2.8, -4.2);
    ctx.stroke();

    // ===== 8. 进阶头饰 / 额纹 / 星环光冕（越进化越华丽！） =====
    if (form.headgear === 'maple_leaf') {
      // 二阶：耳侧红金枫叶饰
      ctx.save();
      ctx.translate(8.5, -21);
      ctx.rotate(0.4);
      ctx.fillStyle = '#E85D32';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(0, -6);
      ctx.lineTo(4.5, -1);
      ctx.lineTo(2, 3);
      ctx.lineTo(0, 1);
      ctx.lineTo(-2, 3);
      ctx.lineTo(-4.5, -1);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    } else if (form.headgear === 'crescent') {
      // 三阶：额间发光弯月印记
      ctx.save();
      ctx.translate(0.5, -17.5);
      ctx.fillStyle = '#9CFCE4';
      ctx.strokeStyle = '#1E5B5A';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, 3.2, 0.3, Math.PI * 1.7);
      ctx.quadraticCurveTo(-1.2, 0, 2.9, 0.9);
      ctx.fill();
      ctx.restore();
    } else if (form.headgear === 'sakura_crown') {
      // 四阶：三朵精致绯樱花冠
      const drawBlossom = (bx, by, br) => {
        ctx.save();
        ctx.translate(bx, by);
        ctx.fillStyle = '#FF9EC0';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1;
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2;
          ctx.beginPath();
          ctx.arc(Math.cos(a) * br, Math.sin(a) * br, br * 0.72, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.fillStyle = '#FFF2A6';
        ctx.beginPath();
        ctx.arc(0, 0, br * 0.55, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      };
      drawBlossom(-5.5, -22, 2.5);
      drawBlossom(5.5, -22, 2.5);
      drawBlossom(0, -24, 3.1);
    } else if (form.headgear === 'star_halo') {
      // 五阶：悬浮旋转金色星环光冕 + 璀璨星芒！
      const floatY = Math.sin(nowSec * 3.4) * 1.8;
      ctx.save();
      ctx.translate(0, -34 + floatY);
      ctx.strokeStyle = '#FFE47A';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(0, 0, 12, 3.6, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#9EF7FF';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.ellipse(0, 0, 14.5, 4.6, 0, 0, Math.PI * 2);
      ctx.stroke();
      // 额前悬浮小星芒
      ctx.fillStyle = '#FFF8CC';
      ctx.beginPath();
      ctx.moveTo(0, -6.5);
      ctx.lineTo(1.8, -1.5);
      ctx.lineTo(6.5, 0);
      ctx.lineTo(1.8, 1.5);
      ctx.lineTo(0, 6.5);
      ctx.lineTo(-1.8, 1.5);
      ctx.lineTo(-6.5, 0);
      ctx.lineTo(-1.8, -1.5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // ===== 9. 手中摇曳的微光提灯（颜色随进化阶位变化） =====
    const lanternSwing = Math.sin(nowSec * (isCamp ? 2.2 : 4.5)) * 0.22;
    ctx.save();
    ctx.translate(11, 2);
    ctx.rotate(lanternSwing);
    ctx.strokeStyle = '#6E4B32';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(8, -4);
    ctx.stroke();
    const lg = ctx.createRadialGradient(9, 6, 1, 9, 6, 18);
    lg.addColorStop(0, fp.glow || 'rgba(255, 240, 160, 0.85)');
    lg.addColorStop(1, 'rgba(255, 220, 120, 0)');
    ctx.fillStyle = lg;
    ctx.beginPath();
    ctx.arc(9, 6, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(9, -1.5, 2.2, Math.PI, 0);
    ctx.stroke();
    ctx.fillStyle = form.tier >= 5 ? '#4A6FA5' : '#7A4E2E';
    ctx.beginPath();
    ctx.roundRect(5, -0.5, 8, 2.8, 1.2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = fp.lantern || '#FFE47A';
    ctx.beginPath();
    ctx.roundRect(5.5, 2, 7, 9, 3);
    ctx.fill();
    ctx.stroke();
    const flick = 1 + Math.sin(nowSec * 12) * 0.12;
    ctx.fillStyle = '#FFFDF0';
    ctx.beginPath();
    ctx.ellipse(9, 6.5, 1.8 * flick, 2.6 * flick, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = form.tier >= 5 ? '#4A6FA5' : '#7A4E2E';
    ctx.beginPath();
    ctx.roundRect(5, 10.5, 8, 2.4, 1.2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 高阶形态专属：周身环绕微光星尘 / 樱花瓣
    if (form.tier >= 3) {
      for (let i = 0; i < (form.tier >= 5 ? 5 : 3); i++) {
        const a = nowSec * 1.9 + (i / (form.tier >= 5 ? 5 : 3)) * Math.PI * 2;
        const rx = Math.cos(a) * 24;
        const ry = Math.sin(a) * 14 - 8;
        ctx.fillStyle = fp.trailColor;
        ctx.globalAlpha = 0.78;
        ctx.beginPath();
        ctx.arc(rx, ry, form.tier >= 5 ? 2.1 : 1.7, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    ctx.restore();

    // 护盾光环（不随缩放镜像）
    if (p.shield > 0) {
      ctx.strokeStyle = 'rgba(126, 232, 240, 0.85)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(p.x, p.y - 4 * scale, (27 + Math.sin(nowSec * 5) * 1.5) * scale, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  _drawAutoAimTarget(ctx, engine, nowSec) {
    const p = engine.player;
    let best = null;
    let bestD2 = 420 * 420;
    const pool = engine.boss && !engine.boss.dead ? [...engine.enemies, engine.boss] : engine.enemies;
    for (const e of pool) {
      const d2 = (e.x - p.x) ** 2 + (e.y - p.y) ** 2;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = e;
      }
    }
    if (!best) return;
    const r = (best.radius || 14) + 9;
    ctx.save();
    ctx.translate(best.x, best.y);
    ctx.rotate(nowSec * 2.2);
    ctx.strokeStyle = 'rgba(255, 214, 92, 0.9)';
    ctx.lineWidth = 2.2;
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(0, 0, r, a + 0.2, a + Math.PI / 2 - 0.2);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawMoveGuide(ctx, engine, nowSec, isWide) {
    const p = engine.player;
    const alpha = clampNum(1 - (engine.tutorialMovedDist || 0) / 75, 0, 1);
    if (alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(p.x, p.y + 58);

    // 四向小箭头环绕脚下
    const bounce = Math.sin(nowSec * 5) * 3;
    ctx.fillStyle = 'rgba(255, 248, 220, 0.95)';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.8;
    const arrows = [
      [0, -104 - bounce, 0],
      [0, 14 + bounce, Math.PI],
      [-56 - bounce, -44, -Math.PI / 2],
      [56 + bounce, -44, Math.PI / 2],
    ];
    for (const [ax, ay, rot] of arrows) {
      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(rot);
      ctx.beginPath();
      ctx.moveTo(0, -8);
      ctx.lineTo(8, 4);
      ctx.lineTo(-8, 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    const text = isWide ? '⌨️ 按 WASD / 方向键 移动' : '👆 按住屏幕拖动 移动';
    this._drawLabelPill(ctx, 0, 34, text, '#FFF3C4');
    this._drawLabelPill(ctx, 0, 58, '✨ 会自动瞄准射击，专心走位！', 'rgba(255, 250, 236, 0.95)');
    ctx.restore();
  }

  _drawOrbitingSkills(ctx, engine, nowSec) {
    const p = engine.player;
    const petalLv = p.skills.petal_orbit || 0;
    if (petalLv > 0) {
      const evolved = petalLv >= 5;
      const count = evolved ? 6 : petalLv >= 4 ? 4 : petalLv >= 2 ? 3 : 2;
      const orbitR = evolved ? 98 : petalLv >= 3 ? 84 : 70;
      for (let i = 0; i < count; i++) {
        const ang = engine.petalAngle + (i / count) * Math.PI * 2;
        const bx = p.x + Math.cos(ang) * orbitR;
        const by = p.y + Math.sin(ang) * orbitR;

        ctx.save();
        ctx.translate(bx, by);
        ctx.rotate(ang * 2.2);
        const s = evolved ? 1.25 : 1.0;
        ctx.scale(s, s);
        for (let k = 0; k < 5; k++) {
          ctx.rotate((Math.PI * 2) / 5);
          ctx.fillStyle = evolved ? '#FF6B8A' : '#F89BB0';
          ctx.strokeStyle = INK;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.ellipse(6.5, 0, 5.8, 3.3, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.fillStyle = '#FFF3B0';
        ctx.beginPath();
        ctx.arc(0, 0, 3.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    const wispLv = p.skills.sun_wisp || 0;
    if (wispLv > 0) {
      const wispCount = wispLv >= 5 ? 2 : 1;
      for (let i = 0; i < wispCount; i++) {
        const ang = engine.wispAngle + i * Math.PI;
        const wx = p.x + Math.cos(ang) * 44;
        const wy = p.y + Math.sin(ang) * 44 + Math.sin(nowSec * 6 + i) * 3;
        ctx.save();
        ctx.translate(wx, wy);
        ctx.fillStyle = 'rgba(255, 198, 86, 0.32)';
        ctx.beginPath();
        ctx.arc(0, 0, 15, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFB648';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(0, 0, 8.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#FFFCE6';
        ctx.beginPath();
        ctx.arc(-2, -2, 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  _drawEnemy(ctx, e, nowSec = 0) {
    ctx.save();
    ctx.translate(e.x, e.y);

    // 脚底影
    ctx.fillStyle = 'rgba(35, 30, 26, 0.2)';
    ctx.beginPath();
    ctx.ellipse(0, e.radius * 0.78, e.radius * 0.85, e.radius * 0.4, 0, 0, Math.PI * 2);
    ctx.fill();

    const hop = Math.abs(Math.sin(e.hopPhase)) * 3.5;
    const sx = 1 + e.squash * 0.32;
    const sy = 1 - e.squash * 0.24;
    ctx.translate(0, -hop);
    ctx.scale(sx, sy);

    const fillCol = e.hitFlash > 0 ? '#FFFFFF' : e.slowTimer > 0 ? '#7CCFE0' : e.color;
    ctx.fillStyle = fillCol;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;

    if (e.typeId === 'slime') {
      ctx.beginPath();
      ctx.arc(0, 2, e.radius, Math.PI, 0);
      ctx.quadraticCurveTo(e.radius, e.radius * 0.72, 0, e.radius * 0.72);
      ctx.quadraticCurveTo(-e.radius, e.radius * 0.72, -e.radius, 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#6BAE5D';
      ctx.beginPath();
      ctx.moveTo(0, -e.radius + 2);
      ctx.lineTo(2, -e.radius - 6);
      ctx.stroke();
    } else if (e.typeId === 'puff') {
      ctx.beginPath();
      ctx.arc(0, 0, e.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = e.hitFlash > 0 ? '#FFF' : e.belly;
      ctx.beginPath();
      ctx.arc(-4, -5, 3, 0, Math.PI * 2);
      ctx.arc(5, -3, 2.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (e.typeId === 'beetle') {
      ctx.beginPath();
      ctx.ellipse(0, 0, e.radius * 1.08, e.radius * 0.86, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = e.belly;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, -2, e.radius * 0.56, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    } else if (e.typeId === 'acorn_imp') {
      ctx.beginPath();
      ctx.arc(0, 2, e.radius * 0.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#6E462C';
      ctx.beginPath();
      ctx.arc(0, -3, e.radius * 1.02, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (e.typeId === 'sakura_spirit') {
      // 绯樱灵蝶：扇动粉樱蝶翼
      const flap = Math.sin(nowSec * 14 + e.hopPhase) * 0.3;
      ctx.fillStyle = e.hitFlash > 0 ? '#FFF' : e.belly;
      ctx.save();
      ctx.rotate(-0.2 + flap);
      ctx.beginPath();
      ctx.ellipse(-e.radius * 0.85, -3, 11, 7, -0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      ctx.save();
      ctx.rotate(0.2 - flap);
      ctx.beginPath();
      ctx.ellipse(e.radius * 0.85, -3, 11, 7, 0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = fillCol;
      ctx.beginPath();
      ctx.arc(0, 0, e.radius * 0.78, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (e.typeId === 'petal_golem') {
      // 云岫花傀：厚实圆石身 + 头顶绯樱花冠
      ctx.beginPath();
      ctx.roundRect(-e.radius, -e.radius * 0.88, e.radius * 2, e.radius * 1.76, 12);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FFB6CE';
      ctx.beginPath();
      ctx.arc(-6, -e.radius * 0.88, 5, 0, Math.PI * 2);
      ctx.arc(6, -e.radius * 0.88, 5, 0, Math.PI * 2);
      ctx.arc(0, -e.radius * 1.02, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (e.typeId === 'frost_wisp') {
      // 星霜雪灵：菱形悬浮冰晶精灵
      ctx.beginPath();
      ctx.moveTo(0, -e.radius * 1.15);
      ctx.lineTo(e.radius * 0.95, 0);
      ctx.lineTo(0, e.radius * 1.1);
      ctx.lineTo(-e.radius * 0.95, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#E8FCFF';
      ctx.beginPath();
      ctx.arc(0, -2, e.radius * 0.38, 0, Math.PI * 2);
      ctx.fill();
    } else if (e.typeId === 'star_knight') {
      // 星穹晶卫：菱甲护盾 + 金色头角
      ctx.beginPath();
      ctx.arc(0, 0, e.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = e.belly;
      ctx.beginPath();
      ctx.moveTo(-12, -e.radius + 4);
      ctx.lineTo(-6, -e.radius - 9);
      ctx.lineTo(0, -e.radius + 1);
      ctx.lineTo(6, -e.radius - 9);
      ctx.lineTo(12, -e.radius + 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      // 夜雾小枭
      ctx.beginPath();
      ctx.ellipse(0, 0, e.radius * 0.95, e.radius * 0.88, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = e.belly;
      ctx.beginPath();
      ctx.ellipse(-e.radius * 0.9, 0, 7, 4.5, -0.4, 0, Math.PI * 2);
      ctx.ellipse(e.radius * 0.9, 0, 7, 4.5, 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // 呆萌小眼睛
    ctx.fillStyle = e.typeId === 'star_knight' ? '#FFF5C2' : INK;
    ctx.beginPath();
    ctx.arc(-4.5, 0, 2.1, 0, Math.PI * 2);
    ctx.arc(4.5, 0, 2.1, 0, Math.PI * 2);
    ctx.fill();

    // 受伤时显示迷你血条
    if (e.hp < e.maxHp) {
      const bw = e.radius * 1.7;
      ctx.fillStyle = 'rgba(40, 30, 25, 0.45)';
      ctx.fillRect(-bw / 2, -e.radius - 11, bw, 4);
      ctx.fillStyle = '#F2796B';
      ctx.fillRect(-bw / 2, -e.radius - 11, bw * Math.max(0, e.hp / e.maxHp), 4);
    }

    ctx.restore();
  }

  _drawBossChargeTelegraph(ctx, b) {
    ctx.save();
    ctx.strokeStyle = 'rgba(242, 107, 92, 0.72)';
    ctx.lineWidth = 22;
    ctx.lineCap = 'round';
    ctx.setLineDash([14, 12]);
    ctx.beginPath();
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(b.x + b.chargeDirX * 260, b.y + b.chargeDirY * 260);
    ctx.stroke();
    ctx.restore();
  }

  _drawBoss(ctx, b, nowSec) {
    ctx.save();
    ctx.translate(b.x, b.y);

    // 领主光环
    ctx.strokeStyle = b.accent;
    ctx.lineWidth = 3;
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.arc(0, 6, b.radius + 9 + Math.sin(nowSec * 4) * 3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;

    ctx.fillStyle = 'rgba(30, 25, 20, 0.28)';
    ctx.beginPath();
    ctx.ellipse(0, b.radius * 0.8, b.radius * 0.95, b.radius * 0.44, 0, 0, Math.PI * 2);
    ctx.fill();

    const hop = Math.abs(Math.sin(b.hopPhase)) * 5;
    ctx.translate(0, -hop);
    ctx.scale(1 + b.squash * 0.2, 1 - b.squash * 0.16);

    // 第四/五章羽翼领主专属华丽双翼
    if (b.id === 'sakura_empress' || b.id === 'celestial_phoenix') {
      const flap = Math.sin(nowSec * 6.5) * 0.18;
      const wingCol = b.id === 'sakura_empress' ? '#FFB5CE' : '#8CEEFF';
      ctx.fillStyle = wingCol;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6;
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.scale(side, 1);
        ctx.rotate(flap);
        ctx.beginPath();
        ctx.ellipse(b.radius * 1.12, -10, 34, 20, -0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(b.radius * 0.92, 16, 22, 13, 0.35, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // 领主本体
    ctx.fillStyle = b.hitFlash > 0 ? '#FFFFFF' : b.slowTimer > 0 ? '#7CCFE0' : b.color;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, b.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 冠冕/鹿角装饰
    ctx.fillStyle = b.accent;
    ctx.beginPath();
    ctx.moveTo(-24, -b.radius + 10);
    ctx.lineTo(-14, -b.radius - 18);
    ctx.lineTo(-2, -b.radius + 2);
    ctx.lineTo(14, -b.radius - 18);
    ctx.lineTo(24, -b.radius + 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 威严又带绘本感的发光双眼
    ctx.fillStyle = '#FFF5C2';
    ctx.beginPath();
    ctx.ellipse(-14, -4, 7.5, 5.5, 0.15, 0, Math.PI * 2);
    ctx.ellipse(14, -4, 7.5, 5.5, -0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(-13, -4, 3, 0, Math.PI * 2);
    ctx.arc(13, -4, 3, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  _drawProjectiles(ctx, projectiles) {
    for (const pr of projectiles) {
      ctx.save();
      ctx.translate(pr.x, pr.y);
      if (pr.kind === 'bolt') {
        ctx.fillStyle = 'rgba(255, 224, 102, 0.35)';
        ctx.beginPath();
        ctx.arc(0, 0, pr.radius * 1.9, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = pr.color;
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(0, 0, pr.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#FFFDF0';
        ctx.beginPath();
        ctx.arc(-1.5, -1.5, pr.radius * 0.42, 0, Math.PI * 2);
        ctx.fill();
      } else if (pr.kind === 'gale') {
        ctx.rotate(pr.angle);
        ctx.strokeStyle = pr.color;
        ctx.lineWidth = pr.evolved ? 7 : 5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(-4, 0, pr.radius, -Math.PI * 0.42, Math.PI * 0.42);
        ctx.stroke();
        ctx.strokeStyle = '#EEFFF0';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(-2, 0, pr.radius * 0.85, -Math.PI * 0.34, Math.PI * 0.34);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  _drawEnemyBullets(ctx, bullets) {
    for (const b of bullets) {
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.fillStyle = '#F26B5C';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(0, 0, b.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FFE3CC';
      ctx.beginPath();
      ctx.arc(-2, -2, 2.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  _drawBeams(ctx, beams) {
    for (const bm of beams) {
      const alpha = bm.life / bm.maxLife;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = bm.color;
      ctx.lineWidth = bm.width * 1.9;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(bm.x1, bm.y1);
      ctx.lineTo(bm.x2, bm.y2);
      ctx.stroke();

      ctx.strokeStyle = '#FFFBE6';
      ctx.lineWidth = bm.width * 0.7;
      ctx.beginPath();
      ctx.moveTo(bm.x1, bm.y1);
      ctx.lineTo(bm.x2, bm.y2);
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawLightning(ctx, bolts) {
    for (const lt of bolts) {
      const alpha = lt.life / lt.maxLife;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = lt.color;
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(lt.x + 8, lt.y - 165);
      ctx.lineTo(lt.x - 12, lt.y - 110);
      ctx.lineTo(lt.x + 11, lt.y - 62);
      ctx.lineTo(lt.x - 6, lt.y - 24);
      ctx.lineTo(lt.x, lt.y);
      ctx.stroke();

      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawFxRings(ctx, rings) {
    for (const rg of rings) {
      const t = 1 - rg.life / rg.maxLife;
      const r = rg.r + (rg.maxR - rg.r) * t;
      ctx.save();
      ctx.globalAlpha = rg.alpha * (1 - t);
      ctx.strokeStyle = rg.color;
      ctx.lineWidth = 4.5 * (1 - t * 0.5);
      ctx.beginPath();
      ctx.arc(rg.x, rg.y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawParticles(ctx, particles) {
    for (const pt of particles) {
      const alpha = clampNum(pt.life / pt.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r * alpha, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  _drawAmbientMotes(ctx, motes, pal, camX, camY, w, h, nowSec, biomeId = 'meadow') {
    for (const m of motes) {
      if (!this._inView(m.x, m.y, 24, camX, camY, w, h)) continue;
      const alpha = 0.5 + Math.sin(nowSec * 2.5 + m.phase) * 0.34;
      ctx.save();
      ctx.translate(m.x, m.y);
      ctx.globalAlpha = alpha;

      if (biomeId === 'sakura') {
        // 旋转飘舞的绯樱花瓣！
        ctx.rotate(nowSec * 1.4 + m.phase);
        ctx.fillStyle = m.size > 3.2 ? '#FF9CBE' : '#FFD6E6';
        ctx.beginPath();
        ctx.ellipse(0, 0, m.size * 1.55, m.size * 0.85, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (biomeId === 'maple') {
        // 轻旋飘落的枫叶
        ctx.rotate(nowSec * 1.1 + m.phase);
        ctx.fillStyle = m.size > 3.2 ? '#E86C3A' : '#F6A84C';
        ctx.beginPath();
        ctx.moveTo(0, -m.size * 1.5);
        ctx.lineTo(m.size * 1.2, 0);
        ctx.lineTo(0, m.size * 1.5);
        ctx.lineTo(-m.size * 1.2, 0);
        ctx.closePath();
        ctx.fill();
      } else if (biomeId === 'aurora') {
        // 闪烁四角星辉与飘雪
        ctx.fillStyle = m.size > 3.3 ? '#A6F4FF' : '#FFFFFF';
        const s = m.size * 1.2;
        ctx.beginPath();
        ctx.moveTo(0, -s * 1.3);
        ctx.lineTo(s * 0.35, -s * 0.35);
        ctx.lineTo(s * 1.3, 0);
        ctx.lineTo(s * 0.35, s * 0.35);
        ctx.lineTo(0, s * 1.3);
        ctx.lineTo(-s * 0.35, s * 0.35);
        ctx.lineTo(-s * 1.3, 0);
        ctx.lineTo(-s * 0.35, -s * 0.35);
        ctx.closePath();
        ctx.fill();
      } else if (biomeId === 'moonlake') {
        // 带光晕的萤火虫
        ctx.fillStyle = 'rgba(138, 255, 224, 0.35)';
        ctx.beginPath();
        ctx.arc(0, 0, m.size * 2.1, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#D8FFF4';
        ctx.beginPath();
        ctx.arc(0, 0, m.size * 0.85, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = pal.particleColor;
        ctx.beginPath();
        ctx.arc(0, 0, m.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  _drawFloatingTexts(ctx, texts) {
    ctx.textAlign = 'center';
    for (const ft of texts) {
      const alpha = clampNum(ft.life / ft.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = ft.big ? '800 16px sans-serif' : '700 13px sans-serif';
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = 'rgba(46, 33, 24, 0.85)';
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }
  }

  _drawAtmosphere(ctx, engine, pal, w, h, nowSec = 0, isCamp = false) {
    const biomeId = engine.biome.id;
    ctx.fillStyle = pal.ambientTint;
    ctx.fillRect(0, 0, w, h);

    // 第五章「星穹雪境」专属：天际流动极光幕布（营地与实战皆可见！）
    if (biomeId === 'aurora') {
      ctx.save();
      const ribbons = [
        { y: h * 0.12, amp: 24, spd: 0.7, col: 'rgba(92, 248, 212, 0.18)', thick: 72 },
        { y: h * 0.22, amp: 30, spd: 0.55, col: 'rgba(116, 194, 255, 0.16)', thick: 82 },
        { y: h * 0.08, amp: 18, spd: 0.9, col: 'rgba(184, 134, 255, 0.15)', thick: 64 },
      ];
      for (let r = 0; r < ribbons.length; r++) {
        const rb = ribbons[r];
        const grad = ctx.createLinearGradient(0, rb.y - rb.thick * 0.5, 0, rb.y + rb.thick);
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(0.5, rb.col);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(0, rb.y);
        for (let x = 0; x <= w; x += 48) {
          const y = rb.y + Math.sin(x * 0.008 + nowSec * rb.spd + r * 2) * rb.amp;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w, rb.y + rb.thick);
        for (let x = w; x >= 0; x -= 48) {
          const y = rb.y + rb.thick + Math.sin(x * 0.007 + nowSec * rb.spd + r * 2 + 1) * rb.amp * 0.8;
          ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // 营地待机时叠加柔和斜射林间光束
    if (isCamp) {
      ctx.save();
      const beamCol =
        biomeId === 'aurora'
          ? 'rgba(156, 232, 255, 0.09)'
          : biomeId === 'sakura'
          ? 'rgba(255, 206, 224, 0.16)'
          : biomeId === 'moonlake'
          ? 'rgba(148, 245, 224, 0.08)'
          : biomeId === 'maple'
          ? 'rgba(255, 214, 140, 0.12)'
          : 'rgba(255, 248, 200, 0.14)';
      ctx.fillStyle = beamCol;
      for (let i = 0; i < 3; i++) {
        const bx = w * (0.12 + i * 0.28) + Math.sin(nowSec * 0.4 + i) * 18;
        ctx.beginPath();
        ctx.moveTo(bx, 0);
        ctx.lineTo(bx + 76, 0);
        ctx.lineTo(bx - 64, h);
        ctx.lineTo(bx - 134, h);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // 夜雾关卡（3-1 / 5-2）专属提灯驱雾光圈：每点亮 1 座祭坛，视野光圈永久扩大！
    const stageMod = engine.stage?.modifier;
    if (!isCamp && stageMod === 'night_fog' && engine.player) {
      const litCount = engine.shrinesLit || 0;
      const baseR = Math.min(w, h) * 0.34 + litCount * 68;
      const px = engine.player.x - engine.camera.x + w / 2;
      const py = engine.player.y - engine.camera.y + h / 2;
      const fog = ctx.createRadialGradient(px, py, baseR * 0.45, px, py, baseR * 1.45);
      fog.addColorStop(0, 'rgba(10, 22, 34, 0)');
      fog.addColorStop(0.62, 'rgba(10, 22, 34, 0.38)');
      fog.addColorStop(1, 'rgba(8, 16, 28, 0.78)');
      ctx.fillStyle = fog;
      ctx.fillRect(0, 0, w, h);
      return;
    }

    const vignette = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.36, w / 2, h / 2, Math.max(w, h) * 0.78);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(
      1,
      biomeId === 'aurora'
        ? 'rgba(10, 18, 38, 0.42)'
        : biomeId === 'moonlake'
        ? 'rgba(9, 25, 26, 0.38)'
        : biomeId === 'sakura'
        ? 'rgba(128, 52, 82, 0.14)'
        : 'rgba(54, 42, 26, 0.16)'
    );
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, w, h);
  }

  _drawCompassPointers(ctx, engine, w, h, nowSec) {
    const p = engine.player;
    const markers = [];

    // 1. 归途撤离花阵优先提示
    if (engine.portal) {
      markers.push({
        x: engine.portal.x,
        y: engine.portal.y,
        label: '撤离',
        icon: '🌸',
        bg: '#FFE27A',
      });
    }

    // 2. Boss 指引
    if (engine.boss && !engine.boss.dead) {
      markers.push({
        x: engine.boss.x,
        y: engine.boss.y,
        label: '领主',
        icon: '👑',
        bg: '#F27D68',
      });
    }

    // 3. 若本关有祭坛目标，优先指引最近的未点亮祭坛
    const needShrines = (engine.stage?.goal?.shrines || 0) > (engine.shrinesLit || 0);
    if (needShrines) {
      let bestShrine = null;
      let bestSD2 = Infinity;
      for (const s of engine.shrines) {
        if (s.lit) continue;
        const d2 = (s.x - p.x) ** 2 + (s.y - p.y) ** 2;
        if (d2 < bestSD2) {
          bestSD2 = d2;
          bestShrine = s;
        }
      }
      if (bestShrine) {
        markers.push({
          x: bestShrine.x,
          y: bestShrine.y,
          label: '祭坛',
          icon: '✨',
          bg: '#AEF9DE',
        });
      }
    }

    // 4. 最近的未开启宝箱
    let bestChest = null;
    let bestD2 = Infinity;
    for (const c of engine.chests) {
      if (c.opened) continue;
      const d2 = (c.x - p.x) ** 2 + (c.y - p.y) ** 2;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestChest = c;
      }
    }
    if (bestChest) {
      markers.push({
        x: bestChest.x,
        y: bestChest.y,
        label: '宝箱',
        icon: '🎁',
        bg: '#FFF0C2',
      });
    }

    const cx = w / 2;
    const cy = h / 2;
    const padX = 40;
    const padTop = 122;
    const padBottom = 112;

    for (const m of markers) {
      const sx = m.x - engine.camera.x + cx;
      const sy = m.y - engine.camera.y + cy;
      if (sx > 28 && sx < w - 28 && sy > 96 && sy < h - 80) continue;

      const ang = Math.atan2(sy - cy, sx - cx);
      const rx = Math.max(40, w / 2 - padX);
      const ry = Math.max(60, (h - padTop - padBottom) / 2);
      const centerY = padTop + ry;
      const px = clampNum(cx + Math.cos(ang) * rx, padX, w - padX);
      const py = clampNum(centerY + Math.sin(ang) * ry, padTop, h - padBottom);
      const distM = Math.max(1, Math.round(Math.hypot(m.x - p.x, m.y - p.y) / 28));

      ctx.save();
      ctx.translate(px, py);
      const scale = 1 + Math.sin(nowSec * 5) * 0.05;
      ctx.scale(scale, scale);

      // 外指方向小三角箭头
      ctx.save();
      ctx.rotate(ang);
      ctx.fillStyle = m.bg;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(31, 0);
      ctx.lineTo(22, -6);
      ctx.lineTo(22, 6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = m.bg;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-24, -18, 48, 36, 12);
      ctx.fill();
      ctx.stroke();

      ctx.font = '14px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(m.icon, 0, -1);
      ctx.font = '800 10px sans-serif';
      ctx.fillStyle = INK;
      ctx.fillText(`${m.label} ${distM}m`, 0, 12);
      ctx.restore();
    }
  }

  _drawJoystick(ctx, input) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 248, 224, 0.72)';
    ctx.fillStyle = 'rgba(59, 43, 35, 0.22)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(input.joyOriginX, input.joyOriginY, 46, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 232, 148, 0.92)';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(input.joyCurX, input.joyCurY, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  _drawMouseReticle(ctx, input, nowSec) {
    const x = input.mouseScreenX;
    const y = input.mouseScreenY;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(nowSec * 0.9);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#FFE07A';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.stroke();

    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 8, Math.sin(a) * 8);
      ctx.lineTo(Math.cos(a) * 16, Math.sin(a) * 16);
      ctx.stroke();
    }
    ctx.fillStyle = '#FFE07A';
    ctx.beginPath();
    ctx.arc(0, 0, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}
