import type Database from "better-sqlite3";
import type { FulfillType } from "./db";

export type CatalogRow = {
  slug: string;
  name: string;
  summary: string;
  description: string;
  cost_cny: number;
  price_cny: number;
  daitu_code: string;
  daitu_race?: string;
  shop16688_goods_no?: string;
  fulfill_type: FulfillType;
  channel_tag: string;
  account_warning: string;
  visible: number;
  sort_order: number;
};

const GPT_PLUS_IOS_DESC = `GPT PLUS 充值卡密(IOS美区质保)

GPT PLUS IOS渠道充值卡密（美卡、巴西卡、加拿大礼品卡）

本商品为 ChatGPT Plus IOS渠道充值卡密，购买后自动显示卡密和充值地址。客户复制卡密后，进入充值网站按照页面提示提交即可完成充值。

📦 购买后获得
• GPT Plus IOS渠道充值卡密
• 专用充值网站地址
• 自助充值操作入口 https://vip.sxzfd.com

卡密需在充值网站内提交使用，请按照页面提示填写账号信息并完成充值流程。

✅ 账号建议
强烈建议使用 Gmail 谷歌邮箱注册的 ChatGPT 账号进行充值，通常会减少很多额外风险。
也可以使用 QQ、163、Gmail 等邮箱注册的账号。Outlook、微软邮箱注册的账号稳定性相对较弱，不建议优先使用。

📌 使用说明
• 购买成功后，复制系统发放的充值卡密。
• 打开订单中显示的充值网站地址。
• 按照页面提示填写 ChatGPT 账号相关信息。
• 提交充值，等待系统处理完成。

⚠️ 质保说明
本服务提供质保订阅服务，掉订阅按质保天数退款，封号无质保。
由于 OpenAI 对账号 IP 环境、账号行为、使用内容、异常操作、违规话术等方面存在较严格的风控机制，账号封禁等情况无法准确判断具体触发原因。
账号历史使用记录、注册环境、登录环境、IP 质量、账号本身状态等因素，也可能影响账号稳定性。
下单即视为已了解并接受以上说明，请确认后再购买。`;

const GPT_PLUS_ANNUAL_IOS_DESC = `🧡GPT PLUS IOS年卡充值卡密(12个月)

🧡全自动化充值，即充即到，非人工代充，下单发送卡密和充值地址!

⚠️ 质保说明

本服务提供质保订阅服务，掉订阅按质保天数退款，封号无质保。

由于 OpenAI 对账号 IP 环境、账号行为、使用内容、异常操作、违规话术等方面存在较严格的风控机制，账号封禁等情况无法准确判断具体触发原因。

账号历史使用记录、注册环境、登录环境、IP 质量、账号本身状态，也可能影响账号稳定性。

下单即视为已了解并接受以上说明，请确认后再购买。

谷歌账单逾期不充！谷歌宽限期不充！卡付没取消不充！谷歌自动续费不取消不充！团队版不充！0元购不充！

以上情况都会在覆盖过期和直冲中出现导致不到账！

要充的默认接受自己承担责任！！`;

const GPT_PRO_IOS_DESC = (tier: "10X" | "20X" | "50X") => `🧡GPT ${tier} PRO 充值卡密(iOS正规美区质保)

🧡质保30天不掉订阅，掉订阅按天退差价，封号99%的原因是由于帐号本身的问题，无售后

🧡常见封号原因：批量注册的帐号、帐号共享、频繁更换使用ip、问一些敏感问题、翻译敏感话术等，都会造成封号

🧡全自动化充值，即充即到，非人工代充，下单发送卡密和充值地址!

✅已有Plus 或者 Pro 都可覆盖，重置到期时间`;

const GPT_PRO_50X_CHILE_DESC = `GPT PRO 50X｜CL 充值1个月
不限地区 · 卡密自助充值 · 非成品账号

✅ 适用账号
适用于当前没有任何订阅的普通 ChatGPT 账号，无 GO、PLUS、PRO 等订阅，没有地区限制。

⚠️ 手机订阅用户请注意
如曾通过 iOS、Google Pay 等手机渠道订阅，需在原订阅到期后等待 2–3 天再充值。

📦 购买与充值
下单后获得卡密 + 充值地址，按页面指引自助充值。
提交前核对账号，处理中请勿重复提交。

🛡️ 质保说明
订阅期间如掉订阅，经核实后扣除已使用天数费用，退还剩余天数对应金额。正常到期、额度用尽不属于掉订阅。

⚠️ 封号不质保
账号封禁、停用不在质保范围内，不提供解封服务。请勿进行违规或异常操作。
妥善保管卡密；充值异常请提供订单号及报错截图联系客服，请勿在截图中暴露密码或完整卡密。`;

