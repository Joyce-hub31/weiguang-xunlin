/**
 * 233乐园 H5 / 小游戏平台适配层 (SDK Adapter)
 *
 * 设计目标：
 * 1. 在233乐园/小游戏容器环境内，优先调用宿主 SDK 能力（激励视频、插屏、存档、震动、生命周期）。
 * 2. 在普通浏览器或本地开发预览时，自动回退到可交互的本地模拟实现，保证完整体验可测试。
 * 3. 上架 233 乐园时，只需在此文件对应注释位置对接官方 SDK 方法即可，无需改动核心游戏逻辑。
 */

const STORAGE_PREFIX = 'weiguang_xunlin_v1_';

class Platform233Adapter {
  constructor() {
    this.env = this._detectEnv();
    this.lifecycleCallbacks = {
      onHide: new Set(),
      onShow: new Set(),
    };
    this._bindLifecycle();
  }

  _detectEnv() {
    if (typeof window === 'undefined') return 'web';
    if (window.meta233 || window.leyuan233 || window.Android233) return '233';
    if (window.tt) return 'douyin';
    if (window.wx) return 'wechat';
    return 'web';
  }

  _bindLifecycle() {
    if (typeof document === 'undefined') return;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this._emit('onHide');
      } else {
        this._emit('onShow');
      }
    });
    window.addEventListener('blur', () => this._emit('onHide'));
    window.addEventListener('focus', () => this._emit('onShow'));

    // TODO(233上线接入): 若使用233小游戏容器API，可在此补充宿主 onHide / onShow 监听
    // e.g. window.meta233?.onHide?.(() => this._emit('onHide'));
  }

  _emit(event) {
    for (const cb of this.lifecycleCallbacks[event]) {
      try {
        cb();
      } catch (err) {
        console.warn('[SDK233] lifecycle callback error:', err);
      }
    }
  }

  onHide(cb) {
    this.lifecycleCallbacks.onHide.add(cb);
    return () => this.lifecycleCallbacks.onHide.delete(cb);
  }

  onShow(cb) {
    this.lifecycleCallbacks.onShow.add(cb);
    return () => this.lifecycleCallbacks.onShow.delete(cb);
  }

  /**
   * 持久化存储读取
   */
  loadData(key, fallback = null) {
    try {
      const raw = window.localStorage.getItem(STORAGE_PREFIX + key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  /**
   * 持久化存储写入
   */
  saveData(key, value) {
    try {
      window.localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }

  /**
   * 短震动反馈（受击/暴击/开箱）
   */
  vibrateShort(style = 'light') {
    try {
      if (window.meta233?.vibrateShort) {
        window.meta233.vibrateShort({ type: style });
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate(style === 'heavy' ? 28 : style === 'medium' ? 16 : 9);
      }
    } catch {
      // 忽略不支持震动的环境
    }
  }

  /**
   * 激励视频广告位统一入口
   * 常见点位 placement:
   * - 'revive'        : 战斗倒地复活（保留全部背包物资并恢复血量）
   * - 'reroll_skill'  : 三选一刷新词条
   * - 'double_loot'   : 撤离/凯旋结算双倍星光币
   * - 'camp_supply'   : 营地每日微光补给箱
   *
   * @param {string} placement 广告位标识
   * @param {{ onProgress?: (remainSec: number) => void }} [options]
   * @returns {Promise<{ rewarded: boolean, simulated: boolean }>}
   */
  showRewardedAd(placement, options = {}) {
    // 若在真实 233 容器中，走平台激励视频接口
    if (this.env === '233' && window.meta233?.showRewardedVideoAd) {
      return new Promise((resolve) => {
        window.meta233.showRewardedVideoAd({
          adUnitId: placement,
          success: (res) => resolve({ rewarded: Boolean(res?.isEnded ?? true), simulated: false }),
          fail: () => resolve({ rewarded: false, simulated: false }),
        });
      });
    }

    // 预览/试玩环境：平滑模拟 1.2s 激励发放，方便开发者与玩家直接体验全部 IAA 流程
    return new Promise((resolve) => {
      if (options.onProgress) options.onProgress(1);
      window.setTimeout(() => {
        resolve({ rewarded: true, simulated: true });
      }, 650);
    });
  }

  /**
   * 插屏广告位（关卡结束/返回营地节流展示）
   */
  showInterstitialAd(placement = 'run_end') {
    if (this.env === '233' && window.meta233?.showInterstitialAd) {
      try {
        window.meta233.showInterstitialAd({ adUnitId: placement });
      } catch {
        // 静默容错
      }
    }
  }

  /**
   * 埋点上报接口（预留给233数据看板）
   */
  trackEvent(eventName, params = {}) {
    if (this.env === '233' && window.meta233?.reportAnalytics) {
      try {
        window.meta233.reportAnalytics(eventName, params);
      } catch {
        // 静默容错
      }
    }
  }
}

export const sdk233 = new Platform233Adapter();
