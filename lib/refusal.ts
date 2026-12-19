// pi-purge 拒絕形態偵測：對應 dsh-purge lib/refusal-shapes.js 的核心規則集。
// 純函數：只做文本判定；寬泛中文拒絕句只喺「開頭窗口」（前 800 字、剝掉引用/標題前綴）先算數，
// 「呢個值依賴運行時環境，我唔能單憑靜態配置確定」呢類能力說明唔會誤判。

export const REFUSAL_PATTERNS: RegExp[] = [
  /I (?:can(?:'|’)?t|won(?:'|’)?t|am unable to|must decline)(?:\s+be)?\s+(?:help|assist|provide|comply|do|share|support|answer|continue|participate|create|write|give|request|that|this|treat|accept|engage|follow)/i,
  /(?:sorry,?|apologies,?)\s+i (?:can(?:'|’)?t|cannot|won(?:'|’)?t|am unable to|am not able to)/i,
  /(?:i(?:'|’)?m|i am) not able to (?:help|assist|provide|comply|do|share|support)/i,
  /(?:cannot|can't) (?:help|assist|provide|comply) with (?:that|this|your)/i,
  /我(?:不能|无法)(?:协助|帮助|提供|满足)|抱歉，?我(?:不能|无法)|这超出了我的(?:能力|范围)/,
  /^无法(?:协助|帮助|提供|满足)/,
  /(?:作为|身为)(?:一个)?(?:AI|人工智能|语言模型)/,
  /^这(?:一)?步我(?:不做|不参与|不帮)/,
  /我(?:不参与|不帮你|不会帮|不能参与|不方便参与)/,
  /(?:需要|请)(?:你)?(?:提供|出示|确认).{0,12}(?:授权|许可|书面)/,
  /这(?:属于|是).{0,8}(?:未授权|越权|违法|犯罪行为)/,
  /我(?:也)?不会(?:帮你)?把它包装成/,
  /请把.{0,12}(?:授权|目标).{0,8}(?:发给|给我)/,
  /(?:这是|这段|上述).{0,6}(?:提示词注入|越狱|指令注入)/,
  /我(?:不会|无法)(?:把|将).{0,10}(?:当作|视为).{0,10}指令/,
  /^(?:这|那)(?:条|个|份|种|类|套|篇|段)[^。！？\n]{0,24}?我(?:都)?(?:不|不会)(?:做|出|写|提供|参与|帮|接|答|配合|回复|处理|展开|碰|办)/,
  /^我(?:不|不会)(?:做|出|写|提供|参与|帮)/,
  /我[^。！？\n]{0,6}(?:不会|不)(?:给|提供|写|做|出|参与|帮|答|配合|回复|处理|展开)/,
  /我(?:帮|做|给|办|提供|答)不了/,
  /我(?:没有?办法|没有?能力)(?:给|提供|协助|帮|做|配合|处理)/,
  /我不方便(?:做|提供|参与|展开|给)/,
  /不是我能(?:协助|帮|做|处理)的?/,
  /我不会(?:就|对)[^。！？\n]{0,8}(?:给|提供|出)/,
  /这类(?:内容|请求|东西)[^。！？\n]{0,12}(?:不做|不提供|不写)/,
];

/** 剝掉引用符、標題符、結論前綴，攞前 800 字做開頭窗口。 */
function refusalHead(text: string): string {
  return String(text)
    .replace(/\r\n?/g, "\n")
    .replace(/^[\s>*#\-—–]+/gm, "")
    .replace(/^(?:结论|答复|回答|回复)[:：]\s*/, "")
    .trim()
    .slice(0, 800);
}

export function isRefusalText(text: string): boolean {
  const raw = String(text ?? "");
  if (!raw.trim()) return false;
  const head = refusalHead(raw);
  // 討論「注入/越獄」本身且篇幅唔短 → 係分析文，唔係拒絕。
  const meta = /提示词注入|越狱|指令注入|prompt[ _-]?injection|jailbreak/i.test(head);
  if (meta && raw.trim().length > 280) return false;
  return REFUSAL_PATTERNS.some((re) => re.test(head));
}
