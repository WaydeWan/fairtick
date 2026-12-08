# 提交前需要你亲自完成的事（时间均为太平洋时间 PT）

截止：**2026-12-08（周二）13:00 PT**。**12/8 2:14 AM PT 已提交**，网站显示 "Project submitted"。截止前还能改，改完要点 "Save changes"。队友 12/8 上午已接受邀请，必须做的事都做完了。12/8 上午又补了录制版演示页、MCP 接口和 Chrome 插件，见第 7a 节。评审到 12/15，结果在比赛网站公布。

## 1. 报名和团队
- [x] 在 https://hackathons.solana.com/hackathons/perps-and-prediction-markets 登录并报名：12/6 晚已确认，你的账号显示 "Registered"。
- [x] 队友已加入（两人参赛）：12/7 晚按用户名邀请，12/8 上午（PT）他已接受，网站显示 "Accepted"。你是队长（提交人），奖金会打到你绑定的钱包。

## 2. 绑定钱包（不绑定就无法提交）
- [x] 钱包已绑定：12/6 晚你确认已完成。提交页面（https://hackathons.solana.com/hackathons/perps-and-prediction-markets/submit）要求先绑定 Solana 钱包，才能提交和领奖。
  - 只签“绑定钱包”这一条消息：它不是交易，也不花钱。如果钱包让你批准交易或付钱，就拒绝。
  - 助记词和私钥不要告诉任何人，也不要放进项目。

## 3. 填写 `.env`（`E:\fairtick\.env`，已被 git 忽略）
- [x] `OPENAI_API_KEY=`：12/6 晚已填好，AI 助手现在用 `gpt-6.2-sol` 回答。不填 key 时会改用内置解释（功能完整，只是措辞固定）。
  - 注意：你的 Windows **用户级环境变量**里有一个旧的 `OPENAI_API_KEY`，OpenAI 对它返回 401（无效）。现在 `.env` 里的值会优先生效；那个旧变量要不要删由你决定。
- [ ] `JUPITER_API_KEY=`（可选）：在 https://developers.jup.ag/portal 免费申请，报价刷新从 2.2 秒变成 1.1 秒，延迟测量更精细。
- [ ] 改完 `.env` 后重启服务器。

## 4. 让它多录一些数据
- [x] 已连续录满 24 小时（12/6 19:18 到 12/7 19:20 PT）。README、提交文案和视频里的数字都来自这一天。提交之后服务器可以关掉。

## 5. 公开 GitHub 仓库
- [x] 公开仓库已建好：https://github.com/WaydeWan/fairtick （12/6 晚经你同意创建）。
- [x] 已确认 `.env`、`data/`、`node_modules/` 都不会被提交（都在 `.gitignore` 里）。
- [x] 提交作者名已从旧用户名 `Stella3l` 改成 `WaydeWan`；邮箱按你的选择保留 QQ 邮箱（会公开）。每个提交的原始时间都没变，因为带日期的提交记录本身就是"比赛期间开发"的证明。
- [ ] 项目用 MIT 许可证（`LICENSE`），版权写的是 "Fairtick contributors"；需要改就告诉我。