const GPT_PLUS_PH_DESC = `🧡官方正规充值（非零元购），无需上号自己拿着卡密去自助充值网站充值！
🧡禁止充值微软邮箱注册，低价充值过的账号不能使用，领取过官方0元会员的账号不能使用！
🧡续费充值有概率充值不上，能接受重新注册账号充值的再拍，接受不了换号的别拍！
🧡续费需要等账号变成 Free 后才可以充值，提前充值有充值不成功的风险，充值不成功可以注册新的账号充值，或者等1-3天后重新提交充值，卡密永久可以使用不过期，卡密售出不退不换！
🧡质保30天不掉订阅，掉订阅按天退差价，封号99%的原因是由于帐号本身的问题，无售后
🧡常见封号原因：批量注册的帐号、帐号共享、频繁更换使用ip、问一些敏感问题、翻译敏感话术等，都会造成封号`;

const GPT_PRO_20X_PH_DESC = `ChatGPT Pro 月卡充值说明

📦 购买后发货内容
购买成功后，您将收到一张 充值卡密。请妥善保存卡密，后续需要凭卡密进入充值站点提交订单。

🚀 使用流程
• 购买商品后，复制系统发货的卡密。
• 打开订单中附带的充值站点。
• 在充值页面输入卡密，并按页面提示填写 ChatGPT 账号信息。
• 提交后系统会按订单队列自动处理。
• 可在充值站点的进度查询页面查看处理结果。

📝 提交时需要准备
• ChatGPT 登录邮箱
• 页面要求提交的 Token、Cookie 或其他充值凭证
• 确保账号可以正常登录，且信息填写正确

✅ 服务说明
• 自助提交：无需私聊发送资料，按页面提示操作即可。
• 顺序处理：系统会根据订单队列依次处理充值任务。
• 安全清理：订单完成后，系统会自动清理敏感凭证。
• 状态可查：提交后可在充值站点查询处理进度。
• 售后支持：如遇异常，可联系客服协助核查。

⚠️ 注意事项
• 充值成功后，正价订阅消费原则上不支持退款。
• 账号异常、Token 失效、Cookie 过期、信息填写错误，可能导致充值失败或处理变慢。
• 因账号违规、风控、封禁、KYC 验证、手机号绑定异常等问题导致无法使用，需客户自行处理。
• 因客户主动取消订阅、账号异常、违反平台规则导致的问题，不支持退款。
• 如出现掉订阅、官方账单异常或官方风控问题，需客户自行联系 OpenAI / ChatGPT 官方客服处理。
• 如官方实际退款到账，我们将扣除 20% 处理费后退还剩余金额。

📌 下单提醒
🧡请在购买前确认 ChatGPT 账号可以正常登录，并仔细阅读本商品说明。购买后请及时使用卡密前往充值站点提交信息，提交后请勿频繁重复提交。下单即代表您已了解并接受本商品规则。
🧡续费充值有概率充值不上，能接受重新注册账号充值的再拍，接受不了换号的别拍！
🧡续费需要等账号彻底到期3天后才可以充值，提前充值有充值不成功的风险，充值不成功可以注册新的账号充值，或者等3天后重新提交充值，卡密请勿长囤，7天内使用掉，卡密售出不退不换！`;

const CODEX_POINTS_DESC = `Codex 点数额度

按需补充 Codex 点数额度，下单后使用卡密完成兑换，请先确认账号符合购买条件。

重要：下单前请确认账号类型
GPT Free 免费账号无法购买或添加额度，请勿下单。请先确认当前账号具备额度购买资格，因账号类型不符造成的兑换问题需由买家自行承担。

注意：如果账号被封禁则无法质保，一般是账号或者使用问题无法处理。

卡密使用流程
• 获取卡密后，前往下方指定地址。
• 按页面提示登录符合条件的账号，输入卡密并完成兑换。
• 兑换完成后，请在账号内核对额度到账情况。
• 卡密使用地址：https://aiee.fun

温馨提示：卡密属于数字商品，请妥善保管，勿向他人泄露。提交兑换前请再次核对账号信息和所选规格。`;

