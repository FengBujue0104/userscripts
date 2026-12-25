# userscripts

Cid Cheung 自己维护的用户脚本（Evolve、NodeSeek 以外的）。通过 https://scripts.fengbujue.com/misc/ 分发，脚本头里的 `@updateURL` / `@downloadURL` 指向该地址。

| 脚本 | 文件 | 安装 / 更新 |
| --- | --- | --- |
| 知乎摸鱼阅读 | `zhihu-moyu.user.js` | https://scripts.fengbujue.com/misc/zhihu-moyu.user.js |

## 知乎摸鱼阅读

适用于知乎主域名与子域名。精简模式默认开启：标签页标题显示“新标签页”，图标为中性文档；正文保留，控件低饱和蓝灰色，图片与视频逐个点击展开/收起。隐藏顶栏与发想法框，热搜固定在右侧。

- Alt+X：切换精简/普通模式。
- Alt+Z 或连续两次 Esc：老板键，隐藏/恢复页面。
- 脚本菜单：切换图片逐张折叠。浏览器 F11 可全屏隐藏地址栏；真实网址保持不变。

- 1.2.1：降低控件饱和度至 35%，赞同/取消赞同使用柔和蓝灰色，避免父子控件重复滤镜；正文和展开图片尽量保留原色。
- 1.2.0：新增全知乎域名匹配、标签标题和图标替换、逐图折叠；保留原布局与快捷键。
- 1.1.2：脚本头加入 scripts.fengbujue.com 的更新地址，功能不变。

MIT License.
