/**
 * 《微光巡林》治愈绘本风 2D Canvas 渲染器
 * 暖阳草甸 / 枫糖秋谷 / 萤光月湖 三套氛围光影 + 提灯小狐狸 + 探索罗盘指引
 */

import { WORLD_SIZE } from '../data/gameData.js';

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
    const w = this.width;
    const h = this.height;

    // 摄像机与受击微震
    let shakeX = 0;
    let shakeY = 0;
    if (engine.shakeTime > 0) {
      shakeX = (Math.random() - 0.5) * engine.shakeMag * 2;
      shakeY = (Math.random() - 0.5) * engine.shakeMag * 2;
    }

    const camX = engine.camera.x - w / 2 + shakeX;
    const camY = engine.camera.y - h / 2 + shakeY;

    // 1. 地面基底
    ctx.fillStyle = pal.groundA;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(-camX, -camY);

    this._drawGround(ctx, pal, camX, camY, w, h, nowSec);
    this._drawDecor(ctx, engine.decor, pal, camX, camY, w, h, nowSec);
    this._drawWorldBorder(ctx, pal);

    // 2. 地面法阵、撤离花阵与 Boss 冲锋预警
    if (engine.portal) {
      this._drawPortal(ctx, engine.portal, nowSec);
    }
    this._drawFxRings(ctx, engine.fxRings);
    if (engine.boss && !engine.boss.dead && engine.boss.aiState === 'telegraph_charge') {
      this._drawBossChargeTelegraph(ctx, engine.boss);
    }

    // 3. 探索交互点（宝箱与萤火祭坛）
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

    // 4. 掉落物（星露经验珠、星光币、蜜果）
    this._drawPickups(ctx, engine.pickups, camX, camY, w, h, nowSec);

    // 5. 敌人与 Boss
    for (const e of engine.enemies) {
      if (this._inView(e.x, e.y, 60, camX, camY, w, h)) {
        this._drawEnemy(ctx, e);
      }
    }
    if (engine.boss && !engine.boss.dead) {
      this._drawBoss(ctx, engine.boss, nowSec);
    }

    // 6. 主角（提灯小狐狸）与环绕技能（花瓣环刃、暖阳星灵）
    if (engine.player) {
      this._drawPlayer(ctx, engine.player, nowSec);
      this._drawOrbitingSkills(ctx, engine, nowSec);
    }

    // 7. 投射物、射线、落雷与粒子
    this._drawProjectiles(ctx, engine.projectiles);
    this._drawEnemyBullets(ctx, engine.enemyBullets);
    this._drawBeams(ctx, engine.beams);
    this._drawLightning(ctx, engine.lightningBolts);
    this._drawParticles(ctx, engine.particles);

    // 8. 林木（绘制在角色上方呈现轻遮挡层次感）
    for (const t of engine.trees) {
      if (this._inView(t.x, t.y, 95, camX, camY, w, h)) {
        this._drawTree(ctx, t, pal, nowSec);
      }
    }

    // 9. 漂浮蒲公英/枫叶/萤火氛围粒子
    this._drawAmbientMotes(ctx, engine.ambientMotes, pal, camX, camY, w, h, nowSec);

    // 10. 伤害与拾取飘字
    this._drawFloatingTexts(ctx, engine.floatingTexts);

    ctx.restore();

    // 11. 氛围光影与轻柔暗角
    this._drawAtmosphere(ctx, engine, pal, w, h);

    // 12. 屏幕边缘探索罗盘指引（宝箱 / 归途花阵 / Boss）
    if (engine.player && engine.state !== 'idle') {
      this._drawCompassPointers(ctx, engine, w, h, nowSec);
    }

    // 13. 触控虚拟摇杆可视化
    if (engine.input.joyActive && engine.state === 'playing') {
      this._drawJoystick(ctx, engine.input);
    }

    // 14. 电脑版鼠标精准瞄准准星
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

  _drawDecor(ctx, decor, pal, camX, camY, w, h, nowSec) {
    const flowerColors = ['#FFF4CC', '#F8A9B4', '#FFD166', '#B3E5FC'];
    for (const d of decor) {
      if (!this._inView(d.x, d.y, 30, camX, camY, w, h)) continue;
      const sway = Math.sin(nowSec * 2.2 + d.phase) * 2.2;
      ctx.save();
      ctx.translate(d.x, d.y);
      ctx.scale(d.scale, d.scale);

      if (d.type === 'grass') {
        ctx.strokeStyle = pal.treeMid;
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
        ctx.fillStyle = d.tint % 2 === 0 ? '#E37A6C' : '#E8B458';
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

  _drawTree(ctx, t, pal, nowSec) {
    const sway = Math.sin(nowSec * 1.5 + t.swayOffset) * 2.5;
    ctx.save();
    ctx.translate(t.x, t.y);

    // 树荫投影
    ctx.fillStyle = 'rgba(42, 48, 38, 0.16)';
    ctx.beginPath();
    ctx.ellipse(5, 9, t.canopyR * 0.85, t.canopyR * 0.46, 0, 0, Math.PI * 2);
    ctx.fill();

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

    ctx.restore();
  }

  _drawChest(ctx, c, nowSec) {
    ctx.save();
    ctx.translate(c.x, c.y);

    // 底座微光与充电环
    if (!c.opened) {
      const pulse = 0.88 + Math.sin(nowSec * 3.5 + c.bob) * 0.12;
      ctx.fillStyle = c.tier === 'rare' ? 'rgba(255, 210, 74, 0.22)' : 'rgba(255, 236, 165, 0.18)';
      ctx.beginPath();
      ctx.arc(0, 2, 34 * pulse, 0, Math.PI * 2);
      ctx.fill();

      if (c.progress > 0) {
        ctx.strokeStyle = '#FFF5D6';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(0, 0, 32, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * c.progress);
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
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#3B2B23';
      ctx.fillText(c.tier === 'rare' ? '珍稀宝箱' : '星露宝箱', 0, -22);
    }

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
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#3B2B23';
      ctx.fillText('萤火祭坛', 0, -42);
    }

    ctx.restore();
  }

  _drawPortal(ctx, portal, nowSec) {
    ctx.save();
    ctx.translate(portal.x, portal.y);

    const pulse = 1 + Math.sin(nowSec * 3.2) * 0.06;
    const grad = ctx.createRadialGradient(0, 0, 10, 0, 0, portal.radius * 1.45);
    grad.addColorStop(0, 'rgba(255, 244, 178, 0.72)');
    grad.addColorStop(0.55, 'rgba(130, 232, 186, 0.36)');
    grad.addColorStop(1, 'rgba(130, 232, 186, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, portal.radius * 1.45 * pulse, 0, Math.PI * 2);
    ctx.fill();

    // 旋转花瓣法阵
    ctx.save();
    ctx.rotate(nowSec * 0.75);
    ctx.strokeStyle = '#FFF5C4';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.arc(0, 0, portal.radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      ctx.save();
      ctx.rotate(ang);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 224, 122, 0.72)' : 'rgba(255, 176, 188, 0.72)';
      ctx.beginPath();
      ctx.ellipse(portal.radius * 0.76, 0, 11, 5.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    // 撤离读条进度环
    if (portal.progress > 0) {
      ctx.strokeStyle = '#FFB838';
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, portal.radius + 7, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * portal.progress);
      ctx.stroke();
    }

    // 中心标识
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#3B2B23';
    ctx.fillText(
      portal.progress > 0 ? `安全撤离中 ${Math.round(portal.progress * 100)}%` : '🌸 归途花阵 · 站入撤离',
      0,
      -portal.radius - 14
    );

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

  _drawPlayer(ctx, p, nowSec) {
    ctx.save();
    ctx.translate(p.x, p.y);

    // 提灯柔光光环
    const glow = ctx.createRadialGradient(0, 0, 8, 0, 0, 96);
    glow.addColorStop(0, 'rgba(255, 232, 148, 0.34)');
    glow.addColorStop(1, 'rgba(255, 232, 148, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, 96, 0, Math.PI * 2);
    ctx.fill();

    // 脚底阴影
    ctx.fillStyle = 'rgba(42, 32, 24, 0.22)';
    ctx.beginPath();
    ctx.ellipse(0, 15, 15, 7, 0, 0, Math.PI * 2);
    ctx.fill();

    // 无敌帧柔和闪烁
    if (p.invuln > 0 && Math.floor(nowSec * 18) % 2 === 0 && p.dashActive <= 0) {
      ctx.globalAlpha = 0.62;
    }

    const dirSign = p.facingX < -0.1 ? -1 : 1;
    const hop = Math.abs(Math.sin(p.walkCycle)) * 4.5;
    ctx.translate(0, -hop);

    // 蓬松狐狸尾巴（反向摇摆）
    const tailSway = Math.sin(nowSec * 6.5 + p.walkCycle * 0.5) * 0.24;
    ctx.save();
    ctx.scale(dirSign, 1);
    ctx.translate(-12, 4);
    ctx.rotate(-0.45 + tailSway);
    ctx.fillStyle = '#E8833A';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(-6, 0, 13, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // 奶油色尾尖
    ctx.fillStyle = '#FFF5E1';
    ctx.beginPath();
    ctx.ellipse(-14, 0, 5.5, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.scale(dirSign, 1);

    // 森林绿巡林斗篷
    ctx.fillStyle = p.hurtFlash > 0 ? '#FFB8B0' : '#4E8C62';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-12, 13);
    ctx.quadraticCurveTo(-13, 0, -6, -4);
    ctx.lineTo(8, -4);
    ctx.quadraticCurveTo(13, 2, 12, 13);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 温暖鹅黄围巾
    ctx.fillStyle = '#F6CE66';
    ctx.beginPath();
    ctx.roundRect(-9, -4, 18, 6, 3);
    ctx.fill();
    ctx.stroke();

    // 小狐狸头
    ctx.fillStyle = p.hurtFlash > 0 ? '#FFE0DA' : '#F09042';
    ctx.beginPath();
    ctx.ellipse(0, -11, 13.5, 11.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 奶油色脸颊绒毛
    ctx.fillStyle = '#FFF5E4';
    ctx.beginPath();
    ctx.ellipse(1.5, -7.5, 10, 6.2, 0, 0, Math.PI * 2);
    ctx.fill();

    // 尖尖双耳
    ctx.fillStyle = '#F09042';
    ctx.beginPath();
    ctx.moveTo(-10, -17);
    ctx.lineTo(-13, -29);
    ctx.lineTo(-3, -21);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(3, -21);
    ctx.lineTo(12, -29);
    ctx.lineTo(10, -17);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 耳内绒毛
    ctx.fillStyle = '#FFD7BE';
    ctx.beginPath();
    ctx.moveTo(-9, -19);
    ctx.lineTo(-11, -25);
    ctx.lineTo(-5, -21);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(5, -21);
    ctx.lineTo(10, -25);
    ctx.lineTo(9, -19);
    ctx.closePath();
    ctx.fill();

    // 灵动小眼睛与鼻尖
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(-3.2, -11.2, 2.2, 0, Math.PI * 2);
    ctx.arc(5.5, -11.2, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(-2.5, -12, 0.85, 0, Math.PI * 2);
    ctx.arc(6.2, -12, 0.85, 0, Math.PI * 2);
    ctx.fill();

    // 腮红与鼻尖
    ctx.fillStyle = 'rgba(244, 134, 134, 0.45)';
    ctx.beginPath();
    ctx.ellipse(-6.5, -8, 2.6, 1.5, 0, 0, Math.PI * 2);
    ctx.ellipse(8.2, -8, 2.6, 1.5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(1.8, -8.5, 1.6, 0, Math.PI * 2);
    ctx.fill();

    // 手中微光提灯
    const lx = 17;
    const ly = -2 + Math.sin(nowSec * 4.5) * 2.5;
    ctx.strokeStyle = '#73533B';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(9, 1);
    ctx.lineTo(lx, ly - 6);
    ctx.stroke();

    ctx.fillStyle = '#FFE37A';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(lx - 4.5, ly - 5, 9, 11, 4);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#FFFCE8';
    ctx.beginPath();
    ctx.arc(lx, ly, 2.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    // 护盾光环
    if (p.shield > 0) {
      ctx.strokeStyle = 'rgba(126, 232, 240, 0.85)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, -3, 25 + Math.sin(nowSec * 5) * 1.5, 0, Math.PI * 2);
      ctx.stroke();
    }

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

  _drawEnemy(ctx, e) {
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
      // 头顶嫩芽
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
      // 橡果帽
      ctx.fillStyle = '#6E462C';
      ctx.beginPath();
      ctx.arc(0, -3, e.radius * 1.02, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      // 夜雾小枭
      ctx.beginPath();
      ctx.ellipse(0, 0, e.radius * 0.95, e.radius * 0.88, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // 小翅膀
      ctx.fillStyle = e.belly;
      ctx.beginPath();
      ctx.ellipse(-e.radius * 0.9, 0, 7, 4.5, -0.4, 0, Math.PI * 2);
      ctx.ellipse(e.radius * 0.9, 0, 7, 4.5, 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // 呆萌小眼睛
    ctx.fillStyle = INK;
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

  _drawAmbientMotes(ctx, motes, pal, camX, camY, w, h, nowSec) {
    ctx.fillStyle = pal.particleColor;
    for (const m of motes) {
      if (!this._inView(m.x, m.y, 20, camX, camY, w, h)) continue;
      ctx.globalAlpha = 0.45 + Math.sin(nowSec * 2.5 + m.phase) * 0.3;
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.size, 0, Math.PI * 2);
      ctx.fill();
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

  _drawAtmosphere(ctx, engine, pal, w, h) {
    // 顶部暖阳微光与边缘轻柔暗角
    ctx.fillStyle = pal.ambientTint;
    ctx.fillRect(0, 0, w, h);

    const vignette = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.34, w / 2, h / 2, Math.max(w, h) * 0.75);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, engine.biome.id === 'moonlake' ? 'rgba(9, 25, 26, 0.38)' : 'rgba(54, 42, 26, 0.16)');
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

    // 3. 最近的未开启宝箱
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
    const padX = 36;
    const padTop = 94;
    const padBottom = 112;

    for (const m of markers) {
      const sx = m.x - engine.camera.x + cx;
      const sy = m.y - engine.camera.y + cy;
      if (sx > 28 && sx < w - 28 && sy > 70 && sy < h - 80) continue;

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
      ctx.font = '700 10px sans-serif';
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
