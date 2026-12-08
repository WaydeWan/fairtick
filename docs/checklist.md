# 提交前需要你亲自完成的事（时间均为太平洋时间 PT）

截止：**2026-12-08（周二）13:00 PT**。**12/8 2:14 AM PT 已提交**，网站显示 "Project submitted"。截止前还能改，改完要点 "Save changes"。剩下：队友接受邀请。

## 1. 报名和团队
- [x] 在 https://hackathons.solana.com/hackathons/perps-and-prediction-markets 登录并报名：12/6 晚已确认，你的账号显示 "Registered"。
- [x] 已邀请队友（12/7 晚，两人参赛）：网站按用户名邀请，现在显示"待接受"（Pending）。提交以后邀请仍然有效（提交后再看，仍是 Pending）。请他登录 hackathons.solana.com 接受邀请，最好在截止前。你是队长（提交人），奖金会打到你绑定的钱包。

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

## 8. 之后：Superteam × CoinGecko "Long Tail"（12/15）
- [ ] **12/12 15:59 PT 之前**自己申请 CoinGecko Analyst API key。
- 代码里价格来源已经是可替换接口（`server/feeds/types.ts` 的 `PriceSource`，在 `server/feeds/registry.ts` 注册），CoinGecko 数据会单独做成一个模块接进来。