const GROK_PLUS_DESC = `GROK PLUS · 卡密自助充值
Grok Plus 新版订阅卡付 · 美区卡付渠道 · 充值至您自己的账号 · 不含 Bot

⚠️ 购买前请确认：账号必须为 Free 状态
请使用没有任何有效订阅的 Grok Free 账号充值。已有订阅、仍在订阅有效期内的账号，请勿直接提交。
关闭自动续费不等于订阅已到期，请以账号内实际显示的订阅状态为准。

📦 商品说明
• 本商品为 Grok Plus 新版订阅充值服务，不是成品账号。
• 下单后获取充值卡密，前往指定页面按指引自助充值（https://aiee.fun）。
• 使用美区卡付渠道，订阅周期以您购买的商品规格为准。
• 本商品不包含 Grok Bot，请确认需求后购买。
• 账号需能够正常登录、正常使用，并符合平台对账号及所在地区的要求。

✨ 订阅与使用说明
Grok 可用于 AI 对话、写作辅助、信息分析及创意内容探索。语音、图片和视频等功能的具体开放情况，请以您账号中的 Plus 套餐页面为准。
请注意：本商品不承诺无限使用额度，也不包含额外 API 充值余额。可用模型、功能、额度及刷新规则以官方实际提供为准；达到使用限额不等于订阅失效。

🛡️ 订阅质保
在所购订阅有效期内，如出现订阅异常失效或掉订阅，请携带订单号及订阅状态截图联系客服，核实后按店铺质保规则处理。
正常到期、额度用尽、平台限频或官方功能调整，不属于掉订阅。

⚠️ 封号及账号问题不质保
账号被封禁、停用、限制使用等情况不在质保范围内，不提供解封服务。
因账号资料丢失、账号被盗、违规操作或账号自身权限问题导致无法使用，不属于订阅质保。请遵守平台规则，勿共享敏感资料或进行异常操作。

💡 温馨提示
• 美区卡付指充值渠道，不代表可以绕过平台地区或账号限制。
• 提交前务必核对账号，不要将卡密用于不符合条件的账号。
• 充值处理时间以页面实际进度为准，请勿反复提交。
• 本服务为第三方充值服务，非官方授权销售；官方对第三方购买存在限制，请确认接受相关风险后下单。`;

const GROK_TIER_DESC = (tier: "Premium" | "Super" | "Ultra") => `GROK ${tier.toUpperCase()} · 卡密自助充值
Grok ${tier} 新版订阅卡付 · 美区卡付渠道 · 充值至您自己的账号

⚠️ 下单前请确认：账号必须为 Free 状态
本商品适用于当前没有有效付费订阅的 Free 账号。已有订阅的账号，请等待订阅实际到期，并确认页面显示 Free 后再充值。
关闭自动续费不等于订阅已经到期，请勿重复充值或叠加购买。

📦 商品说明
• 订阅类型：Grok ${tier}，订阅周期以所选商品规格为准。
• 发货形式：下单付款后获得卡密，前往指定充值页面自助操作（https://aiee.fun）。
• 充值渠道：美区卡付渠道，充值至您自己的账号。
• 商品性质：本商品为订阅充值服务，不是成品账号，不包含账号注册服务。

✨ 订阅权益
包含 Grok Bot · Cursor · X 权益（具体开通及使用条件以实际到账套餐和官方页面为准）。
请注意：Grok 与 Cursor 共享套餐内适用额度，并非无限使用；Cursor 权益不等同于独立 Cursor Pro 订阅；第三方模型及额外 API 费用不包含在本商品内。

🛡️ 订阅期间质保
在购买的订阅有效期内，如出现非账号封禁、停用等原因导致的订阅异常掉订，请携带订单号、充值时间及订阅状态截图联系客服核实处理。
正常到期、额度用尽、额度刷新等待及官方功能调整，不属于订阅掉订。

⚠️ 封号及账号问题不质保
账号被封禁、停用不在质保范围内，不提供解封服务。
账号自身的地区限制、资格限制、风控或违规使用导致的功能不可用，不属于订阅充值质保范围。

💡 温馨提示
• 美区卡付指充值渠道，不代表可以绕过账号或地区使用限制。
• 提交充值后，请勿同时通过其他渠道重复充值。
• 本商品为第三方充值服务，非官方授权销售；官方对第三方购买存在限制，请确认接受相关风险后下单。`;

const CLAUDE_PRO_ACCOUNT_DESC = `Claude Pro 谷歌/微软成品号（免K）

1·【美区实体卡 · 一卡一付】这是已开通 Claude Pro 的优质成品号，一人独享。
2·免 KYC，使用海外实体卡开通，一号一卡，没有连带风险。
3·质保首登，并质保 30 天订阅；本价格不含封号质保。
4·首次登录如遇问题，请在 12 小时内带订单号联系客服协助处理。
5·后续如需续费，可联系客服协助或使用合规美区实体卡处理，避免自行绑定虚拟卡触发风控。
6·下单后请等待商家做号发货，急单勿拍，24小时内交付，一般当天都可以交付。
7·交付格式：邮箱----密码----邮箱clientid-----邮箱rt----id----sk
接码地址：mailcom.yeahzi.app 设置 1 3 4
8·如遇到登录时接收的验证码为点击按钮验证登录，请右键复制链接，在自己电脑中打开，在邮箱中无法打开验证。`;

