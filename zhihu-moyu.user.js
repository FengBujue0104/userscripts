// ==UserScript==
// @name         知乎摸鱼阅读
// @namespace    zhihu-moyu
// @version      1.2.3
// @updateURL    https://scripts.fengbujue.com/misc/zhihu-moyu.meta.js
// @downloadURL  https://scripts.fengbujue.com/misc/zhihu-moyu.user.js
// @description  新标签页标题与中性图标、低饱和控件、图片按需展开。保留正文与热搜，Alt+Z/双 Esc 老板键，Alt+X 切换精简模式。
// @author       Cid Cheung
// @license      MIT
// @match        *://zhihu.com/*
// @match        *://*.zhihu.com/*
// @run-at       document-start
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @noframes
// ==/UserScript==

/*
 * 知乎摸鱼阅读 1.2.3
 *
 * 精简模式（默认开启）：使用中性标签、低饱和控件和可点击展开的图片，隐藏整条顶栏和首页「发想法」创作框，
 * 侧栏只留「大家都在搜」并在右侧原位常驻（滚动时 sticky），正文居中。
 * 老板键会用一张空白「文档」遮住整个页面，标题与图标保持「新标签页」。
 * 本脚本不发起任何网络请求，也不读取或上传账号数据。
 *
 * 1.2.1：用低饱和蓝灰色代替全灰，控件去色不再叠加，正文保持原色。
 * 1.2.3：增量媒体扫描、合并结构变化、后台标签页暂停扫描；减少强制布局与滤镜。
 * 1.2.2：仅折叠正文、内容封面和视频，保留头像、表情、图标及已隐藏模块。
 * 1.2.0：全域标签伪装、灰度控件、逐张图片展开，保留旧布局/快捷键。
 * 1.1.2：脚本头加入 scripts.fengbujue.com 的更新地址（@updateURL / @downloadURL），功能不变。
 * 1.1.1：右栏改为白名单路径隐藏，避免 Sticky/Card 包裹层把其他模块一起放行。
 * 1.1.0：去掉灰色配色与图片灰度；整条顶栏与发想法框隐藏并清掉占位高度；
 * 「大家都在搜」不再移到正文上方，留在右侧并固定显示。
 */
