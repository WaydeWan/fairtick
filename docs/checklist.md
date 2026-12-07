# 提交前需要你亲自完成的事（时间均为太平洋时间 PT）

截止：**2026-12-08（周二）13:00 PT**。建议 12/8 上午录视频并提交。

## 1. 报名和团队
- [ ] 在 https://hackathons.solana.com/hackathons/perps-and-prediction-markets 登录并报名（账号由你自己注册和登录）。
- [ ] 邀请队友加入团队。

## 2. 绑定钱包
- [ ] 在平台个人资料里绑定你自己的 Solana 钱包地址。助记词和私钥不要告诉任何人，也不要放进项目。

## 3. 填写 `.env`（`E:\fairtick\.env`，已被 git 忽略）
- [ ] `OPENAI_API_KEY=`：填一个有效的 key，AI 助手才会用 OpenAI 回答；不填就用内置解释（功能完整，只是措辞固定）。
  - 注意：你的 Windows **用户级环境变量**里有一个旧的 `OPENAI_API_KEY`，OpenAI 对它返回 401（无效）。现在 `.env` 里的值会优先生效；那个旧变量要不要删由你决定。
- [ ] `JUPITER_API_KEY=`（可选）：在 https://developers.jup.ag/portal 免费申请，报价刷新从 2.2 秒变成 1.1 秒，延迟测量更精细。
- [ ] 改完 `.env` 后重启服务器。

## 4. 让它多录一些数据
- [ ] 保持 `npm run serve`（或 `npm run dev`）一直运行，电脑不要休眠。录得越久，Lag Lab 和计分卡越有说服力。

## 5. 公开 GitHub 仓库
- [ ] 确认要公开后再创建仓库。你明确同意后，我可以用 `gh` 创建公开仓库并推送；也可以你自己来。
- [ ] 推送前确认：`.env`、`data/`、`node_modules/` 都不会被提交（已在 `.gitignore` 里）。
- [ ] 本地提交的作者名是 git 全局配置里的 `Stella3l`。如果想换名字，先告诉我（要保留原提交时间，因为带日期的提交记录本身就是"比赛期间开发"的证明）。
- [ ] 项目用 MIT 许可证（`LICENSE`），版权写的是 "Fairtick contributors"；需要改就告诉我。

## 6. 录视频并上传
- [ ] 3 分钟宣传视频：按 `docs/pitch-video-script.md`。
- [ ] 5 分钟技术视频：按 `docs/tech-video-script.md`。
- [ ] 数字以录制时屏幕上的为准（脚本里方括号里的是 12/6 的示例）。
- [ ] 录制时注意：
  - 只展示模拟成交（paper fills）。**不要打开 "Show settled outcomes"**（它会显示已结算的模拟盈亏，可能有亏损）。
  - 不要启用 `ENABLE_ORDER_BUILDER`，不要展示任何真实下单。
  - 不要在镜头里粘贴别人的钱包地址。
- [ ] 上传到平台要求的位置（如 YouTube 或 Loom），拿到链接。

## 7. 提交
- [ ] 文案从 `docs/submission.md` 复制，方括号里的数字换成当天屏幕上的。
- [ ] 填入公开仓库链接和两个视频链接。
- [ ] **12/8 13:00 PT 之前**提交。

## 8. 之后：Superteam × CoinGecko "Long Tail"（12/15）
- [ ] **12/12 15:59 PT 之前**自己申请 CoinGecko Analyst API key。
- 代码里价格来源已经是可替换接口（`server/feeds/types.ts` 的 `PriceSource`，在 `server/feeds/registry.ts` 注册），CoinGecko 数据会单独做成一个模块接进来。