const GEMINI_ULTRA_ACCOUNT_DESC = (tierLabel: string) => `GEMINI ULTRA
Gemini Ultra 成品账号 · 1个月 · 正规 iOS 充值渠道｜${tierLabel}

⚠️ 下单前请确认商品类型
本商品为 Gemini Ultra 成品账号，仅质保首次登录，不是默认充值到您自己的账号。

📦 账号交付说明
发货资料包含账号、密码、辅助邮箱及 2FA 密钥，格式如下：
账号----密码----辅助邮箱----2FA密钥
2FA 验证码工具：2fa.run
2FA 密钥属于敏感凭据，建议优先使用可信的本地验证器，不要公开分享账号资料或验证码。

🔐 登录与使用建议
• 收到账号后，请及时核对交付资料及订阅状态。
• 尽量使用稳定、可信的网络环境，避免频繁切换 IP 或异常登录。
• 请勿多人共享账号，避免短时间内频繁切换设备。
• 按平台要求完善账号安全设置，绑定自己的恢复方式并妥善保管凭据。
• 遵守平台使用规则。任何操作建议均无法保证账号不触发风控或封禁。

🛡️ 质保规则 · 成品号仅质保首登
本商品为成品账号，仅质保首次登录，不提供后续持续使用或订阅时长保障。
首次登录如无法正常登录，请保留报错截图并提供订单号，联系客服核实处理。
谷歌风控不可控，账号可能因平台风控或不规范使用（如蒸馏等）受到限制或封禁。首次正常登录后的风控、封禁及使用异常，不在本商品约定质保范围内。`;

const GEMINI_ACCOUNT_WARNING =
  "仅质保首次登录，不提供后续持续使用或订阅时长保障！本商品为成品号（非充值到您已有谷歌账号），首登后风控/封禁无售后。";

const GEMINI_IOS_CARD_DESC = (tierLabel: string) => `GEMINI · iOS RECHARGE
Gemini 月卡｜iOS 渠道卡密充值 · ${tierLabel}
独享订阅 · iOS 渠道 · 非家庭组共享 · 不含账号

⚠️ 已有会员禁止充值！无法升级覆盖！
下单及提交前，请自行确认账号处于免费状态，无有效会员或试用订阅。
已有会员请先联系客服确认处理方式。取消续费不代表订阅立即结束，请勿自行删除 Google One 服务来尝试恢复充值资格，以免影响现有权益。支持到期后再次充值；不支持在有效订阅上直接叠加或升级覆盖。

💻 激活流程｜必须电脑端操作
查看卡密附带的充值说明 → 前往充值中心 → 按教程安装获取 Token 的插件 → 获取账号 Token → 填入 Token 和卡密兑换。
iOS 渠道通常快速到账，实际以处理结果为准。Token 属于敏感登录凭证，请核实插件来源与权限，勿公开分享。

📋 账号与功能须知
请提前检查账号能否正常登录，以及是否能使用 Antigravity（反重力）。
如反重力提示地区不支持，可前往 Google 账号地区页面（https://policies.google.com/country-association-form）核实所属地区并按官方要求申请更正；更正不保证获批或开通功能。
不承诺提供 Opus 5.5 或其他指定模型；无法使用指定模型、反重力或受限功能，不属于订阅质保范围。

🛡️ 质保 30 天订阅
质保期内异常掉订阅，请提供订单号及截图联系客服核实处理。
封号不质保、不售后，介意请勿下单。`;

const GEMINI_IOS_CARD_WARNING =
  "已有会员禁止充值，无法升级覆盖（取消续费≠已到期，切勿删除 Google One）；必须电脑端操作安装插件提取 Token 兑换；质保 30 天订阅，封号无售后！";

const GEMINI_ULTRA_TOPUP_DESC = `GEMINI ULTRA
Gemini Ultra 代充值 · 1个月 · 正规 iOS 充值渠道｜200 美元档位

⚠️ 下单前请确认商品类型
本商品为 Gemini Ultra 20X 人工代充值，默认充值到您自己的谷歌账号（非成品号，非自动发卡密）。

📦 交付与代充说明
• 渠道与档位：正规 iOS 充值渠道，200 美元档位（1 个月）。
• 为了更稳妥，建议您提供自己的谷歌账号由我们代充；下单前请先联系客服确认账号条件及代充安排。
• 付款完成后系统会生成代充订单号，请携带订单号联系客服协助完成充值。

🛡️ 质保与风控提醒
• 自有账号代充相比成品号更稳妥，但谷歌风控不可控，自有账号同样无法保证完全避免平台风控或封禁。
• 请遵守平台使用规则，避免异常操作或违规使用（如蒸馏等）。`;