(function () {
  'use strict';

  var PREFIX = 'zhihu-moyu:';
  var STYLE_ID = 'zhihu-moyu-style';
  var BOSS_ID = 'zhihu-moyu-boss';
  var HIDE_ATTR = 'data-zhihu-moyu-hide';
  var ESC_WINDOW_MS = 500;
  var TAB_TITLE = '新标签页';
  var ICON_ID = 'zhihu-moyu-tab-icon';
  var ICON_URI = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect x="6" y="4" width="20" height="24" rx="2" fill="#fff" stroke="#888" stroke-width="2"/><path d="M10 10h12M10 15h12M10 20h8" stroke="#aaa" stroke-width="2"/></svg>');
  var MEDIA_ATTR = 'data-zhihu-moyu-media';
  var MEDIA_SELECTOR = 'picture, img:not(picture img), video';
  var MEDIA_RAW_SELECTOR = 'picture,img,video';
  // 白名单：仅回答、文章、问题描述、信息流内容与评论中的媒体。
  var MEDIA_CONTENT_SELECTOR = [
    '.RichContent-inner', '.RichText', '.ztext', '.Post-RichTextContainer',
    '.Post-RichText', '.QuestionRichText', '.QuestionHeader-detail',
    '.CommentContent', '.CommentItem-content', '.CommentItemV2-content',
    '.CommentRichText', '.PinContent', '.PinItem-content',
    '.RichContent-cover', '.ContentItem-image', '.ContentItem-video',
    '.Post-TitleImage', '.VideoCard', '.ZVideoItem'
  ].join(', ');
  // 排除界面装饰、身份图片、原生表情/贴纸、编辑器以及脚本已经隐藏的模块。
  var MEDIA_EXCLUDE_SELECTOR = [
    '.AppHeader', '.PageHeader', '.SearchBar', 'header[role="banner"]',
    'nav', '[role="navigation"]', '[role="toolbar"]', 'footer',
    '.HotSearchCard', '.AuthorInfo', '.UserLink', '.ProfileHeader',
    '[class*="avatar" i]', '[class*="emoji" i]', '[class*="emoticon" i]',
    '[class*="sticker" i]', '[class*="icon" i]', '[class*="logo" i]',
    '[class*="badge" i]', '[data-emoji]', '[data-emoticon]', '[data-sticker]',
    '[contenteditable="true"]', '[role="textbox"]', '.SignContainer', '.SignFlow',
    '.WriteArea', '[hidden]', '[aria-hidden="true"]', '[' + HIDE_ATTR + ']'
  ].join(', ');
  var mediaButtons = new Map();
  var iconRels = new Map();
  var headObserver;
  var lastMediaLocation = location.href;

  var WRITE_PHRASES = [
    '分享此刻的想法',
    '分享你的想法',
    '写下你的想法',
    '分享你的新想法'
  ];

  var DEFAULTS = {
    compact: true,
    boss: false,
    hideImages: true
  };

  var state = {
    compact: DEFAULTS.compact,
    boss: DEFAULTS.boss,
    hideImages: DEFAULTS.hideImages,
    lastEsc: 0,
    scheduled: false,
    savedTitle: '',
    titleSaved: false
  };

  function storageGet(key, fallback) {
    try {
      if (typeof GM_getValue === 'function') return GM_getValue(key, fallback);
    } catch (e) { /* ignore */ }
    try {
      var raw = localStorage.getItem(PREFIX + key);
      return raw == null ? fallback : JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  }

  function storageSet(key, value) {
    try {
      if (typeof GM_setValue === 'function') GM_setValue(key, value);
    } catch (e) { /* ignore */ }
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify(value));
    } catch (e) { /* ignore */ }
  }

  function loadSettings() {
    state.compact = storageGet('compact', DEFAULTS.compact) !== false;
    state.boss = storageGet('boss', DEFAULTS.boss) === true;
    // 1.2.0 的逐图折叠默认打开；旧版的全局隐藏开关独立迁移。
    state.hideImages = storageGet('hideImagesV2', DEFAULTS.hideImages) !== false;
  }

  function saveSetting(key, value) {
    state[key] = value;
    storageSet(key === 'hideImages' ? 'hideImagesV2' : key, value);
  }

  function isSigninPage() {
    var path = location.pathname || '';
    return path.indexOf('/signin') === 0 || path.indexOf('/account') === 0;
  }

  function cssText() {
    return [
      '/* 精简模式布局 */',
      'html.zhihu-moyu-compact {',
      '  scroll-padding-top: 0 !important;',
      '}',
      'html.zhihu-moyu-compact body {',
      '  padding-top: 0 !important;',
      '  margin-top: 0 !important;',
      '}',

      '/* 整条顶栏（含搜索、关注/推荐/热榜）及 fixed 包裹层、62px 占位 */',
      'html.zhihu-moyu-compact .AppHeader,',
      'html.zhihu-moyu-compact header.AppHeader,',
      'html.zhihu-moyu-compact header[role="banner"],',
      'html.zhihu-moyu-compact .Sticky.AppHeader,',
      'html.zhihu-moyu-compact .AppHeader-inner,',
      'html.zhihu-moyu-compact .Sticky--holder,',
      'html.zhihu-moyu-compact header.AppHeader + div:empty {',
      '  display: none !important;',
      '  visibility: hidden !important;',
      '  height: 0 !important;',
      '  max-height: 0 !important;',
      '  min-height: 0 !important;',
      '  overflow: hidden !important;',
      '  margin: 0 !important;',
      '  padding: 0 !important;',
      '  pointer-events: none !important;',
      '  opacity: 0 !important;',
      '}',

      '/* 首页发想法 / 创作入口（类名路径；文本匹配走 JS） */',
      'html.zhihu-moyu-compact .WriteArea,',
      'html.zhihu-moyu-compact [class*="WriteArea"],',
      'html.zhihu-moyu-compact .GlobalWrite,',
      'html.zhihu-moyu-compact .TopstoryWrite,',
      'html.zhihu-moyu-compact [class*="TopstoryWrite"],',
      'html.zhihu-moyu-compact .HomeWrite,',
      'html.zhihu-moyu-compact [class*="HomeWrite"],',
      'html.zhihu-moyu-compact .WriteIndex,',
      'html.zhihu-moyu-compact [class*="WriteIndex"],',
      'html.zhihu-moyu-compact .Topstory-write {',
      '  display: none !important;',
      '}',

      '/* JS 标记的隐藏节点 */',
      'html.zhihu-moyu-compact [' + HIDE_ATTR + '] {',
      '  display: none !important;',
      '  visibility: hidden !important;',
      '  height: 0 !important;',
      '  max-height: 0 !important;',
      '  overflow: hidden !important;',
      '  margin: 0 !important;',
      '  padding: 0 !important;',
      '  pointer-events: none !important;',
      '}',

      '/* 正文与右栏成行居中，避免把右栏挤进正文宽度里 */',
      'html.zhihu-moyu-compact .Topstory-container,',
      'html.zhihu-moyu-compact .Search-container,',
      'html.zhihu-moyu-compact [data-zhihu-moyu-row] {',
      '  display: flex !important;',
      '  flex-wrap: nowrap !important;',
      '  justify-content: center !important;',
      '  align-items: stretch !important;',
      '  gap: 16px;',
      '  max-width: 1100px !important;',
      '  width: auto !important;',
      '  margin-left: auto !important;',
      '  margin-right: auto !important;',
      '  float: none !important;',
      '}',
      'html.zhihu-moyu-compact .Question-mainColumn,',
      'html.zhihu-moyu-compact .Topstory-mainColumn,',
      'html.zhihu-moyu-compact .TopstoryMain,',
      'html.zhihu-moyu-compact .Post-Main,',
      'html.zhihu-moyu-compact .Post-NormalMain,',
      'html.zhihu-moyu-compact #SearchMain,',
      'html.zhihu-moyu-compact .SearchMain {',
      '  max-width: 760px !important;',
      '  width: 100% !important;',
      '  flex: 1 1 694px;',
      '  float: none !important;',
      '  margin-left: 0 !important;',
      '  margin-right: 0 !important;',
      '}',
      'html.zhihu-moyu-compact .QuestionHeader {',
      '  max-width: 1100px !important;',
      '  margin-left: auto !important;',
      '  margin-right: auto !important;',
      '}',

      '/* 右栏本身保留；只靠隐藏子模块。热搜常驻 sticky */',
      'html.zhihu-moyu-compact .Question-sideColumn,',
      'html.zhihu-moyu-compact .Topstory-sideColumn,',
      'html.zhihu-moyu-compact .GlobalSideBar,',
      'html.zhihu-moyu-compact .Post-SideColumn,',
      'html.zhihu-moyu-compact .Profile-sideColumn,',
      'html.zhihu-moyu-compact .SearchSideBar,',
      'html.zhihu-moyu-compact [class*="sideColumn"],',
      'html.zhihu-moyu-compact [class*="SideColumn"],',
      'html.zhihu-moyu-compact [data-za-detail-view-path-module="RightSideBar"],',
      'html.zhihu-moyu-compact [data-zhihu-moyu-sidebar],',
      'html.zhihu-moyu-compact [data-moyu-sidebar] {',
      '  visibility: visible !important;',
      '  height: auto !important;',
      '  max-height: none !important;',
      '  min-height: 0 !important;',
      '  overflow: visible !important;',
      '  flex: 0 0 296px;',
      '  width: 296px !important;',
      '  float: none !important;',
      '}',
      'html.zhihu-moyu-compact [data-moyu-path],',
      'html.zhihu-moyu-compact [data-moyu-keep],',
      'html.zhihu-moyu-compact .HotSearchCard,',
      'html.zhihu-moyu-compact [data-zhihu-moyu-hotsearch] {',
      '  visibility: visible !important;',
      '  height: auto !important;',
      '  max-height: none !important;',
      '  overflow: visible !important;',
      '  pointer-events: auto !important;',
      '  opacity: 1 !important;',
      '}',
      'html.zhihu-moyu-compact [data-moyu-keep],',
      'html.zhihu-moyu-compact .HotSearchCard,',
      'html.zhihu-moyu-compact [data-zhihu-moyu-hotsearch] {',
      '  position: sticky !important;',
      '  top: 12px !important;',
      '  z-index: 4 !important;',
      '}',
      'html.zhihu-moyu-compact .AppBanner,',
      'html.zhihu-moyu-compact .Card.AppBanner,',
      'html.zhihu-moyu-compact [data-za-detail-view-path-module="RelatedQuestions"],',
      'html.zhihu-moyu-compact .Card:has(.SimilarQuestions-title),',
      'html.zhihu-moyu-compact .KfeCollection-CreateSaltCard {',
      '  display: none !important;',
      '}',

      '/* 广告、悬浮按钮、底栏、下载引导 */',
      'html.zhihu-moyu-compact .CornerButtons,',
      'html.zhihu-moyu-compact .CornerButton,',
      'html.zhihu-moyu-compact .CornerAnimayedFlex,',
      'html.zhihu-moyu-compact .KanshanCornerButton,',
      'html.zhihu-moyu-compact [class*="CornerButton"],',
      'html.zhihu-moyu-compact [class*="FloatCard"],',
      'html.zhihu-moyu-compact .Pc-card,',
      'html.zhihu-moyu-compact .Pc-word,',
      'html.zhihu-moyu-compact .Card.Banner,',
      'html.zhihu-moyu-compact .Banner,',
      'html.zhihu-moyu-compact .TopstoryItem--advertCard,',
      'html.zhihu-moyu-compact [class*="Advert"],',
      'html.zhihu-moyu-compact .Footer,',
      'html.zhihu-moyu-compact footer,',
      'html.zhihu-moyu-compact .PageBottomFooter,',
      'html.zhihu-moyu-compact .ExploreHomePage-footer,',
      'html.zhihu-moyu-compact .ExploreHomePage-specialsLogin {',
      '  display: none !important;',
      '}',

      '/* 登录弹窗：不影响 /signin 整页登录 */',
      'html.zhihu-moyu-compact:not(.zhihu-moyu-signin) .Modal-wrapper:has(.SignContainer),',
      'html.zhihu-moyu-compact:not(.zhihu-moyu-signin) .Modal-wrapper:has(.SignFlow),',
      'html.zhihu-moyu-compact:not(.zhihu-moyu-signin) .Modal-wrapper:has(.Login-content),',
      'html.zhihu-moyu-compact:not(.zhihu-moyu-signin) .Question-mainColumnLogin {',
      '  display: none !important;',
      '}',
      'html.zhihu-moyu-compact:not(.zhihu-moyu-signin) body.Modal--open {',
      '  overflow: auto !important;',
      '}',

      '/* 问题页下滑悬浮标题栏；搜索页 PageHeader 含 SearchTabs，需保留 */',
      'html.zhihu-moyu-compact .PageHeader:not(:has(.SearchTabs)) { display: none !important; }',
      'html.zhihu-moyu-compact .PageHeader:has(.SearchTabs) { top: 0 !important; }',

      '/* 低饱和彩色控件：直接使用颜色，避免大量 filter 合成层。正文和图片保持原色。 */',
      'html.zhihu-moyu-compact :is(button, .Button, [role="button"], [role="tab"], [role="switch"], [role="checkbox"], [role="menuitem"], input, select, textarea, .Tag, .Badge) {',
      '  color: #526b80 !important; accent-color: #7890a3 !important;',
      '}',
      'html.zhihu-moyu-compact :is(.Button--primary, .Button--blue, .Button--green, .Button--red, .Button--orange, .Button--yellow) {',
      '  color: #526b80 !important; border-color: #b8c8d5 !important; background-color: #edf2f7 !important;',
      '}',
      'html.zhihu-moyu-compact :is(.Button--primary, .Button--blue, .Button--green, .Button--red):is([aria-pressed="true"], [aria-selected="true"], .is-active) {',
      '  color: #fff !important; background-color: #56738f !important; border-color: #56738f !important;',
      '}',
      'html.zhihu-moyu-compact :is(.ContentItem-actions, .RichContent-actions, .CommentItemV2-footer, .CommentItem-footer) a { color: #526b80 !important; }',
      'html.zhihu-moyu-compact :is(button, .Button, [role="button"], [role="tab"]) svg { color: inherit !important; }',
      'html.zhihu-moyu-compact :is(.VoteButton--up, .VoteButton--down):not([aria-pressed="true"]):not(.is-active) {',
      '  background-color: #edf2f7 !important; color: #4c6884 !important;',
      '}',
      'html.zhihu-moyu-compact :is(.VoteButton--up, .VoteButton--down):not([aria-pressed="true"]):not(.is-active):hover { background-color: #dfe8f0 !important; }',
      'html.zhihu-moyu-compact :is(.VoteButton--up, .VoteButton--down):is([aria-pressed="true"], .is-active) {',
      '  background-color: #56738f !important; color: #fff !important;',
      '}',
      '/* 仅折叠通过内容分类、已经由 JS 标记的媒体，避免 CSS 误伤界面元素 */',
      'html.zhihu-moyu-img-hide [' + MEDIA_ATTR + '="closed"] { display:none !important; }',
      'html:not(.zhihu-moyu-img-hide) .zhihu-moyu-media-toggle { display:none !important; }',
      '.zhihu-moyu-media-toggle {',
      '  display: inline-flex !important; align-items: center; justify-content: center;',
      '  font: 12px/1.5 sans-serif !important; color: #52667a !important; background: #f1f4f7 !important;',
      '  border: 1px solid #c9d3de !important; border-radius: 3px; padding: 2px 7px !important;',
      '  min-height: 20px; max-width: 100%; box-sizing: border-box; cursor: pointer; margin: 2px 4px 2px 0;',
      '  vertical-align: middle; text-decoration: none !important;',
      '}',
      '.zhihu-moyu-media-toggle:focus-visible { outline: 2px solid #777; outline-offset: 2px; }',

      '/* 老板键：空白文档遮罩 */',
      '#' + BOSS_ID + ' { display: none; }',
      'html.zhihu-moyu-boss #' + BOSS_ID + ' {',
      '  display: block;',
      '  position: fixed;',
      '  inset: 0;',
      '  z-index: 2147483646;',
      '  background: #fff;',
      '  cursor: default;',
      '}',
      'html.zhihu-moyu-boss, html.zhihu-moyu-boss body {',
      '  overflow: hidden !important;',
      '  background: #fff !important;',
      '}'
    ].join('\n');
  }

  function injectStyle() {
    var el = document.getElementById(STYLE_ID);
    if (!el) {
      el = document.createElement('style');
      el.id = STYLE_ID;
      (document.head || document.documentElement).appendChild(el);
    }
    if (!el.textContent) el.textContent = cssText();
  }

  function applyRootClasses() {
    var root = document.documentElement;
    if (!root) return;
    root.classList.toggle('zhihu-moyu-compact', state.compact && !isSigninPage());
    root.classList.toggle('zhihu-moyu-signin', isSigninPage());
    root.classList.toggle('zhihu-moyu-boss', state.boss);
    root.classList.toggle('zhihu-moyu-img-hide', state.compact && !isSigninPage() && state.hideImages);
    if (document.body) {
      document.body.classList.toggle('zhihu-moyu-compact', state.compact && !isSigninPage());
    }
  }

  function ensureBossOverlay() {
    if (document.getElementById(BOSS_ID) || !document.documentElement) return;
    var boss = document.createElement('div');
    boss.id = BOSS_ID;
    boss.setAttribute('aria-hidden', 'true');
    (document.body || document.documentElement).appendChild(boss);
  }

  function applyBossTitle() {
    // 即使使用独立世界，站点异步更新标题和 favicon 也会被重新覆盖。
    var masked = state.compact || state.boss;
    if (!document.head) return;
    if (masked) {
      // 等待原生 title 节点，避免 document-start 创建第二个 title。
      if (document.head.querySelector('title') || document.readyState !== 'loading') {
        if (!state.titleSaved || document.title !== TAB_TITLE) {
          state.savedTitle = document.title;
          state.titleSaved = true;
        }
        if (document.title !== TAB_TITLE) document.title = TAB_TITLE;
      }
      document.head.querySelectorAll('link[rel~="icon"], link[rel="apple-touch-icon"], link[rel="mask-icon"]').forEach(function (link) {
        if (link.id === ICON_ID) return;
        iconRels.set(link, link.getAttribute('rel'));
        link.setAttribute('rel', 'zhihu-moyu-original-icon');
      });
      var icon = document.getElementById(ICON_ID);
      if (!icon) {
        icon = document.createElement('link');
        icon.id = ICON_ID;
        icon.rel = 'icon';
        icon.type = 'image/svg+xml';
        icon.href = ICON_URI;
        document.head.appendChild(icon);
      }
      if (icon.rel !== 'icon') icon.rel = 'icon';
      if (icon.getAttribute('href') !== ICON_URI) icon.setAttribute('href', ICON_URI);
      iconRels.forEach(function (_, link) { if (!link.isConnected) iconRels.delete(link); });
    } else {
      if (state.titleSaved) {
        if (document.title === TAB_TITLE) document.title = state.savedTitle;
        state.titleSaved = false;
      }
      var ownIcon = document.getElementById(ICON_ID);
      if (ownIcon) ownIcon.remove();
      iconRels.forEach(function (rel, link) {
        if (link.isConnected && link.getAttribute('rel') === 'zhihu-moyu-original-icon') link.setAttribute('rel', rel);
      });
      iconRels.clear();
    }
  }

  function watchHead() {
    if (!document.head || headObserver) return false;
    applyBossTitle();
    headObserver = new MutationObserver(function (records) {
      if (!(state.compact || state.boss)) return;
      var changed = records.some(function (record) {
        var target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
        if (target && target.matches('title, link[rel~="icon"], link[rel="apple-touch-icon"], link[rel="mask-icon"], #' + ICON_ID)) return true;
        if (record.type !== 'childList') return false;
        return Array.from(record.addedNodes).concat(Array.from(record.removedNodes)).some(function (node) {
          return node.nodeType === 1 && node.matches('title, link[rel~="icon"], link[rel="apple-touch-icon"], link[rel="mask-icon"], #' + ICON_ID);
        });
      });
      if (changed) applyBossTitle();
    });
    headObserver.observe(document.head, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['rel', 'href'] });
    return true;
  }

  function isDecorativeImage(img, media) {
    if (!img) return false;
    if (img.closest(MEDIA_EXCLUDE_SELECTOR)) return true;
    var labels = ['alt', 'title', 'aria-label'].map(function (name) {
      return (img.getAttribute(name) || '').trim();
    });
    if (labels.some(function (label) {
      return /^(?:头像|用户头像|知乎|知乎图标|知乎标志|图标|表情|表情包|贴纸|emoji|emoticon|sticker|avatar|icon|logo)$/i.test(label) ||
        /^\[[^\[\]\r\n]{1,20}\]$/.test(label);
    })) return true;
    var sources = [img.getAttribute('src'), img.getAttribute('data-src'), img.currentSrc];
    if (sources.some(function (src) {
      if (!src || /^data:/i.test(src)) return false;
      return /(?:^|[\/_.-])(?:emoji|emoticon|sticker|avatar|icon|logo)(?:[\/_.-]|$)/i.test(src.split('?')[0]);
    })) return true;
    // 只把具有实际小尺寸的图像视为内联装饰；零尺寸（未加载/已折叠）不作依据。
    var w = Number(img.getAttribute('width')) || 0;
    var h = Number(img.getAttribute('height')) || 0;
    if (w > 0 && h > 0 && w <= 48 && h <= 48) return true;
    if (img.naturalWidth > 0 && img.naturalHeight > 0 &&
        img.naturalWidth <= 48 && img.naturalHeight <= 48) return true;
    if (media && media.getAttribute(MEDIA_ATTR) === 'closed') return false;
    var rect = img.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && rect.width <= 48 && rect.height <= 48;
  }

  // Batch shared ancestor visibility checks; read all styles before writing any DOM.
  function hiddenByAncestor(el, cache) {
    if (!el || el === document.body) return false;
    if (cache.has(el)) return cache.get(el);
    var style = window.getComputedStyle(el);
    var hidden = style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse' ||
      hiddenByAncestor(el.parentElement, cache);
    cache.set(el, hidden);
    return hidden;
  }

  function isContentMedia(media, cache) {
    if (!media.isConnected || !media.matches(MEDIA_SELECTOR) || !media.parentNode) return false;
    if (!media.closest(MEDIA_CONTENT_SELECTOR) || media.closest(MEDIA_EXCLUDE_SELECTOR)) return false;
    if (media.tagName === 'PICTURE') {
      var inner = media.querySelector('img');
      if (!inner || isDecorativeImage(inner, media)) return false;
    }
    if (media.tagName === 'IMG' && isDecorativeImage(media, media)) return false;
    if (hiddenByAncestor(media.parentElement, cache)) return false;
    if (!media.hasAttribute(MEDIA_ATTR)) {
      var ownStyle = window.getComputedStyle(media);
      if (ownStyle.display === 'none' || ownStyle.visibility === 'hidden' || ownStyle.visibility === 'collapse') return false;
    }
    return true;
  }

  function mediaEnabled() {
    return state.compact && !isSigninPage() && state.hideImages;
  }

  function removeMediaControl(media) {
    var control = mediaButtons.get(media);
    if (control) control.remove();
    media.removeAttribute(MEDIA_ATTR);
    mediaButtons.delete(media);
  }

  function clearMedia() {
    mediaButtons.forEach(function (_, media) { removeMediaControl(media); });
    pendingMedia.clear();
    dirtyMediaRoots.clear();
  }

  function addMediaControl(media) {
    var button = document.createElement('span');
    var label = media.tagName === 'VIDEO' ? '视频' : '图片';
    button.className = 'zhihu-moyu-media-toggle';
    button.setAttribute('role', 'button');
    button.setAttribute('tabindex', '0');
    button.setAttribute('aria-expanded', 'false');
    button.textContent = '显示' + label;
    button.title = '点击展开' + label;
    media.setAttribute(MEDIA_ATTR, 'closed');
    function toggle(event) {
      event.preventDefault();
      event.stopImmediatePropagation();
      var open = media.getAttribute(MEDIA_ATTR) !== 'open';
      media.setAttribute(MEDIA_ATTR, open ? 'open' : 'closed');
      button.setAttribute('aria-expanded', String(open));
      button.textContent = (open ? '收起' : '显示') + label;
      button.title = (open ? '点击收起' : '点击展开') + label;
    }
    button.addEventListener('click', toggle, true);
    button.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' || event.key === ' ') toggle(event);
    }, true);
    mediaButtons.set(media, button);
    media.parentNode.insertBefore(button, media);
  }

  var pendingMedia = new Set();
  var dirtyMediaRoots = new Set();
  var MAX_MEDIA_BATCH = 96;
  var MAX_DIRTY_ROOTS = 160;
  var fullMedia = false;

  function normalizedMedia(node) {
    if (!node || node.nodeType !== 1) return null;
    if (node.tagName === 'IMG' || node.tagName === 'SOURCE') return node.closest('picture') || (node.tagName === 'IMG' ? node : null);
    return node.matches('picture,video') ? node : null;
  }

  function enqueueMedia(node) {
    var media = normalizedMedia(node);
    if (media) pendingMedia.add(media);
  }

  function collectMedia(root) {
    if (!root || root.nodeType !== 1) return;
    enqueueMedia(root);
    root.querySelectorAll(MEDIA_RAW_SELECTOR).forEach(enqueueMedia);
  }

  function queueMediaRoot(root) {
    if (!mediaEnabled() || !root || root.nodeType !== 1 || fullMedia) return;
    if (root.matches(MEDIA_RAW_SELECTOR + ',source')) { enqueueMedia(root); return; }
    if (!root.querySelector(MEDIA_RAW_SELECTOR)) return;
    if (dirtyMediaRoots.size >= MAX_DIRTY_ROOTS) {
      fullMedia = true;
      dirtyMediaRoots.clear();
    } else {
      dirtyMediaRoots.add(root);
    }
  }

  function syncMedia(force) {
    if (!document.body) return;
    if (lastMediaLocation !== location.href) {
      lastMediaLocation = location.href;
      clearMedia();
      force = true;
    }
    if (!mediaEnabled()) { clearMedia(); fullMedia = false; return; }
    if (force || fullMedia) {
      fullMedia = false;
      dirtyMediaRoots.clear();
      mediaButtons.forEach(function (_, media) { pendingMedia.add(media); });
      collectMedia(document.body);
    } else {
      // Do not scan nested dirty roots twice.
      dirtyMediaRoots.forEach(function (root) {
        var p = root.parentElement;
        while (p && !dirtyMediaRoots.has(p)) p = p.parentElement;
        if (!p) collectMedia(root);
      });
      dirtyMediaRoots.clear();
    }
    var batch = [];
    var cache = new WeakMap();
    for (var media of pendingMedia) {
      pendingMedia.delete(media);
      batch.push([media, isContentMedia(media, cache)]);
      if (batch.length >= MAX_MEDIA_BATCH) break;
    }
    // Separate reads and writes, avoiding repeated forced style/layout calculation.
    batch.forEach(function (entry) {
      var media = entry[0];
      var control = mediaButtons.get(media);
      if (!entry[1]) {
        if (control) removeMediaControl(media);
      } else if (!control) {
        addMediaControl(media);
      } else if (control.parentNode !== media.parentNode || control.nextSibling !== media) {
        if (media.parentNode) media.parentNode.insertBefore(control, media);
      }
    });
    if (pendingMedia.size) schedulePatrol(false, true);
  }

  function normalizeText(text) {
    return String(text || '').replace(/\s+/g, '').trim();
  }

  function isStructural(el) {
    if (!el || el.nodeType !== 1 || !el.matches) return false;
    return el.matches(
      'html, body, #root, main, .App-main, .Topstory-container, .Topstory-mainColumn, .TopstoryMain, .Question-mainColumn, .QuestionPage, .Search-container, #SearchMain, .SearchMain, .Post-Main, .Post-NormalMain, .Question-sideColumn, .Topstory-sideColumn, .GlobalSideBar, [data-zhihu-moyu-row], [data-zhihu-moyu-sidebar], [data-zhihu-moyu-hotsearch], .HotSearchCard'
    );
  }

  function forceHide(el, reason) {
    if (!el || el.nodeType !== 1) return;
    if (el.id === BOSS_ID) return;
    if (isStructural(el)) return;
    if (el.classList && el.classList.contains('HotSearchCard')) return;
    if (el.getAttribute && (el.getAttribute('data-moyu-keep') === '1' || el.getAttribute('data-moyu-path') === '1')) return;
    if (el.getAttribute && el.getAttribute('data-zhihu-moyu-hotsearch')) return;
    if (el.getAttribute(HIDE_ATTR) === (reason || '1') && el.style.getPropertyValue('display') === 'none') return;
    el.setAttribute(HIDE_ATTR, reason || '1');
    queueMediaRoot(el);
    el.style.setProperty('display', 'none', 'important');
    el.style.setProperty('visibility', 'hidden', 'important');
    el.style.setProperty('height', '0', 'important');
    el.style.setProperty('max-height', '0', 'important');
    el.style.setProperty('overflow', 'hidden', 'important');
    el.style.setProperty('margin', '0', 'important');
    el.style.setProperty('padding', '0', 'important');
    el.style.setProperty('pointer-events', 'none', 'important');
  }

  function clearForceHide(el) {
    if (!el || el.nodeType !== 1) return;
    el.removeAttribute(HIDE_ATTR);
    queueMediaRoot(el);
    el.style.removeProperty('display');
    el.style.removeProperty('visibility');
    el.style.removeProperty('height');
    el.style.removeProperty('max-height');
    el.style.removeProperty('overflow');
    el.style.removeProperty('margin');
    el.style.removeProperty('padding');
    el.style.removeProperty('pointer-events');
  }

  function wrapperContainsMain(el) {
    if (!el || !el.querySelector) return false;
    return !!el.querySelector('main, .App-main, .QuestionPage, .Topstory-container, .Search-container, .Post-Main, .Post-NormalMain, .ExploreHomePage-ContentSection');
  }

  function isHeaderSpacer(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.matches && (el.matches('main, header, .AppHeader, .App-main, .QuestionPage, .Topstory-container, .Search-container'))) return false;
    if (el.querySelector && el.querySelector('header, .AppHeader, main, input, a, button, img, .Card, .HotSearchCard')) return false;
    if (normalizeText(el.textContent).length > 0) return false;
    var cs = window.getComputedStyle(el);
    var h = el.offsetHeight || parseInt(cs.height, 10) || parseInt(cs.minHeight, 10) || 0;
    return h >= 40 && h <= 96;
  }

  function hideTopBars() {
    var headers = document.querySelectorAll('.AppHeader, header.AppHeader, header[role="banner"]');
    for (var i = 0; i < headers.length; i++) {
      var header = headers[i];
      forceHide(header, 'header');
      var wrap = header.parentElement;
      if (wrap && wrap !== document.body && wrap.id !== 'root' && !wrapperContainsMain(wrap)) {
        var cs = window.getComputedStyle(wrap);
        var pos = cs.position;
        var onlyHeader = wrap.children.length <= 3;
        if ((pos === 'fixed' || pos === 'sticky' || onlyHeader) && !wrapperContainsMain(wrap)) {
          forceHide(wrap, 'header-wrap');
        }
        var afterWrap = wrap.nextElementSibling;
        if (isHeaderSpacer(afterWrap)) forceHide(afterWrap, 'header-spacer');
      }
      var afterHeader = header.nextElementSibling;
      if (isHeaderSpacer(afterHeader)) forceHide(afterHeader, 'header-spacer');
    }
    var holders = document.querySelectorAll('.Sticky--holder');
    for (var j = 0; j < holders.length; j++) forceHide(holders[j], 'sticky-holder');

    if (document.body) {
      var pad = parseInt(window.getComputedStyle(document.body).paddingTop, 10) || 0;
      if (pad >= 32 || document.body.style.paddingTop) {
        if (!document.body.getAttribute('data-zhihu-moyu-pad')) {
          document.body.setAttribute('data-zhihu-moyu-pad', document.body.style.paddingTop || '');
        }
        document.body.style.setProperty('padding-top', '0', 'important');
        document.body.style.setProperty('margin-top', '0', 'important');
      }
    }
  }

  function looksLikeWriteComposer(el) {
    if (!el || el.nodeType !== 1) return false;
    if (isStructural(el)) return false;
    if (el.closest && el.closest('.QuestionHeader, .AnswerItem, .ContentItem, .SearchResultList, .HotSearchCard, .Question-sideColumn, .Topstory-sideColumn')) return false;
    // 信息流容器也会带上「分享此刻的想法」文案，不能整栏隐藏
    if (el.querySelector && el.querySelector('.ContentItem, .TopstoryItem, .HotSearchCard, .Topstory-mainColumn, .Question-mainColumn')) return false;
    var text = normalizeText(el.textContent);
    if (!text || text.length > 120) return false;
    var i;
    for (i = 0; i < WRITE_PHRASES.length; i++) {
      if (text.indexOf(WRITE_PHRASES[i]) !== -1) return true;
    }
    var hasPost = text.indexOf('发想法') !== -1;
    var hasAsk = text.indexOf('提问') !== -1;
    var hasArticle = text.indexOf('写文章') !== -1 || text.indexOf('写回答') !== -1;
    return hasPost && (hasAsk || hasArticle);
  }

  function hideWriteBoxes() {
    var classHits = document.querySelectorAll(
      '.WriteArea, [class*="WriteArea"], .GlobalWrite, .TopstoryWrite, [class*="TopstoryWrite"], .HomeWrite, [class*="HomeWrite"], .WriteIndex, [class*="WriteIndex"], .Topstory-write'
    );
    var i;
    for (i = 0; i < classHits.length; i++) {
      if (classHits[i].closest && classHits[i].closest('.QuestionHeader, .AnswerItem')) continue;
      forceHide(classHits[i], 'write');
    }

    var placeholders = document.querySelectorAll('input[placeholder], textarea[placeholder], [placeholder]');
    for (i = 0; i < placeholders.length; i++) {
      var ph = placeholders[i].getAttribute('placeholder') || '';
      if (/想法/.test(ph) && placeholders[i].closest) {
        var inFeedHead = placeholders[i].closest('.Topstory-mainColumn, .Topstory-container, .TopstoryMain, .WriteArea, [class*="WriteArea"]');
        if (!inFeedHead) continue;
        if (placeholders[i].closest('.AppHeader, header, .SearchBar')) continue;
        var box = placeholders[i].closest('.WriteArea, [class*="WriteArea"], .Card, [class*="WriteIndex"]') || placeholders[i];
        if (box.closest && box.closest('.ContentItem, .AnswerItem')) continue;
        forceHide(box, 'write');
      }
    }

    var roots = document.querySelectorAll('.Topstory-mainColumn, .TopstoryMain, .Topstory-container');
    for (i = 0; i < roots.length; i++) {
      var root = roots[i];
      var kids = root.children;
      var limit = Math.min(kids.length, 6);
      var k;
      for (k = 0; k < limit; k++) {
        var kid = kids[k];
        if (looksLikeWriteComposer(kid)) {
          forceHide(kid, 'write');
          continue;
        }
        var inner = kid.querySelector && kid.querySelector('.Card, [class*="Write"], button');
        if (inner && looksLikeWriteComposer(kid)) forceHide(kid, 'write');
        else if (looksLikeWriteComposer(inner)) {
          var card = inner.closest('.Card, [class*="WriteArea"]') || kid;
          if (!(card.closest && card.closest('.ContentItem, .AnswerItem'))) forceHide(card, 'write');
        }
      }
    }
  }

  var SIDEBAR_ROOT_SEL = [
    '.GlobalSideBar',
    '.Topstory-sideColumn',
    '.Question-sideColumn',
    '.Post-SideColumn',
    '.Profile-sideColumn',
    '.SearchSideBar',
    '.RecentViewed-side',
    '.RecentViewed-sideColumn',
    '[data-za-detail-view-path-module="RightSideBar"]',
    '[class*="sideColumn"]',
    '[class*="SideColumn"]',
    '[data-zhihu-moyu-sidebar]',
    '[data-moyu-sidebar]'
  ].join(',');

  var MAIN_COL_SEL = '.Topstory-mainColumn, .TopstoryMain, .Question-mainColumn, #SearchMain, .SearchMain, .Post-Main, .Post-NormalMain';

  var OTHER_MODULE_TITLES = [
    '创作中心', '知乎学堂', '知乎直答', '知乎直达', '知乎指南', '返回顶部',
    '我的收藏', '关注的问题', '我的邀请', '相关问题', '相关推荐', '关于作者',
    '推荐关注', '盐选作者', '盐选专栏', '盐选', '付费咨询', '下载知乎客户端',
    '分类圆桌', '更多分类', '帮助中心', '举报中心', '知乎协议', '刘看山',
    '应用', '咨询'
  ];

  function isMainColumn(el) {
    return !!(el && el.nodeType === 1 && el.matches && el.matches(MAIN_COL_SEL));
  }

  function isSearchBarLike(el) {
    if (!el || !el.className || !el.className.toString) return false;
    var cls = el.className.toString();
    return /SearchBar/.test(cls) && !/SideBar/.test(cls);
  }

  function isLikelySidebarRoot(el) {
    if (!el || el.nodeType !== 1 || !el.matches) return false;
    if (isMainColumn(el) || isSearchBarLike(el)) return false;
    if (el.closest && el.closest('.AppHeader, header[role="banner"], ' + MAIN_COL_SEL)) return false;
    if (el.matches(SIDEBAR_ROOT_SEL)) return true;
    var cls = (el.className && el.className.toString) ? el.className.toString() : '';
    if (/(?:^|\s)(?:Global)?SideBar(?:\s|$)/.test(cls) || /(?:sideColumn|SideColumn|SideBar)/.test(cls)) {
      return !/SearchBar/.test(cls);
    }
    return false;
  }

  function outermost(nodes) {
    var list = [];
    var i, j, el, other, contained;
    for (i = 0; i < nodes.length; i++) {
      el = nodes[i];
      if (!el) continue;
      contained = false;
      for (j = 0; j < nodes.length; j++) {
        other = nodes[j];
        if (other && other !== el && other.contains(el)) {
          contained = true;
          break;
        }
      }
      if (!contained) list.push(el);
    }
    return list;
  }

  function looksLikeSidebarColumn(el) {
    if (!el || el.nodeType !== 1) return false;
    if (isLikelySidebarRoot(el)) return true;
    if (el.getAttribute && el.getAttribute('data-za-detail-view-path-module') === 'RightSideBar') return true;
    if (el.querySelector && el.querySelector('.HotSearchCard, [class*="HotSearch"], .AppBanner')) return true;
    var text = el.textContent || '';
    if (text.indexOf('大家都在搜') !== -1) return true;
    if (text.indexOf('创作中心') !== -1 || text.indexOf('相关问题') !== -1 || text.indexOf('相关推荐') !== -1 || text.indexOf('关于作者') !== -1) return true;
    return false;
  }

  function getSidebarRoots() {
    var found = [];
    var seen = new Set();
    function add(el) {
      if (!el || el.nodeType !== 1 || seen.has(el)) return;
      if (el.id === 'root' || el === document.body || el === document.documentElement) return;
      if (isMainColumn(el) || isSearchBarLike(el)) return;
      if (el.closest && el.closest('.AppHeader, header[role="banner"]')) return;
      seen.add(el);
      found.push(el);
    }

    var nodes = document.querySelectorAll(SIDEBAR_ROOT_SEL);
    var i;
    for (i = 0; i < nodes.length; i++) add(nodes[i]);

    var sides = document.querySelectorAll('[class*="SideBar"]');
    for (i = 0; i < sides.length; i++) {
      if (!isSearchBarLike(sides[i])) add(sides[i]);
    }

    var mains = document.querySelectorAll(MAIN_COL_SEL);
    for (i = 0; i < mains.length; i++) {
      var parent = mains[i].parentElement;
      if (!parent) continue;
      var kids = parent.children;
      var k;
      for (k = 0; k < kids.length; k++) {
        var kid = kids[k];
        if (kid === mains[i] || isMainColumn(kid)) continue;
        if (kid.matches && kid.matches('header, footer, script, style, link, .QuestionHeader, .PageHeader, .AppHeader, nav')) continue;
        if (!looksLikeSidebarColumn(kid)) continue;
        add(kid);
      }
    }
    return outermost(found);
  }

  function sidebarRootOf(el) {
    if (!el) return null;
    var node = el;
    var fallback = null;
    while (node && node !== document.body) {
      if (isLikelySidebarRoot(node)) fallback = node;
      if ((node.parentElement && isMainColumn(node.nextElementSibling)) || (node.parentElement && isMainColumn(node.previousElementSibling))) {
        return isLikelySidebarRoot(node) ? node : (fallback || node);
      }
      var p = node.parentElement;
      if (p) {
        var sibs = p.children;
        var s;
        for (s = 0; s < sibs.length; s++) {
          if (sibs[s] !== node && isMainColumn(sibs[s])) return fallback || node;
        }
      }
      node = node.parentElement;
    }
    if (fallback) return fallback;
    var roots = getSidebarRoots();
    for (var i = 0; i < roots.length; i++) {
      if (roots[i].contains(el)) return roots[i];
    }
    return null;
  }

  function isModuleTitleText(text) {
    var t = normalizeText(text);
    if (!t || t.length > 24) return '';
    if (t === '大家都在搜') return 'hot';
    for (var i = 0; i < OTHER_MODULE_TITLES.length; i++) {
      if (t === OTHER_MODULE_TITLES[i]) return 'other';
    }
    return '';
  }

  function elementOwnOrShortText(el) {
    if (!el) return '';
    var t = normalizeText(el.textContent);
    if (t.length <= 24) return t;
    var own = '';
    var child = el.firstChild;
    while (child) {
      if (child.nodeType === 3) own += child.nodeValue;
      child = child.nextSibling;
    }
    return normalizeText(own);
  }

  function hasOtherModuleTitle(scope, titleEl) {
    if (!scope || !scope.querySelectorAll) return false;
    var els = scope.querySelectorAll('h1,h2,h3,h4,h5,h6,a,button,div,span,strong,p,li,[role="heading"],[class*="title"],[class*="Title"],[class*="header"],[class*="Header"]');
    var i;
    for (i = 0; i < els.length; i++) {
      var el = els[i];
      if (titleEl && (el === titleEl || (titleEl.contains && titleEl.contains(el)))) continue;
      if (isModuleTitleText(elementOwnOrShortText(el)) === 'other') return true;
      if (isModuleTitleText(normalizeText(el.textContent)) === 'other' && normalizeText(el.textContent).length <= 24) return true;
    }
    return false;
  }

  function findHotSearchTitles(root) {
    root = root || document;
    var titles = [];
    var seen = new Set();
    function add(el) {
      if (!el || el.nodeType !== 1 || seen.has(el)) return;
      if (el.closest && el.closest('.AppHeader, header[role="banner"], .ContentItem, .AnswerItem, .WriteArea')) return;
      seen.add(el);
      titles.push(el);
    }

    try {
      if (typeof document.evaluate === 'function') {
        var snap = document.evaluate(
          ".//*[text()[normalize-space()='大家都在搜']]",
          root.nodeType ? root : document,
          null,
          XPathResult.ORDERED_NODE_SNAPSHOT_TYPE,
          null
        );
        var i;
        for (i = 0; i < snap.snapshotLength; i++) add(snap.snapshotItem(i));
      }
    } catch (e) { /* ignore xpath errors */ }

    if (!titles.length) {
      var nodes = (root.querySelectorAll ? root : document).querySelectorAll(
        '.HotSearchCard-title, [class*="HotSearchCard-title"], h1, h2, h3, h4, h5, h6, [role="heading"]'
      );
      var j;
      for (j = 0; j < nodes.length; j++) {
        if (normalizeText(nodes[j].textContent) === '大家都在搜') add(nodes[j]);
      }
    }
    return titles;
  }

  function isHotSearchCard(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.classList && el.classList.contains('HotSearchCard')) return true;
    var cls = (el.className && el.className.toString) ? el.className.toString() : '';
    return /(?:^|\s)HotSearchCard(?:\s|$)/.test(cls);
  }

  function cardFromTitle(el) {
    if (!el) return null;
    return el.closest('.HotSearchCard, .Card, section, [class*="HotSearch"]') || el.parentElement;
  }

  function findHotSearchCards(root) {
    var titles = findHotSearchTitles(root || document);
    var found = [];
    var seen = new Set();
    var i;
    for (i = 0; i < titles.length; i++) {
      var card = locateKeepModule(titles[i]) || cardFromTitle(titles[i]);
      if (card && !seen.has(card)) {
        seen.add(card);
        found.push(card);
      }
    }
    return found;
  }

  function startsWithOtherModule(el) {
    if (!el) return false;
    if (isModuleTitleText(elementOwnOrShortText(el)) === 'other') return true;
    if (isModuleTitleText(normalizeText(el.textContent)) === 'other' && normalizeText(el.textContent).length <= 24) return true;
    var first = el.firstElementChild;
    var steps = 0;
    while (first && steps < 3) {
      if (isModuleTitleText(elementOwnOrShortText(first)) === 'other') return true;
      first = first.firstElementChild;
      steps += 1;
    }
    return false;
  }

  function locateKeepModule(titleEl) {
    if (!titleEl) return null;
    var root = sidebarRootOf(titleEl);
    var keep = titleEl;
    var node = titleEl.parentElement;
    while (node && node !== document.body && node !== document.documentElement) {
      if (root && node === root) break;
      if (isMainColumn(node) || (node.id === 'root') || (node.tagName === 'MAIN')) break;
      if (hasOtherModuleTitle(node, titleEl)) break;
      keep = node;
      node = node.parentElement;
    }
    return keep;
  }

  function expandKeepNodes(titleEl, keep) {
    var nodes = [keep];
    if (keep !== titleEl && keep.contains && keep.contains(titleEl) && !hasOtherModuleTitle(keep, titleEl)) {
      return nodes;
    }
    var start = (keep === titleEl || (keep.contains && keep.contains(titleEl))) ? keep : titleEl;
    var sib = start.nextElementSibling;
    while (sib) {
      if (startsWithOtherModule(sib)) break;
      if (hasOtherModuleTitle(sib, titleEl) && isModuleTitleText(elementOwnOrShortText(sib)) !== 'hot') break;
      nodes.push(sib);
      sib = sib.nextElementSibling;
    }
    return nodes;
  }

  function clearSidebarMarks() {
    var old = document.querySelectorAll('[data-moyu-keep], [data-moyu-path], [data-moyu-sidebar], [data-zhihu-moyu-sidebar], [data-zhihu-moyu-hotsearch]');
    var i;
    for (i = 0; i < old.length; i++) {
      old[i].removeAttribute('data-moyu-keep');
      old[i].removeAttribute('data-moyu-path');
      old[i].removeAttribute('data-moyu-sidebar');
      old[i].removeAttribute('data-zhihu-moyu-sidebar');
      old[i].removeAttribute('data-zhihu-moyu-hotsearch');
    }
    var hidden = document.querySelectorAll('[' + HIDE_ATTR + '="sidebar"]');
    for (i = 0; i < hidden.length; i++) clearForceHide(hidden[i]);
  }

  function markPath(keepNode, root) {
    var node = keepNode;
    while (node && node !== document.body) {
      if (node === keepNode) node.setAttribute('data-moyu-keep', '1');
      node.setAttribute('data-moyu-path', '1');
      if (node === root) break;
      node = node.parentElement;
    }
  }

  function hideUnmarkedSiblings(root) {
    if (!root) return;
    var stack = [root];
    while (stack.length) {
      var cur = stack.pop();
      var kids = cur.children;
      var i;
      for (i = 0; i < kids.length; i++) {
        var kid = kids[i];
        if (kid.getAttribute('data-moyu-keep') === '1') continue;
        if (kid.getAttribute('data-moyu-path') === '1') {
          stack.push(kid);
          continue;
        }
        forceHide(kid, 'sidebar');
      }
    }
  }

  function enableSticky(el) {
    if (!el) return;
    el.style.setProperty('position', 'sticky', 'important');
    el.style.setProperty('top', '12px', 'important');
    el.style.setProperty('z-index', '4', 'important');
    el.style.setProperty('align-self', 'flex-start', 'important');
    el.style.setProperty('overflow', 'visible', 'important');
    el.setAttribute('data-zhihu-moyu-sticky', '1');
    var node = el.parentElement;
    var steps = 0;
    while (node && steps < 8 && node !== document.body) {
      var cs = window.getComputedStyle(node);
      if (cs.overflow === 'hidden' || cs.overflowY === 'hidden' || cs.overflowX === 'hidden') {
        node.style.setProperty('overflow', 'visible', 'important');
        node.setAttribute('data-zhihu-moyu-overflow', '1');
      }
      node = node.parentElement;
      steps += 1;
    }
  }

  function layoutRow(main, side) {
    if (!main || !side || !main.parentElement) return;
    if (main.parentElement === side.parentElement) {
      main.parentElement.setAttribute('data-zhihu-moyu-row', '1');
    }
  }

  function hideWholeSidebarContent(root) {
    if (!root) return;
    root.setAttribute('data-moyu-sidebar', '1');
    root.setAttribute('data-zhihu-moyu-sidebar', '1');
    var kids = root.children;
    var i;
    for (i = 0; i < kids.length; i++) forceHide(kids[i], 'sidebar');
  }

  function keepHotSearchInSidebar() {
    clearSidebarMarks();

    var sidebarRoots = getSidebarRoots();
    var titles = [];
    sidebarRoots.forEach(function (root) { titles = titles.concat(findHotSearchTitles(root)); });
    if (!titles.length) titles = findHotSearchTitles(document);
    var usedRoots = new Set();
    var i;

    // 若上一版曾把卡片移到正文上方的宿主，先尝试放回右栏
    var staleHost = document.getElementById('zhihu-moyu-hotsearch');
    if (staleHost) {
      var moved = staleHost.querySelector('.HotSearchCard, [data-moyu-keep]');
      var oldSide = document.querySelector(SIDEBAR_ROOT_SEL);
      if (moved && oldSide) oldSide.appendChild(moved);
      if (staleHost.parentElement && !staleHost.querySelector('.HotSearchCard')) {
        staleHost.parentElement.removeChild(staleHost);
      }
    }

    for (i = 0; i < titles.length; i++) {
      var titleEl = titles[i];
      var keep = locateKeepModule(titleEl);
      if (!keep) continue;
      var root = sidebarRootOf(titleEl) || sidebarRootOf(keep);
      var keepNodes = expandKeepNodes(titleEl, keep);
      var k;
      for (k = 0; k < keepNodes.length; k++) {
        keepNodes[k].setAttribute('data-moyu-keep', '1');
        keepNodes[k].setAttribute('data-zhihu-moyu-hotsearch', '1');
        markPath(keepNodes[k], root || keepNodes[k]);
      }
      if (root) {
        root.setAttribute('data-moyu-sidebar', '1');
        root.setAttribute('data-zhihu-moyu-sidebar', '1');
        usedRoots.add(root);
        hideUnmarkedSiblings(root);
        if (root) {
          root.style.setProperty('overflow', 'visible', 'important');
          root.setAttribute('data-zhihu-moyu-overflow', '1');
        }
        enableSticky(keep);
        var main = document.querySelector(MAIN_COL_SEL);
        layoutRow(main, root);
      } else {
        enableSticky(keep);
      }
    }

    var roots = getSidebarRoots();
    for (i = 0; i < roots.length; i++) {
      if (usedRoots.has(roots[i])) continue;
      if (roots[i].querySelector && roots[i].querySelector('[data-moyu-keep]')) continue;
      hideWholeSidebarContent(roots[i]);
      var mainCol = document.querySelector(MAIN_COL_SEL);
      layoutRow(mainCol, roots[i]);
    }
  }

  function closeLoginModals() {
    if (!state.compact || isSigninPage()) return;
    var closed = false;
    var wrappers = document.querySelectorAll('.Modal-wrapper, .Modal');
    for (var i = 0; i < wrappers.length; i++) {
      var el = wrappers[i];
      if (!el.querySelector('.SignContainer, .SignFlow, .Login-content')) continue;
      var closeBtn = el.querySelector('.Modal-closeButton, .SignFlowQRImage-closeButton');
      if (closeBtn && closeBtn.click) {
        try { closeBtn.click(); closed = true; } catch (e) { /* ignore */ }
      }
    }
    return closed;
  }

  function restoreHidden() {
    var marked = document.querySelectorAll('[' + HIDE_ATTR + ']');
    for (var i = 0; i < marked.length; i++) clearForceHide(marked[i]);

    var sticky = document.querySelectorAll('[data-zhihu-moyu-sticky]');
    for (var s = 0; s < sticky.length; s++) {
      sticky[s].style.removeProperty('position');
      sticky[s].style.removeProperty('top');
      sticky[s].style.removeProperty('z-index');
      sticky[s].style.removeProperty('align-self');
      sticky[s].removeAttribute('data-zhihu-moyu-sticky');
    }

    var overflows = document.querySelectorAll('[data-zhihu-moyu-overflow]');
    for (var o = 0; o < overflows.length; o++) {
      overflows[o].style.removeProperty('overflow');
      overflows[o].removeAttribute('data-zhihu-moyu-overflow');
    }

    var rows = document.querySelectorAll('[data-zhihu-moyu-row]');
    for (var r = 0; r < rows.length; r++) rows[r].removeAttribute('data-zhihu-moyu-row');

    var sides = document.querySelectorAll('[data-zhihu-moyu-sidebar], [data-zhihu-moyu-hotsearch], [data-moyu-keep], [data-moyu-path], [data-moyu-sidebar]');
    for (var d = 0; d < sides.length; d++) {
      sides[d].removeAttribute('data-zhihu-moyu-sidebar');
      sides[d].removeAttribute('data-zhihu-moyu-hotsearch');
      sides[d].removeAttribute('data-moyu-keep');
      sides[d].removeAttribute('data-moyu-path');
      sides[d].removeAttribute('data-moyu-sidebar');
    }

    if (document.body && document.body.hasAttribute('data-zhihu-moyu-pad')) {
      var prev = document.body.getAttribute('data-zhihu-moyu-pad') || '';
      document.body.style.removeProperty('padding-top');
      document.body.style.removeProperty('margin-top');
      if (prev) document.body.style.paddingTop = prev;
      document.body.removeAttribute('data-zhihu-moyu-pad');
    }
  }

  var bodyObserver;
  var bodyObserverOptions = {
    childList: true, subtree: true, attributes: true,
    attributeFilter: ['class', 'src', 'srcset', 'data-src', 'alt', 'title',
      'aria-label', 'aria-hidden', 'width', 'height', 'hidden', 'contenteditable',
      'data-emoji', 'data-emoticon', 'data-sticker', 'placeholder']
  };
  var layoutDirty = false;
  var patrolTimer = null;
  var lastLayoutTime = 0;
  var lastLocation = location.href;
  var wasCompact = null;
  var LAYOUT_INTERVAL = 450;
  var LAYOUT_SEL = '.AppHeader,header[role="banner"],.Sticky--holder,.WriteArea,[class*="WriteArea"],.GlobalWrite,.TopstoryWrite,[class*="TopstoryWrite"],.HomeWrite,[class*="HomeWrite"],.WriteIndex,[class*="WriteIndex"],.Topstory-write,.Modal-wrapper,.Modal,.SignContainer,.SignFlow,.Login-content,.HotSearchCard,[class*="HotSearch"],[data-moyu-sidebar],[data-zhihu-moyu-sidebar],' + SIDEBAR_ROOT_SEL + ',' + MAIN_COL_SEL;

  function observeBody() {
    if (bodyObserver && document.documentElement) bodyObserver.observe(document.documentElement, bodyObserverOptions);
  }

  function withObserverPaused(fn) {
    // Our own insertions/removals must not restart the patrol.
    if (bodyObserver) {
      var records = bodyObserver.takeRecords();
      if (records.length) processMutations(records);
      bodyObserver.disconnect();
    }
    try { fn(); } finally { observeBody(); }
  }

  function patrolLayout() {
    applyRootClasses();
    applyBossTitle();
    ensureBossOverlay();
    var compact = state.compact && !isSigninPage();
    if (compact) {
      hideTopBars();
      hideWriteBoxes();
      keepHotSearchInSidebar();
      if (closeLoginModals() && mediaEnabled()) fullMedia = true;
    } else if (wasCompact !== false) {
      restoreHidden();
    }
    wasCompact = compact;
    lastLayoutTime = Date.now();
  }

  function flushPatrol(force) {
    patrolTimer = null;
    if (document.hidden && !force) { layoutDirty = true; fullMedia = true; pendingMedia.clear(); dirtyMediaRoots.clear(); return; }
    var navigation = lastLocation !== location.href;
    if (navigation) { lastLocation = location.href; layoutDirty = true; fullMedia = true; }
    withObserverPaused(function () {
      if (force || (layoutDirty && Date.now() - lastLayoutTime >= LAYOUT_INTERVAL)) {
        layoutDirty = false;
        patrolLayout();
        // forceHide/clearForceHide already queue affected media roots; ordinary layout changes
        // do not rescan the whole feed.
      }
      if (force || fullMedia || pendingMedia.size || dirtyMediaRoots.size || navigation) syncMedia(force);
    });
    if (layoutDirty || pendingMedia.size || dirtyMediaRoots.size || fullMedia) schedulePatrol(false, true);
  }

  function patrol() {
    if (patrolTimer !== null) { clearTimeout(patrolTimer); patrolTimer = null; }
    flushPatrol(true);
  }

  function schedulePatrol(layout, media) {
    if (layout) layoutDirty = true;
    if (document.hidden) {
      if (layout || media || lastLocation !== location.href) { fullMedia = true; layoutDirty = true; }
      pendingMedia.clear();
      dirtyMediaRoots.clear();
      return;
    }
    if (patrolTimer !== null) return;
    var delay = (pendingMedia.size || dirtyMediaRoots.size || fullMedia) ? 70 :
      (layoutDirty ? Math.max(70, LAYOUT_INTERVAL - (Date.now() - lastLayoutTime)) : 120);
    patrolTimer = setTimeout(function () { flushPatrol(false); }, delay);
  }

  function setCompact(on) {
    saveSetting('compact', !!on);
    patrol();
  }

  function setBoss(on) {
    saveSetting('boss', !!on);
    withObserverPaused(function () {
      ensureBossOverlay();
      applyRootClasses();
      applyBossTitle();
    });
  }

  function toggleHideImages() {
    saveSetting('hideImages', !state.hideImages);
    withObserverPaused(function () {
      applyRootClasses();
      syncMedia(true);
    });
    return state.hideImages;
  }

  function onKeydown(event) {
    if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      var key = event.key || '';
      if (key === 'z' || key === 'Z') {
        event.preventDefault();
        setBoss(!state.boss);
        return;
      }
      if (key === 'x' || key === 'X') {
        event.preventDefault();
        setCompact(!state.compact);
        return;
      }
    }
    if (event.key === 'Escape' || event.key === 'Esc') {
      var now = Date.now();
      if (now - state.lastEsc <= ESC_WINDOW_MS) {
        state.lastEsc = 0;
        event.preventDefault();
        setBoss(!state.boss);
      } else {
        state.lastEsc = now;
      }
    }
  }

  function hookHistory() {
    var names = ['pushState', 'replaceState'];
    for (var i = 0; i < names.length; i++) {
      (function (name) {
        var original = history[name];
        if (typeof original !== 'function') return;
        history[name] = function () {
          var result = original.apply(this, arguments);
          schedulePatrol(true, true);
          return result;
        };
      })(names[i]);
    }
    window.addEventListener('popstate', function () { schedulePatrol(true, true); });
  }

  function isOwnNode(node) {
    var el = node.nodeType === 1 ? node : node.parentElement;
    return !!(el && (el.id === BOSS_ID || el.id === STYLE_ID || el.id === ICON_ID || el.closest('.zhihu-moyu-media-toggle')));
  }

  function structuralNode(node) {
    return node && node.nodeType === 1 && (node.matches(LAYOUT_SEL) || node.querySelector(LAYOUT_SEL));
  }

  function processMutations(records) {
    if (document.hidden) {
      // Background tabs keep only one dirty bit, not an unbounded queue.
      if (state.compact && !isSigninPage()) { layoutDirty = true; fullMedia = mediaEnabled(); }
      return;
    }
    if (lastLocation !== location.href) {
      layoutDirty = true; fullMedia = true;
    }
    if (!state.compact || isSigninPage()) {
      if (layoutDirty) schedulePatrol(true, true);
      return;
    }
    var media = false, layout = false;
    records.forEach(function (record) {
      var target = record.target;
      if (!target || isOwnNode(target) || (document.head && document.head.contains(target))) return;
      if (record.type === 'attributes') {
        if (target === document.documentElement || target === document.body) return;
        // Source/size/label changes are relevant only to the affected media.
        if (target.matches(MEDIA_RAW_SELECTOR + ',source')) {
          if (mediaEnabled()) { enqueueMedia(target); media = true; }
        } else if (['class','hidden','aria-hidden','contenteditable','data-emoji','data-emoticon','data-sticker'].indexOf(record.attributeName) !== -1) {
          queueMediaRoot(target);
          if (target.matches(LAYOUT_SEL) || target.closest(SIDEBAR_ROOT_SEL + ',.Modal-wrapper,.AppHeader')) layout = true;
          media = media || dirtyMediaRoots.size > 0 || fullMedia;
        } else if (record.attributeName === 'placeholder' && /想法/.test(target.getAttribute('placeholder') || '')) {
          layout = true;
        }
      } else {
        if (target.nodeType === 1 && target.closest(SIDEBAR_ROOT_SEL + ',.Modal-wrapper,.AppHeader,.WriteArea')) layout = true;
        if (mediaEnabled() && normalizedMedia(target)) { enqueueMedia(target); media = true; }
        Array.from(record.addedNodes).concat(Array.from(record.removedNodes)).forEach(function (node) {
          if (node.nodeType !== 1) return;
          if (isOwnNode(node)) {
            if (node.matches('.zhihu-moyu-media-toggle') && !node.isConnected) queueMediaRoot(target);
            return;
          }
          queueMediaRoot(node);
          if (structuralNode(node)) layout = true;
          // A generic composer may be inserted next to the feed, even without a known class.
          if (node.parentElement && node.parentElement.matches('.Topstory-mainColumn,.TopstoryMain,.Topstory-container') &&
              node.parentElement.children.length <= 6) layout = true;
        });
        media = media || pendingMedia.size > 0 || dirtyMediaRoots.size > 0 || fullMedia;
      }
    });
    if (layout || media || layoutDirty || fullMedia) schedulePatrol(layout, media);
  }

  function startObserver() {
    if (!document.documentElement || typeof MutationObserver !== 'function' || bodyObserver) return;
    bodyObserver = new MutationObserver(processMutations);
    observeBody();
    document.addEventListener('load', function (event) {
      if (!mediaEnabled() || !event.target || event.target.tagName !== 'IMG') return;
      if (document.hidden) { fullMedia = true; return; }
      if (!event.target.closest(MEDIA_CONTENT_SELECTOR) && !mediaButtons.has(event.target)) return;
      enqueueMedia(event.target);
      schedulePatrol(false, true);
    }, true);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        if (patrolTimer !== null) { clearTimeout(patrolTimer); patrolTimer = null; }
        if (pendingMedia.size || dirtyMediaRoots.size) fullMedia = true;
        pendingMedia.clear(); dirtyMediaRoots.clear();
      } else if (layoutDirty || fullMedia || lastLocation !== location.href) {
        schedulePatrol(true, true);
      }
    });
  }

  function registerMenu() {
    if (typeof GM_registerMenuCommand !== 'function') return;
    try {
      GM_registerMenuCommand('切换精简模式（Alt+X）', function () {
        setCompact(!state.compact);
      });
      GM_registerMenuCommand('老板键隐藏/恢复页面（Alt+Z 或连按 Esc）', function () {
        setBoss(!state.boss);
      });
      GM_registerMenuCommand('切换图片逐张折叠', function () {
        toggleHideImages();
      });
    } catch (e) { /* ignore */ }
  }

  function bootstrap() {
    loadSettings();
    function prepare() {
      if (!document.documentElement) return false;
      injectStyle();
      applyRootClasses();
      watchHead();
      return true;
    }
    prepare();
    if (!document.head || !document.documentElement) {
      var early = new MutationObserver(function () {
        if (prepare() && watchHead()) early.disconnect();
        else if (document.head && headObserver) early.disconnect();
      });
      early.observe(document, { childList: true, subtree: true });
    }
    hookHistory();
    document.addEventListener('keydown', onKeydown, true);
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function () {
        prepare();
        startObserver();
        if (document.hidden) schedulePatrol(true, true); else patrol();
      }, { once: true });
    } else {
      startObserver();
      if (document.hidden) schedulePatrol(true, true); else patrol();
    }
    // Only observe changes after initial setup; no periodic whole-page sweeps.
    registerMenu();
  }

  window.__zhihuMoyu = {
    version: '1.2.3',
    getState: function () {
      return { compact: state.compact, boss: state.boss, hideImages: state.hideImages };
    },
    setCompact: setCompact,
    setBoss: setBoss,
    toggleHideImages: toggleHideImages,
    findHotSearchCards: findHotSearchCards,
    patrol: patrol,
    BOSS_ID: BOSS_ID
  };

  bootstrap();
})();