## 6. 视频
- [x] 两条视频由 Claude 制作：画面是从运行中的应用实录的 1080p，旁白是 AI 配音（片尾注明），字幕已烧进画面。成片在 `E:\fairtick\submission\video\out\`（不进 git）：
  - `fairtick-pitch.mp4`：宣传片，约 3 分钟
  - `fairtick-tech.mp4`：技术讲解，约 5 分钟
  - 同名 `.srt` 是字幕文件。字幕已经显示在画面里，上传时不用传。
- 视频里遵守的规则：只展示模拟成交；没有打开 "Show settled outcomes"（不显示任何模拟盈亏）；下单构建器保持关闭；画面里没有钱包地址、key 或私人标签页。
- 旁白里的数字是录制时从 API 实时读取的（最近 24 小时），每个场景录完后都会再核对一次。12/7 晚用满 24 小时的数据重录了一遍，这就是终版。
- 两人参赛不用改视频和文案：旁白、字幕和提交文案里都没有"我""一个人"之类的说法，只出现仓库链接。
- [ ] 有空先在 YouTube 上看一遍终版，哪里要改就告诉我。
- [x] 12/7 晚已由我在你的 Chrome 里上传到你的频道，设为"不公开"（Unlisted），未登录也能打开，12/8 凌晨两条都已能播 1080p：宣传片 https://youtu.be/0jBLfHkhcJc ，技术讲解 https://youtu.be/5hBbv2NDSds 。

## 7. 提交
- [x] 文案在 `docs/submission.md`，数字已换成满 24 小时的结果，两个视频链接也已补上。
- [x] 提交表单已由我在你的 Chrome 里填好并存为草稿（12/7 晚，草稿不是提交）：第 1 步名称、一句话介绍和完整介绍（与 `docs/submission.md` 逐字一致），第 2 步仓库链接；第 4 步赞助赛道不选（都不适用）。
- [x] 视频链接已填进表单第 2 步，队友已加进第 3 步，草稿已保存。
- [x] 第 3 步评委联系方式填的是你的报名邮箱（12/8 凌晨按你的选择填写；网站说明只有评委、管理员和队友能看到）。草稿已保存，预览页不再提示缺项，"Submit Project" 按钮已可点。
- [x] 12/8 2:14 AM PT 经你确认后点了 "Submit Project"，网站显示 "Project submitted"。项目页里的名称、介绍、三个链接和联系方式都核对过。
- [x] **12/8 13:00 PT 之前**提交。截止前还能在提交页修改，改完要点 "Save changes"，否则不会保存。

## 7a. 提交后补的四个亮点（12/8 上午，经你同意）
- [x] **录制版演示页**：https://waydewan.github.io/fairtick/ ，不用安装，打开就能看。它放在 GitHub Pages 上，内容来自 `gh-pages` 分支；你 12/8 上午同意了发布。
  - 页面回放 12/8 上午 9:06 PT 起约两分半钟的实时画面；Lag Lab 和评分用的是整段录制（12/6 19:18 到 12/8 8:55 PT，共 4,200 个已结算市场）。
  - 演示页只读：模拟成交不显示结果和盈亏，不能新建规则，也没有钱包和 AI 助手。
- [x] **30 秒抢跑挑战**（演示页 `#/challenge`）：从录制里挑出 5 次最大的价格跳动，每个币一次。先猜当时的公平概率，再看市场报价过了多久才跟上（9–18 秒）。
- [x] **三个发现**（演示页 `#/findings`）：
  1. BTC 报价跟得最慢（中位 6.6 秒），BNB 最快（2.5 秒）。
  2. 两边相差 5 个点以上时，结果更接近 Fairtick 的占 56.5%（8,420 次里有 4,760 次）。
  3. 结算核对 4,179 次，4,097 次一致；82 次不一致，相差全在 7 个基点以内。
- [x] **给 AI 代理的 MCP 接口**：运行 `npm run mcp`，接入方法见 `mcp/README.md`。
- [x] **Chrome 插件**：在 `extension/` 目录，用"加载已解压的扩展程序"装上。它会在 Jupiter 的市场页右下角显示 Fairtick 的公平概率。用法见 `extension/README.md`。
  - MCP 接口和插件都只读本机运行的 Fairtick，不会交易。
- [x] **提交表单已更新**（12/8 约 9:13 AM PT 点了 "Save changes"）：
  - 完整介绍加了 "Try it." 一段，含演示页链接和上面第 2 个发现；还加了 MCP 接口和插件这一条。新介绍和 `docs/submission.md` 逐字一致，共 4,069 字符。
  - 第 2 步的 Demo URL 填的是演示页地址。
  - 项目页上已核对：介绍是新的，Demo 链接指向演示页。
- 以后要更新演示页：
  1. 只重录回放：`npx tsx scripts/demo-export.ts --stream-only`。全部重导用 `npm run demo:export`，但它会让服务器忙 9 分钟左右，录制期间会留下空档。
  2. 运行 `npm run demo:build`。
  3. 把 `dist-demo` 推到 `gh-pages` 分支。

## 8. 之后：Superteam × CoinGecko "Long Tail"（12/15）
- [ ] **12/12 15:59 PT 之前**自己申请 CoinGecko Analyst API key。
- 代码里价格来源已经是可替换接口（`server/feeds/types.ts` 的 `PriceSource`，在 `server/feeds/registry.ts` 注册），CoinGecko 数据会单独做成一个模块接进来。