/** Canonical Magfield A/C catalog — upserted on boot. Prices = round(Daitu 至尊代理价 × 1.15). */
export const CATALOG_ROWS: CatalogRow[] = [
  {
    slug: "gpt-go-eg",
    name: "ChatGPT Go · 埃及区",
    summary: "轻量日常使用，付款成功后自动发放订阅卡密（前往 icdk.cc 核验兑换，支持查进度与下载 Stripe 账单）。",
    description: `ChatGPT Go · 埃及区
轻量日常使用，付款成功后自动发卡。

📦 交付与兑换说明
• 付款后自动发放完整订阅卡密与兑换网址（https://icdk.cc/#redeem）。
• 打开兑换站「开始充值」，核验卡密并检测账号，确认后提交充值；账单抬头可选填（单行最多 64 字符，留空使用默认抬头）。
• 后续凭同一张完整卡密，可在「兑换进度」（https://icdk.cc/#progress）查看状态，并在充值成功后于「下载账单」（https://icdk.cc/#bill）下载 Stripe 原始账单。`,
    cost_cny: 27.7,
    price_cny: 34,
    daitu_code: "chatgpt-go",
    fulfill_type: "card",
    channel_tag: "埃及区",
    account_warning:
      "请在兑换站（icdk.cc）先核验卡密并检测账号条件后再提交充值；妥善保存原卡密用于查询进度和下载账单。",
    visible: 1,
    sort_order: 2,
  },
  {
    slug: "gpt-plus-half-ph",
    name: "ChatGPT Plus 半价 · 菲区",
    summary: "仅限已具备 Plus 半价资格的账号，自动发放订阅卡密（icdk.cc 核验兑换）。",
    description: `ChatGPT Plus 半价 · 菲律宾区
符合资格的 Plus 半价订阅，付款成功后自动发卡。

⚠️ 开通半价 Plus，账号必须已有半价资格
• 目前半价账号风控较严，即使已通过半价资格核验，充值仍可能失败。
• 付款后请前往兑换站（https://icdk.cc/#redeem）核验卡密和账号的半价资格，确认后提交充值。
• 若原账号没有半价资格，请选择正价 ChatGPT Plus。
• 凭同一张完整卡密可在 https://icdk.cc/#progress 查询进度，充值成功后于 https://icdk.cc/#bill 下载账单。`,
    cost_cny: 57,
    price_cny: 69,
    daitu_code: "chatgpt-plus-half",
    fulfill_type: "card",
    channel_tag: "半价通道",
    account_warning:
      "开通半价 Plus 账号必须已有半价资格！目前半价账号风控较严，即使通过半价资格核验仍可能失败，无半价资格请选购正价 Plus。",
    visible: 1,
    sort_order: 4,
  },
  {
    slug: "gpt-plus-ios",
    name: "ChatGPT Plus · iOS 美区",
    summary: "iOS 渠道自助卡密，支持覆盖充值至原号（推荐 Gmail 账号）。",
    description: GPT_PLUS_IOS_DESC,
    cost_cny: 125,
    price_cny: 144,
    daitu_code: "8C2F1E5A1F8D8118",
    shop16688_goods_no: "G51809430",
    fulfill_type: "card",
    channel_tag: "",
    account_warning:
      "账号建议：强烈建议使用 Gmail 注册账号（亦可用 QQ/163），Outlook/微软邮箱稳定性较弱不建议优先使用；掉订阅按质保天数退款，封号无质保。",
    visible: 1,
    sort_order: 10,
  },
  {
    slug: "gpt-plus-annual-ios",
    name: "ChatGPT Plus · 年卡（iOS）",
    summary: "12 个月 iOS 全自动充值卡密，质保订阅 12 个月。",
    description: GPT_PLUS_ANNUAL_IOS_DESC,
    cost_cny: 1450,
    price_cny: 1668,
    daitu_code: "GPTPLUS-ANNUAL-IOS-20261002",
    shop16688_goods_no: "G36518889",
    fulfill_type: "card",
    channel_tag: "",
    account_warning:
      "不可充账号：谷歌账单逾期、谷歌宽限期、卡付未取消、谷歌自动续费未取消、团队版、0元购账号均不可充，强行充值不到账需自行承担责任。",
    visible: 1,
    sort_order: 15,
  },
  {
    slug: "gpt-pro-10x-chile",
    name: "ChatGPT Pro 100 · 智利区",
    summary: "ChatGPT Pro 100（智利区）订阅卡密，付款成功后自动发卡（icdk.cc 核验兑换）。",
    description: `ChatGPT Pro 100 · 智利区
Pro 100 订阅，付款成功后自动发卡。

📦 交付与兑换说明
• 付款后自动发放完整订阅卡密与兑换网址（https://icdk.cc/#redeem）。
• 在兑换站「开始充值」核验卡密并检测账号，确认后提交；账单抬头可选填（最多 64 字符）。
• 凭同一张完整卡密可在 https://icdk.cc/#progress 查充值进度，充值成功后于 https://icdk.cc/#bill 下载 Stripe 原始账单。`,
    cost_cny: 585,
    price_cny: 698,
    daitu_code: "chatgpt-pro100",
    fulfill_type: "card",
    channel_tag: "智利区",
    account_warning:
      "请在兑换站（icdk.cc）先检测账号状态后再提交充值；妥善保存完整卡密用于查询进度与下载 Stripe 账单。",
    visible: 1,
    sort_order: 18,
  },
  {
    slug: "gpt-pro-10x-ios",
    name: "ChatGPT Pro 10x · iOS 美区",
    summary: "iOS 美区全自动卡密即充即到，已有 Plus/Pro 均可覆盖充值。",
    description: GPT_PRO_IOS_DESC("10X"),
    cost_cny: 655,
    price_cny: 753,
    daitu_code: "F75FAA3508D63C46",
    shop16688_goods_no: "G39079156",
    fulfill_type: "card",
    channel_tag: "",
    account_warning:
      "覆盖提示：已有 Plus 或 Pro 均可覆盖并重置到期时间；质保 30 天掉订阅按天退差价，封号无售后。",
    visible: 1,
    sort_order: 20,
  },
  {
    slug: "gpt-pro-20x-ios",
    name: "ChatGPT Pro 20x · iOS 美区",
    summary: "iOS 美区全自动卡密即充即到，已有 Plus/Pro 均可覆盖充值。",
    description: GPT_PRO_IOS_DESC("20X"),
    cost_cny: 1300,
    price_cny: 1495,
    daitu_code: "D88A649A5CC464F5",
    shop16688_goods_no: "G27327946",
    fulfill_type: "card",
    channel_tag: "",
    account_warning:
      "覆盖提示：已有 Plus 或 Pro 均可覆盖并重置到期时间；质保 30 天掉订阅按天退差价，封号无售后。",
    visible: 1,
    sort_order: 30,
  },
  {
    slug: "gpt-pro-50x-ios",
    name: "ChatGPT Pro 50x · iOS 美区",
    summary: "iOS 美区全自动卡密即充即到，已有 Plus/Pro 均可覆盖充值。",
    description: GPT_PRO_IOS_DESC("50X"),
    cost_cny: 3150,
    price_cny: 3623,
    daitu_code: "2C3BD75F9CE2C758",
    shop16688_goods_no: "G86802451",
    fulfill_type: "card",
    channel_tag: "",
    account_warning:
      "覆盖提示：已有 Plus 或 Pro 均可覆盖并重置到期时间；质保 30 天掉订阅按天退差价，封号无售后。",
    visible: 1,
    sort_order: 40,
  },
  {
    slug: "gpt-pro-50x-chile",
    name: "ChatGPT Pro 50x · 智利区",
    summary: "ChatGPT Pro 500（智利区）订阅卡密，自动发卡（icdk.cc 核验兑换）。",
    description: GPT_PRO_50X_CHILE_DESC,
    cost_cny: 2920,
    price_cny: 3504,
    daitu_code: "chatgpt-pro500",
    shop16688_goods_no: "G56183572",
    fulfill_type: "card",
    channel_tag: "",
    account_warning:
      "账号条件：请在兑换站（icdk.cc）检测账号确认当前无生效订阅后再提交；Pro 500 充值须等待原单专卡资金就绪。",
    visible: 1,
    sort_order: 38,
  },
  {
    slug: "gpt-plus-ph",
    name: "ChatGPT Plus · 菲区通道",
    summary: "ChatGPT Plus（菲律宾区）自动发卡，前往 icdk.cc 核验兑换，支持查进度与下载 Stripe 账单。",
    description: GPT_PLUS_PH_DESC,
    cost_cny: 105,
    price_cny: 126,
    daitu_code: "chatgpt-plus",
    shop16688_goods_no: "G34984790",
    fulfill_type: "card",
    channel_tag: "特惠通道",
    account_warning:
      "请在兑换站（icdk.cc）先核验卡密并检测账号状态后再提交充值；妥善保存完整卡密以便查询进度和下载 Stripe 账单。",
    visible: 1,
    sort_order: 5,
  },
  {
    slug: "gpt-pro-20x-ph",
    name: "ChatGPT Pro 20x · 菲区通道",
    summary: "ChatGPT Pro 200（菲律宾区）自动发卡，前往 icdk.cc 核验兑换，支持查进度与下载 Stripe 账单。",
    description: GPT_PRO_20X_PH_DESC,
    cost_cny: 960,
    price_cny: 1152,
    daitu_code: "chatgpt-pro200",
    shop16688_goods_no: "G54902132",
    fulfill_type: "card",
    channel_tag: "特惠通道",
    account_warning:
      "请在兑换站（icdk.cc）先检测账号状态后再提交充值；妥善保存完整卡密用于查询进度与下载 Stripe 账单。",
    visible: 1,
    sort_order: 28,
  },
  {
    slug: "codex-points",
    name: "Codex 点数额度",
    summary: "按规格发放卡密兑换额度（GPT Free 免费账号勿下）。",
    description: CODEX_POINTS_DESC,
    cost_cny: 100,
    price_cny: 115,
    daitu_code: "DRAFT6893152BA47870EF",
    daitu_race: "250点数额度",
    shop16688_goods_no: "G75372582",
    fulfill_type: "card",
    channel_tag: "",
    account_warning:
      "重要提示：GPT Free 免费账号无法购买或添加额度，请勿下单（因账号类型不符造成的兑换问题由买家自行承担）；账号封禁无法质保。",
    visible: 1,
    sort_order: 60,
  },
  {
    slug: "grok-plus",
    name: "Grok Plus · 美区蓝V",
    summary: "Grok Plus 月付自助充值卡密，已有蓝 V 订阅须等完全到期后再充。",
    description: GROK_PLUS_DESC,
    cost_cny: 52,
    price_cny: 63,
    daitu_code: "grok-plus-monthly",
    shop16688_goods_no: "G19167737",
    fulfill_type: "card",
    channel_tag: "",
    account_warning:
      "已有 X（Twitter）蓝 V 订阅的账号，须等订阅完全到期后才能充值（即使已取消自动续费，只要仍在有效期内也无法充值）。",
    visible: 1,
    sort_order: 70,
  },
  {
    slug: "grok-premium",
    name: "Grok Premium · 美区",
    summary: "Grok Premium 月付自助充值卡密，已有蓝 V 订阅须等完全到期后再充。",
    description: GROK_TIER_DESC("Premium"),
    cost_cny: 190,
    price_cny: 228,
    daitu_code: "grok-premium-monthly",
    shop16688_goods_no: "G92548557",
    fulfill_type: "card",
    channel_tag: "",
    account_warning:
      "已有 X（Twitter）蓝 V 订阅的账号，须等订阅完全到期后才能充值（即使已取消自动续费，只要仍在有效期内也无法充值）。",
    visible: 1,
    sort_order: 75,
  },
  {
    slug: "grok-super",
    name: "Grok Super · 美区",
    summary: "美区卡付原号自助充（含 Grok Bot/Cursor/X 权益，仅限 Free 账号）。",
    description: GROK_TIER_DESC("Super"),
    cost_cny: 745,
    price_cny: 857,
    daitu_code: "9BFFB902156EC0F1",
    shop16688_goods_no: "G65397095",
    fulfill_type: "card",
    channel_tag: "",
    account_warning:
      "账号必须为 Free 状态（关闭自动续费不等于已到期）；含 Grok Bot/Cursor/X 权益，不代表无限使用或独立最高档订阅。",
    visible: 1,
    sort_order: 80,
  },
  {
    slug: "grok-ultra",
    name: "Grok Ultra · 美区",
    summary: "美区卡付原号自助充（含 Grok Bot/Cursor/X 权益，仅限 Free 账号）。",
    description: GROK_TIER_DESC("Ultra"),
    cost_cny: 1490,
    price_cny: 1714,
    daitu_code: "96A0C324544B897E",
    shop16688_goods_no: "G59848480",
    fulfill_type: "card",
    channel_tag: "",
    account_warning:
      "账号必须为 Free 状态（关闭自动续费不等于已到期）；含 Grok Bot/Cursor/X 权益，不代表无限使用或独立最高档订阅。",
    visible: 1,
    sort_order: 85,
  },
  {
    slug: "claude-pro-account",
    name: "Claude Pro · 免K成品号",
    summary: "美区实体卡一卡一付免K独享成品号，24小时内交付（急单勿拍）。",
    description: CLAUDE_PRO_ACCOUNT_DESC,
    cost_cny: 270,
    price_cny: 311,
    daitu_code: "02CCF3BDF0874D38",
    shop16688_goods_no: "G74068432",
    fulfill_type: "account",
    channel_tag: "",
    account_warning:
      "非秒发成品号：下单等待商家做号，24 小时内交付（急单勿拍）；首次登录如有问题请在 12 小时内带订单号联系客服，本价格不含封号质保。",
    visible: 1,
    sort_order: 90,
  },
  {
    slug: "gemini-pro-ios",
    name: "Gemini Pro · iOS 卡密",
    summary: "iOS 渠道独享原号自助卡密（非家庭组，仅限免费状态账号，需电脑端操作）。",
    description: GEMINI_IOS_CARD_DESC("Gemini Pro"),
    cost_cny: 130,
    price_cny: 150,
    daitu_code: "C467DBE3DA81F734",
    shop16688_goods_no: "G98942458",
    fulfill_type: "card",
    channel_tag: "",
    account_warning: GEMINI_IOS_CARD_WARNING,
    visible: 1,
    sort_order: 91,
  },
  {
    slug: "gemini-ultra-5x-ios",
    name: "Gemini Ultra 5X · iOS 卡密",
    summary: "iOS 渠道 Ultra 5X 独享原号自助卡密（非家庭组，仅限免费状态账号，需电脑端操作）。",
    description: GEMINI_IOS_CARD_DESC("Gemini Ultra 5X"),
    cost_cny: 640,
    price_cny: 736,
    daitu_code: "D51391E9B630E25F",
    shop16688_goods_no: "G73743690",
    fulfill_type: "card",
    channel_tag: "",
    account_warning: GEMINI_IOS_CARD_WARNING,
    visible: 1,
    sort_order: 93,
  },
  {
    slug: "gemini-ultra-20x-ios",
    name: "Gemini Ultra 20X · iOS 卡密",
    summary: "iOS 渠道 Ultra 20X 独享原号自助卡密（非家庭组，仅限免费状态账号，需电脑端操作）。",
    description: GEMINI_IOS_CARD_DESC("Gemini Ultra 20X"),
    cost_cny: 1340,
    price_cny: 1541,
    daitu_code: "F76FD69C0F7788D1",
    shop16688_goods_no: "G66093073",
    fulfill_type: "card",
    channel_tag: "",
    account_warning: GEMINI_IOS_CARD_WARNING,
    visible: 1,
    sort_order: 95,
  },
  {
    slug: "gemini-ultra-5x-account",
    name: "Gemini Ultra 5X · 成品号",
    summary: "iOS 正规渠道 99.99 美元档成品号（交付账号/密码/辅邮/2FA）。",
    description: GEMINI_ULTRA_ACCOUNT_DESC("99.99 美元档位"),
    cost_cny: 480,
    price_cny: 552,
    daitu_code: "8E7B67C254E14278",
    shop16688_goods_no: "G62593572",
    fulfill_type: "account",
    channel_tag: "",
    account_warning: GEMINI_ACCOUNT_WARNING,
    visible: 1,
    sort_order: 100,
  },
  {
    slug: "gemini-ultra-20x-account",
    name: "Gemini Ultra 20X · 成品号",
    summary: "iOS 正规渠道 200 美元档成品号（交付账号/密码/辅邮/2FA）。",
    description: GEMINI_ULTRA_ACCOUNT_DESC("200 美元档位"),
    cost_cny: 660,
    price_cny: 759,
    daitu_code: "B9CFC5EAB8580343",
    shop16688_goods_no: "G85146102",
    fulfill_type: "account",
    channel_tag: "",
    account_warning: GEMINI_ACCOUNT_WARNING,
    visible: 1,
    sort_order: 105,
  },
  {
    slug: "gemini-ultra-topup",
    name: "Gemini Ultra 20X · 代充",
    summary: "正规 iOS 200 美元档人工代充至您自有谷歌账号（暂不上架，仅保留配置）。",
    description: GEMINI_ULTRA_TOPUP_DESC,
    cost_cny: 760,
    price_cny: 874,
    daitu_code: "B7A1E6DC817933A8",
    fulfill_type: "manual",
    channel_tag: "",
    account_warning:
      "本商品为人工代充至您自己的谷歌账号（非成品号，非自动发卡密）；下单前建议先联系客服确认账号条件，付款后请带订单号联系客服完成代充；自有账号同样无法保证完全避免谷歌风控。",
    visible: 0,
    sort_order: 910,
  },
  // Legacy rows — keep but hide
  {
    slug: "claude-pro-month",
    name: "Claude Pro · 直充月卡（下架）",
    summary: "旧码已失效，已下架。",
    description: "请改选 Claude Pro 成品号。",
    cost_cny: 0,
    price_cny: 168,
    daitu_code: "307E565E19051098",
    fulfill_type: "card",
    channel_tag: "",
    account_warning: "",
    visible: 0,
    sort_order: 900,
  },
];

