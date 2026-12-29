// ==UserScript==
// @name         知乎摸鱼阅读
// @namespace    zhihu-moyu
// @version      1.2.4
// @updateURL    https://scripts.fengbujue.com/misc/zhihu-moyu.meta.js
// @downloadURL  https://scripts.fengbujue.com/misc/zhihu-moyu.user.js
// @description  CSS轻量版：标签伪装、低饱和控件、点击展开图片/视频、保留热搜；Alt+Z/双Esc老板键、Alt+X精简模式。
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
 * 1.2.4: remove all MutationObservers, recurring scans, layout reads, per-image
 * controls/listeners and history monkeypatches. CSS handles dynamic DOM natively.
 * Title/favicon updates are finite per actual navigation; the site's own icon
 * nodes remain untouched. Images retain their src/srcset and original nodes.
 */
(function () {
  'use strict';
  if (document.getElementById('zhihu-moyu-style')) return;
  var PREFIX = 'zhihu-moyu:', STYLE_ID = 'zhihu-moyu-style', BOSS_ID = 'zhihu-moyu-boss';
  var ICON_ID = 'zhihu-moyu-tab-icon', TAB_TITLE = '新标签页';
  var OPEN = 'data-zhihu-moyu-open', SMALL = 'data-zhihu-moyu-small';
  var ICON_URI = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect x="6" y="4" width="20" height="24" rx="2" fill="#fff" stroke="#888" stroke-width="2"/><path d="M10 10h12M10 15h12M10 20h8" stroke="#aaa" stroke-width="2"/></svg>');
  function tile(label) {
    return 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="96" height="24" viewBox="0 0 96 24"><rect x=".5" y=".5" width="95" height="23" rx="3" fill="#f1f4f7" stroke="#c9d3de"/><text x="48" y="16" text-anchor="middle" font-size="12" font-family="sans-serif" fill="#52667a">' + label + '</text></svg>');
  }
  var IMAGE_TILE = tile('▧ 显示图片'), VIDEO_TILE = tile('▷ 显示视频');
  var CONTENT = ':is(.RichContent-inner,.RichText,.ztext,.Post-RichTextContainer,.Post-RichText,.QuestionRichText,.QuestionHeader-detail,.CommentContent,.CommentItem-content,.CommentItemV2-content,.CommentRichText,.PinContent,.PinItem-content,.RichContent-cover,.ContentItem-image,.ContentItem-video,.Post-TitleImage,.VideoCard,.ZVideoItem)';
  var EXCLUDE = ':is(.AppHeader,.PageHeader,.SearchBar,header[role="banner"],nav,[role="navigation"],[role="toolbar"],footer,.HotSearchCard,.AuthorInfo,.UserLink,.ProfileHeader,[class*="avatar" i],[class*="emoji" i],[class*="emoticon" i],[class*="sticker" i],[class*="icon" i],[class*="logo" i],[class*="badge" i],[data-emoji],[data-emoticon],[data-sticker],[contenteditable="true"],[role="textbox"],.SignContainer,.SignFlow,.WriteArea,[hidden],[aria-hidden="true"])';
  var LABEL_EXCLUDE = ':is([alt="头像"],[alt="用户头像"],[alt="知乎"],[alt="知乎图标"],[alt="图标"],[alt="表情"],[alt="表情包"],[alt="贴纸"],[alt="emoji" i],[alt="avatar" i],[alt="icon" i],[alt="logo" i],[alt^="["][alt$="]"],[src*="/emoji" i],[src*="/avatar" i],[src*="/sticker" i],[src*="/icon" i],[src*="/logo" i])';
  var BASE = CONTENT + ' :is(img,video):not(' + EXCLUDE + ',' + EXCLUDE + ' *,' + LABEL_EXCLUDE + ',[' + SMALL + '])';
  var FOLDED = BASE + ':not([' + OPEN + '])';
  var SIDE = ':is(.GlobalSideBar,.Topstory-sideColumn,.Question-sideColumn,.Post-SideColumn,.Profile-sideColumn,.SearchSideBar,.RecentViewed-side,.RecentViewed-sideColumn,[data-za-detail-view-path-module="RightSideBar"])';
  var state = { compact: true, boss: false, hideImages: true, savedTitle: null, lastEsc: 0 };
  var timer = null, lastURL = location.href, mounted = false;
  function get(key, fallback) {
    try { if (typeof GM_getValue === 'function') return GM_getValue(key, fallback); } catch (_) {}
    try { var v = localStorage.getItem(PREFIX + key); return v === null ? fallback : JSON.parse(v); } catch (_) { return fallback; }
  }
  function set(key, value) {
    try { if (typeof GM_setValue === 'function') { GM_setValue(key, value); return; } } catch (_) {}
    try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); } catch (_) {}
  }
  state.compact = get('compact', true) !== false;
  state.boss = get('boss', false) === true;
  state.hideImages = get('hideImagesV2', true) !== false;
  function signin() { return /^\/(signin|account)(\/|$)/.test(location.pathname); }
  function cssText() {
    var c = 'html.zhihu-moyu-compact', h = 'html.zhihu-moyu-img-hide';
    return [
      c+' {scroll-padding-top:0!important}',
      c+' body {padding-top:0!important;margin-top:0!important}',
      c+' :is(.AppHeader,header[role="banner"],.Sticky--holder,.AppHeader-inner,.WriteArea,.GlobalWrite,.TopstoryWrite,.HomeWrite,.WriteIndex,.Topstory-write,.CornerButtons,.CornerButton,.CornerAnimayedFlex,.KanshanCornerButton,.Card.AppBanner,.AppBanner,.TopstoryItem--advertCard,.PageBottomFooter,.ExploreHomePage-footer,.ExploreHomePage-specialsLogin,.Footer) {display:none!important}',
      c+' header.AppHeader + div:empty {display:none!important}',
      c+' :is(.Topstory-container,.Search-container) {display:flex!important;justify-content:center!important;align-items:stretch!important;gap:16px;max-width:1100px!important;width:auto!important;margin-inline:auto!important}',
      c+' :is(.Question-mainColumn,.Topstory-mainColumn,.TopstoryMain,.Post-Main,.Post-NormalMain,#SearchMain,.SearchMain) {max-width:760px!important;width:100%!important;flex:1 1 694px;float:none!important;margin-inline:0!important}',
      c+' .QuestionHeader {max-width:1100px!important;margin-inline:auto!important}',
      c+' '+SIDE+' {overflow:visible!important;flex:0 0 296px;width:296px!important;float:none!important}',
      c+' '+SIDE+' .Card:not(.HotSearchCard):not(:has(.HotSearchCard)) {display:none!important}',
      c+' '+SIDE+' > :is(.Footer,.GlobalSideBar-category,.GlobalSideBar-nav,.AppBanner,.Card.AppBanner) {display:none!important}',
      c+' .HotSearchCard {position:sticky!important;top:12px!important;z-index:4!important;align-self:flex-start!important;overflow:visible!important}',
      c+' :is([data-za-detail-view-path-module="RelatedQuestions"],.KfeCollection-CreateSaltCard,.Question-mainColumnLogin) {display:none!important}',
      c+' .Modal-wrapper:has(:is(.SignContainer,.SignFlow,.Login-content)) {display:none!important}',
      c+' body.Modal--open {overflow:auto!important}',
      c+' .PageHeader:not(:has(.SearchTabs)) {display:none!important}',
      c+' .PageHeader:has(.SearchTabs) {top:0!important}',
      c+' :is(button,.Button,[role="button"],[role="tab"],[role="switch"],[role="checkbox"],[role="menuitem"],input,select,textarea,.Tag,.Badge) {color:#526b80!important;accent-color:#7890a3!important}',
      c+' :is(.Button--primary,.Button--blue,.Button--green,.Button--red,.Button--orange,.Button--yellow) {color:#526b80!important;border-color:#b8c8d5!important;background-color:#edf2f7!important}',
      c+' :is(.Button--primary,.Button--blue,.Button--green,.Button--red):is([aria-pressed="true"],[aria-selected="true"],.is-active) {color:#fff!important;background-color:#56738f!important;border-color:#56738f!important}',
      c+' :is(.VoteButton--up,.VoteButton--down):not([aria-pressed="true"]):not(.is-active) {background-color:#edf2f7!important;color:#4c6884!important}',
      c+' :is(.VoteButton--up,.VoteButton--down):is([aria-pressed="true"],.is-active) {background-color:#56738f!important;color:#fff!important}',
      c+' :is(.ContentItem-actions,.RichContent-actions,.CommentItemV2-footer,.CommentItem-footer) a {color:#526b80!important}',
      h+' '+FOLDED+' {box-sizing:border-box!important;width:96px!important;height:24px!important;min-width:0!important;min-height:0!important;max-width:100%!important;max-height:24px!important;object-fit:contain!important;vertical-align:middle!important;cursor:pointer!important;background:#f1f4f7!important;outline:none!important}',
      h+' '+FOLDED+':is(img) {content:url("'+IMAGE_TILE+'")!important}',
      h+' '+FOLDED+':is(video) {content:url("'+VIDEO_TILE+'")!important}',
      '#'+BOSS_ID+' {display:none}',
      'html.zhihu-moyu-boss #'+BOSS_ID+' {display:block;position:fixed;inset:0;z-index:2147483646;background:#fff;cursor:default}',
      'html.zhihu-moyu-boss,html.zhihu-moyu-boss body {overflow:hidden!important;background:#fff!important}'
    ].join('\n');
  }
  function applyClasses() {
    var root = document.documentElement;
    if (!root) return;
    var compact = state.compact && !signin();
    root.classList.toggle('zhihu-moyu-compact', compact);
    root.classList.toggle('zhihu-moyu-img-hide', compact && state.hideImages);
    root.classList.toggle('zhihu-moyu-boss', state.boss);
  }
  function ensureStyle() {
    if (!document.documentElement || document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style'); style.id = STYLE_ID; style.textContent = cssText();
    (document.head || document.documentElement).appendChild(style);
  }
  function syncBoss() {
    if (!state.boss || document.getElementById(BOSS_ID) || !document.documentElement) return;
    var overlay = document.createElement('div'); overlay.id = BOSS_ID; overlay.setAttribute('aria-hidden','true');
    (document.body || document.documentElement).appendChild(overlay);
  }
  function syncTitleAndIcon() {
    if (!document.head) return;
    var ownIcon = document.getElementById(ICON_ID);
    if (!state.compact && !state.boss) {
      if (state.savedTitle !== null && document.title === TAB_TITLE) document.title = state.savedTitle;
      state.savedTitle = null; if (ownIcon) ownIcon.remove(); return;
    }
    if (document.hidden) return;
    if (document.title !== TAB_TITLE && (document.head.querySelector('title') || document.readyState !== 'loading')) {
      state.savedTitle = document.title; document.title = TAB_TITLE;
    }
    // Never alter the site's icon nodes; add one stable link just once.
    if (!ownIcon) {
      ownIcon = document.createElement('link'); ownIcon.id = ICON_ID; ownIcon.rel = 'icon';
      ownIcon.type = 'image/svg+xml'; ownIcon.sizes = 'any'; ownIcon.href = ICON_URI;
      document.head.appendChild(ownIcon);
    }
  }
  function cancelDeferred() { if (timer !== null) { clearTimeout(timer); timer = null; } }
  function refresh() {
    cancelDeferred(); ensureStyle(); applyClasses(); syncBoss();
    syncTitleAndIcon();
    // Exactly one delayed retry for async site title; no observer, no interval.
    if (!document.hidden && (state.compact || state.boss)) {
      timer = setTimeout(function () { timer = null; if (!document.hidden) syncTitleAndIcon(); }, 1500);
    }
  }
  function onNavigation() {
    if (lastURL === location.href) return false;
    lastURL = location.href; refresh(); return true;
  }
  function markSmall(img) {
    if (!img || img.tagName !== 'IMG' || !img.closest(CONTENT)) return;
    var w = img.naturalWidth || Number(img.getAttribute('width'));
    var h = img.naturalHeight || Number(img.getAttribute('height'));
    var small = w > 0 && h > 0 && w <= 48 && h <= 48;
    if (small !== img.hasAttribute(SMALL)) img.toggleAttribute(SMALL,small);
  }
  function mediaActive() { return state.compact && !signin() && state.hideImages; }
  function loaded(e) { if (mediaActive() && e.target && e.target.tagName === 'IMG') markSmall(e.target); }
  function mediaClick(e) {
    if (!mediaActive() || !e.target || e.target.nodeType !== 1) return;
    var media = e.target.closest('img,video'); if (!media || !media.matches(BASE)) return;
    var open = media.hasAttribute(OPEN);
    if (open && !e.altKey) return; // native viewer/controls remain available
    e.preventDefault(); e.stopImmediatePropagation(); media.toggleAttribute(OPEN,!open);
    if (open && media.tagName === 'VIDEO') media.pause();
  }
  function videoPlay(e) {
    if (mediaActive() && e.target.tagName === 'VIDEO' && e.target.matches(FOLDED)) e.target.pause();
  }
  function setCompact(on) { state.compact = !!on; set('compact',state.compact); refresh(); }
  function setBoss(on) { state.boss = !!on; set('boss',state.boss); refresh(); }
  function toggleHideImages() { state.hideImages = !state.hideImages; set('hideImagesV2',state.hideImages); applyClasses(); return state.hideImages; }
  function keydown(e) {
    if (e.repeat) return;
    if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      if (e.key.toLowerCase() === 'z') { e.preventDefault(); setBoss(!state.boss); return; }
      if (e.key.toLowerCase() === 'x') { e.preventDefault(); setCompact(!state.compact); return; }
    }
    if (e.key === 'Escape' || e.key === 'Esc') {
      var t = Date.now();
      if (t-state.lastEsc <= 500) { state.lastEsc=0; e.preventDefault(); setBoss(!state.boss); } else state.lastEsc=t;
    }
  }
  function firstReady() {
    if (mounted) return; mounted = true; refresh();
    // Single initial pass over img only; natural dimensions do not force layout.
    if (mediaActive()) for (var i=0,n=Math.min(document.images.length,2048);i<n;i++) markSmall(document.images[i]);
  }
  ensureStyle(); applyClasses(); syncBoss();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',firstReady,{once:true});
  else firstReady();
  document.addEventListener('load',loaded,true);
  document.addEventListener('click',mediaClick,true);
  document.addEventListener('play',videoPlay,true);
  document.addEventListener('keydown',keydown,true);
  document.addEventListener('visibilitychange',function () { if (document.hidden) cancelDeferred(); else if (!onNavigation()) refresh(); });
  window.addEventListener('popstate',onNavigation);
  window.addEventListener('hashchange',onNavigation);
  // Chromium Navigation API catches actual SPA URL changes, without patching history.
  if (window.navigation) window.navigation.addEventListener('currententrychange',onNavigation);
  if (typeof GM_registerMenuCommand === 'function') {
    GM_registerMenuCommand('切换精简模式（Alt+X）',function(){setCompact(!state.compact);});
    GM_registerMenuCommand('老板键（Alt+Z / 双 Esc）',function(){setBoss(!state.boss);});
    GM_registerMenuCommand('切换图片默认折叠',toggleHideImages);
  }
  window.__zhihuMoyu = {version:'1.2.4',getState:function(){return {compact:state.compact,boss:state.boss,hideImages:state.hideImages};},setCompact:setCompact,setBoss:setBoss,toggleHideImages:toggleHideImages,patrol:refresh,BOSS_ID:BOSS_ID};
})();
