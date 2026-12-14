# AppleNowPlaying

AppleNowPlaying 是 Windows 网易云音乐的 BetterNCM 沉浸式播放页插件。点一下底栏封面，就能打开 Apple Music 风格的播放页，看封面、歌词。

![AppleNowPlaying 播放页预览](./preview.webp)

## 安装与使用

需要 Windows 版网易云音乐 `3.1.41` 或更新版本，以及 BetterNCM `1.0.0` 或更新版本。还没装 BetterNCM 的话，运行安装器，装好后重新打开网易云音乐。[下载 BetterNCM 安装器](https://github.com/std-microblock/BetterNCM-Installer/releases)

### 从插件商店安装

打开网易云里的 BetterNCM 插件商店，搜索 `AppleNowPlaying`，点安装。如果 BetterNCM 提示重启，按提示操作。

### 用安装包手动安装

1. 下载 `AppleNowPlaying-版本号.plugin`。如果手上已有安装包，从第 2 步开始。[GitHub 发布页](https://github.com/Cellophane233/AppleNowPlaying/releases)
2. 在 BetterNCM 里点「打开插件文件夹」，然后完全退出网易云音乐。也可以直接在文件资源管理器里打开插件文件夹，常见位置是 `C:\betterncm\plugins`。
3. 把 `.plugin` 文件原样放进去。更新时，把旧版 AppleNowPlaying 安装包替换或移出这个文件夹。
4. 重新打开网易云音乐，在 BetterNCM 的已安装列表里确认 AppleNowPlaying 已启用。

### 打开播放页

播放一首歌，点击网易云左下角的小封面。也可以按 `Ctrl+Shift+M` 打开或收起播放页。

## 能做什么

- **看歌词。** 支持逐字高亮、译文、罗马音和对唱。点一句歌词就跳到对应的播放位置，右键可以复制。顺序播放时会提前找下一首的歌词。
- **获取歌词。** 取词慢时会先显示可用的网易云歌词。加载失败可直接点「重试」。如果只有逐行歌词，打开播放页设置 → 同步与工具 → 查找逐字歌词。插件会按来源顺序跳过逐行版本，找不到时保留原歌词。
- **调整歌词。** 切换到歌词设置时，面板滑动，歌词留在原位。原文、译文、罗马音、背景歌词和对唱歌词各有七档字号，可以单独调整和重置。切歌时设置保持打开，「同步与工具」会更新歌词来源和单曲、全局偏移的合计值。
- **调整字体。** 在「歌词与字体」开启自定义字体后，可以选择预设。选择「自定义顺序」才会展开本机字体和回退顺序设置。
- **切换视图。** 可以全屏、只看封面或只看歌词，背景可以跟着封面变色。点右下角的歌词按钮切换显示，鼠标靠近时可切换译文、逐字和罗马音。关闭队列会回到之前的视图。
- **管理播放队列。** 可以跳到队列里的歌曲、拖动排序、设为下一首或移除歌曲。从歌曲菜单可以加入歌单或保存封面。

## 自己打包

先安装 Python 3，然后在这个仓库的文件夹里打开 PowerShell，运行下面两行。

```powershell
New-Item -ItemType Directory -Path ..\plugins -Force | Out-Null
python .\build.py
```

打好的 `.plugin` 在仓库旁边的 `plugins` 文件夹里，文件名用的是清单里的版本号。拿到安装包后，按上面的步骤手动安装。[版本清单](./manifest.json)

播放页的代码主要在 `playing.js` 和 `playing.css`，歌词显示由 extSpotify 渲染器负责。`build.py` 会把这些文件打成安装包。

### 更新插件商店用的文件

打包后，把安装包解压到干净的 `dist/` 目录。插件商店从这个目录取文件。[商店登记条目](./plugins-list/AppleNowPlaying.json)

```powershell
$version = (Get-Content -Raw -Encoding UTF8 .\manifest.json | ConvertFrom-Json).version
python -m zipfile -e "..\plugins\AppleNowPlaying-$version.plugin" .\dist
```

## 注意事项

- 只看封面且关闭「进度条歌词预览」时，插件会暂缓自动取词和下一首歌词预取。打开歌词或预览、手动刷新或查找逐字歌词时再取词。
- 「实验性功能」是独立分类。罗马音分词默认关闭，可能出现错位或换行异常。
- 逐字歌词、译文、罗马音和和声能否显示，要看当前歌曲有没有这些数据。查询 QQ 歌词时会把曲名、艺人和可用的专辑名发给腾讯。查询 AMLL 歌词时会把网易云歌曲 ID 发给社区镜像。
- 遇到曲名末尾带有 `(feat. …)` 的歌曲，插件会尝试用精简曲名搜索 QQ 音乐，再核对完整歌手和时长。之前缓存了逐行歌词的歌曲可以点「查找逐字歌词」重新匹配。
- 部分队列操作会受网易云版本和播放模式限制。遇到操作不可用时，可以从队列菜单打开网易云原来的队列。
- 封面保存在 Windows「图片」里的 `CloudMusicImage` 文件夹。第一次保存时，插件会在后台用 PowerShell 找到「图片」文件夹。单张封面最大 20 MiB，同名文件会加序号。

## 开源许可

AppleNowPlaying 自有代码采用 GNU Affero General Public License v3.0（`AGPL-3.0-only`）。[许可证](./LICENSE)

第三方组件沿用各自的许可。QQ 歌词模块中的第三方代码保留原有的 Apache-2.0 声明。预览图中第三方封面和歌词的权利由各自权利人保留。[extSpotify 源码及许可说明](./vendor/extspotify/README.md)