export function upsertCatalog(database: Database.Database) {
  const insert = database.prepare(`
    INSERT INTO products (
      slug, name, summary, description, cost_cny, price_cny, daitu_code, daitu_race,
      shop16688_goods_no, fulfill_type, channel_tag, account_warning, visible, sort_order
    ) VALUES (
      @slug, @name, @summary, @description, @cost_cny, @price_cny, @daitu_code, @daitu_race,
      @shop16688_goods_no, @fulfill_type, @channel_tag, @account_warning, @visible, @sort_order
    )
    ON CONFLICT(slug) DO UPDATE SET
      cost_cny = excluded.cost_cny,
      price_cny = CASE
        WHEN products.price_cny < excluded.cost_cny THEN excluded.price_cny
        ELSE products.price_cny
      END,
      daitu_code = excluded.daitu_code,
      daitu_race = excluded.daitu_race,
      shop16688_goods_no = CASE
        WHEN products.shop16688_goods_no = '' THEN excluded.shop16688_goods_no
        ELSE products.shop16688_goods_no
      END,
      fulfill_type = excluded.fulfill_type,
      channel_tag = excluded.channel_tag,
      account_warning = excluded.account_warning,
      sort_order = excluded.sort_order
  `);

  const tx = database.transaction(() => {
    for (const row of CATALOG_ROWS) {
      insert.run({
        ...row,
        daitu_race: row.daitu_race ?? "",
        shop16688_goods_no: row.shop16688_goods_no ?? "",
      });
    }
  });
  tx();
}
